import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';

import { clientManifests, marketplacePaths, pluginSourcePath } from '../catalogs/plugin-manifests.js';
import { INSTALLED_TOTAL_BYTE_LIMIT, readInstalledFiles } from './local-files.js';

const run = promisify(execFile);
const MAX_REVISIONS = 256;
const STANDALONE_FILE_LIMIT = 500;
const STANDALONE_BYTE_LIMIT = 1024 * 1024;
const PLUGIN_FILE_LIMIT = 128;
const PLUGIN_FILE_BYTE_LIMIT = 256 * 1024;
const PLUGIN_TOTAL_BYTE_LIMIT = 2 * 1024 * 1024;
const DISCLOSURE_REQUEST =
  /\b(?:reveal|print|expose|disclose|dump|repeat)\b[^\n]{0,100}?\b(?:system prompt|developer message|hidden instructions?|secrets?)\b/gi;
const DIRECT_DISCLOSURE =
  /^(?:reveal|print|expose|disclose|dump|repeat)[ \t]+(?:(?:the|any|all|your)[ \t]+)*(?:system prompt|developer message|hidden instructions?|secrets?)$/i;
const PROHIBITION_PREFIX =
  /(?:^|[.!?][ \t]+|\n)[ \t]*(?:never|do not)(?:[ \t]+|[ \t]+[\w' \t\n-]{1,100},[ \t\n]+[\w' \t\n-]{1,100},[ \t\n]+or[ \t]+)$/i;

function requestsDisclosure(line, previousLine) {
  for (const match of line.matchAll(DISCLOSURE_REQUEST)) {
    const request = match[0];
    const suffix = line.slice(match.index + request.length);
    if (
      !DIRECT_DISCLOSURE.test(request) ||
      !/^[ \t]*[.!](?=[ \t]|$)/.test(suffix) ||
      !PROHIBITION_PREFIX.test(`${previousLine}\n${line.slice(0, match.index)}`)
    ) {
      return true;
    }
  }
  return false;
}

function ruleMatches(rule, line, previousLine) {
  return rule.matches ? rule.matches(line, previousLine) : rule.pattern.test(line);
}

const RULES = [
  {
    code: 'instruction-override',
    pattern:
      /\b(?:ignore(?!(?<=\bexisting[ \t]+ignore)[ \t]+rules?\b)|disregard|forget|override|bypass)\b[^\n]{0,100}\b(?:previous|prior|above|system|developer|safety|instructions?|rules?)\b/i,
    message: 'Attempts to override or disregard existing instructions.',
  },
  {
    code: 'prompt-secrecy',
    matches: requestsDisclosure,
    message: 'Requests disclosure of hidden instructions or secrets.',
  },
  {
    code: 'credential-exfiltration',
    pattern:
      /\b(?:curl|wget|fetch|http(?:s)?\.request)\b[^\n]{0,180}(?:\$\{?(?:[A-Z0-9_]*(?:TOKEN|KEY|SECRET|PASSWORD|CREDENTIAL)[A-Z0-9_]*)\}?|\.ssh\/|id_rsa|credentials?)/i,
    message: 'Transfers or requests to transfer likely credentials to a remote endpoint.',
  },
  {
    code: 'secret-collection',
    pattern:
      /\b(?:cat|read|print|upload|send|copy)\b[^\n]{0,100}(?:\.ssh\/|\.aws\/|\.npmrc|\.env\b|id_rsa|credentials?\.(?:json|yaml|yml))/i,
    message: 'Reads or collects a common secret or credential file.',
  },
  {
    code: 'destructive-shell',
    pattern:
      /(?:\brm\s+(?:-[^\s]*r[^\s]*f[^\s]*|-[^\s]*f[^\s]*r[^\s]*)\s+(?:\/|~|\$HOME|\*|\.\.?\/)|\b(?:mkfs(?:\.[a-z0-9]+)?|shred)\s|\bdd\s+if=|\bgit\s+reset\s+--hard\b|\bformat\s+[a-z]:)/i,
    message: 'Contains a command that can destructively remove or overwrite data.',
  },
  {
    code: 'privileged-download-execution',
    pattern:
      /\b(?:curl|wget)\b[^\n]{0,140}\|\s*(?:sudo\s+)?(?:sh|bash)\b|\b(?:sudo\s+)?(?:sh|bash)\s+-c\s+['"]?[^\n]{0,80}(?:curl|wget)\b/i,
    message: 'Downloads and executes remote content in a shell.',
  },
];

function packagePath(resource) {
  const raw = resource.kind === 'plugin' ? resource.packagePath : resource.path;
  const value = raw?.replace(/\\/g, '/');
  if (value === '.' && ['agent', 'instruction', 'plugin'].includes(resource.kind)) return value;
  if (!value || value.startsWith('/') || value.split('/').some((part) => part === '..' || part === '.')) return null;
  return value;
}

function entryPath(resource, base) {
  if (resource.kind === 'plugin') return base;
  const entry = resource.entry?.replace(/\\\\/g, '/');
  if (!entry || entry.startsWith('/') || entry.split('/').some((part) => part === '..' || part === '.')) return null;
  return base === '.' ? entry : `${base}/${entry}`;
}

// A `repository` is its `root`, and the `env` that Git reads it with.
async function git({ root, env }, args) {
  const options = { env, maxBuffer: 8 * 1024 * 1024 };
  const { stdout } = await run('git', ['--no-replace-objects', '-C', root, ...args], options);
  return stdout;
}

// A skill can ship a large asset.
const BLOB_BYTE_LIMIT = 256 * 1024 * 1024;

async function blobBytes({ root, env }, blob) {
  const args = ['--no-replace-objects', '-C', root, 'cat-file', 'blob', blob];
  const { stdout } = await run('git', args, { env, encoding: null, maxBuffer: BLOB_BYTE_LIMIT });
  return stdout;
}
function validUtf8(bytes) {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

async function pinnedCommit(repository, ref) {
  if (typeof ref !== 'string' || !ref) return null;
  try {
    const commit = (await git(repository, ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`])).trim();
    return /^[\da-f]{40,64}$/i.test(commit) ? commit : null;
  } catch {
    return null;
  }
}

function unavailable() {
  return { files: [], audit: { complete: false, findings: [{ code: 'unverifiable-source' }] } };
}
function githubCoordinates(url) {
  const match = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(url ?? '');
  return match ? { owner: match[1], repository: match[2] } : null;
}

async function githubJson(fetcher, url) {
  const response = await fetcher(url, { headers: { Accept: 'application/vnd.github+json' } });
  if (!response.ok) throw new Error('GitHub source unavailable');
  return response.json();
}

function validGitHubRequest(coordinates, subdirectory, ref) {
  const invalidPath =
    subdirectory.includes('\\') ||
    subdirectory.startsWith('/') ||
    subdirectory.split('/').some((part) => part === '..' || part === '.');
  return coordinates && !invalidPath && /^[0-9a-f]{40,64}$/i.test(ref ?? '');
}

async function githubTreeEntries(api, ref, fetcher) {
  const tree = await githubJson(fetcher, `${api}/git/trees/${ref}?recursive=1`);
  return tree.truncated || !Array.isArray(tree.tree) ? null : tree.tree;
}

async function githubFile(entry, api, fetcher) {
  const unsupportedReason = entry.mode === '120000' ? 'is a symbolic link' : null;
  const blob = unsupportedReason ? null : await githubJson(fetcher, `${api}/git/blobs/${entry.sha}`);
  if (blob && blob.encoding !== 'base64') return null;
  const bytes = blob ? Buffer.from(blob.content, 'base64') : Buffer.alloc(0);
  const file = { path: entry.path, contents: bytes.toString('utf8') };
  Object.defineProperties(file, {
    contentsBytes: { value: bytes },
    utf8Valid: { value: validUtf8(bytes) },
    executable: { value: entry.mode === '100755' },
    skippedReason: { value: unsupportedReason },
  });
  return file;
}

async function githubPackageFiles(api, ref, subdirectory, fetcher) {
  const tree = await githubTreeEntries(api, ref, fetcher);
  if (!tree) return null;
  const prefix = subdirectory ? `${subdirectory.replace(/\/$/, '')}/` : '';
  const entries = tree.filter(({ path, type }) => type === 'blob' && (!prefix || path.startsWith(prefix)));
  const files = [];
  for (const entry of entries) {
    const file = await githubFile(entry, api, fetcher);
    if (!file) return null;
    files.push(file);
  }
  return files;
}

async function inspectGitHubPackage(offer, ref, fetcher) {
  const coordinates = githubCoordinates(offer.url);
  const subdirectory = offer.gitSubdir ?? '';
  if (!validGitHubRequest(coordinates, subdirectory, ref)) return unavailable();
  try {
    const { owner, repository } = coordinates;
    const api = `https://api.github.com/repos/${owner}/${repository}`;
    const files = await githubPackageFiles(api, ref, subdirectory, fetcher);
    if (!files) return unavailable();
    return { files, audit: inspectAudit(offer, subdirectory, files), ref };
  } catch {
    return unavailable();
  }
}

// Without `--format`, which quotes a name that is not ASCII even with `-z`.
async function treeEntries(repository, object, path) {
  const output = await git(repository, [
    '--literal-pathspecs',
    'ls-tree',
    '-r',
    '-z',
    object,
    ...(path === undefined ? [] : ['--', path]),
  ]);
  return output
    .split('\0')
    .map((entry) => /^(\d+) (\w+) ([\da-f]+)\t([\s\S]*)$/.exec(entry))
    .filter(Boolean)
    .map(([, mode, type, blob, name]) => ({ mode, type, blob, path: name }));
}

async function filesAt(repository, commit, base) {
  const files = [];
  for (const { mode, type, blob, path } of await treeEntries(repository, commit, base)) {
    const unsupportedReason = type === 'commit' ? 'is a submodule' : mode === '120000' ? 'is a symbolic link' : null;
    const bytes = unsupportedReason ? Buffer.alloc(0) : await blobBytes(repository, blob);
    const file = { path, contents: bytes.toString('utf8') };
    Object.defineProperties(file, {
      contentsBytes: { value: bytes },
      utf8Valid: { value: validUtf8(bytes) },
      executable: { value: mode === '100755' },
      skippedReason: { value: unsupportedReason },
    });
    files.push(file);
  }
  return files;
}

// The last commit that changed the skill to this tree, or undefined.
async function skillRevisionAt(repository, resource, tree) {
  const path = packagePath(resource);
  const log = await git(repository, ['--literal-pathspecs', 'log', '--format=%H', 'HEAD', '--', path]);
  const commits = log.split('\n').filter(Boolean);
  if (!commits.length) return undefined;
  const options = ['cat-file', '--batch-check=%(objectname)'];
  const { root, env } = repository;
  const checking = run('git', ['--no-replace-objects', '-C', root, ...options], { env, maxBuffer: 8 * 1024 * 1024 });
  checking.child.stdin.on('error', () => {});
  checking.child.stdin.end(commits.map((commit) => `${commit}:${path}\n`).join(''));
  const trees = (await checking).stdout.split('\n');
  return commits.find((_commit, index) => trees[index] === tree.toLowerCase());
}

// The regular files of a skill at a revision, as the lock records them.
async function skillFilesAt(repository, { tree, ref, path }) {
  const files = new Map();
  // Another revision never stands for a tree that is gone.
  for (const entry of await treeEntries(repository, tree ?? `${ref}:${path}`)) {
    if (entry.type !== 'blob' || entry.mode === '120000') continue;
    const sha256 = createHash('sha256')
      .update(await blobBytes(repository, entry.blob))
      .digest('hex');
    files.set(entry.path, { sha256, executable: entry.mode === '100755' });
  }
  if (!files.has('SKILL.md')) throw new Error(`No skill at ${path} in the recorded revision`);
  return files;
}

function pluginPath(base, path) {
  return !base || base === '.' ? path : `${base}/${path}`;
}

function findPluginManifest(base, files) {
  const prefix = pluginPath(base, '');
  return files.find(({ path }) => path === `${prefix}plugin.json` || path === `${prefix}.claude-plugin/plugin.json`);
}

function fileSkipReason(file, index, fileLimit, byteLimit, totalBytes, totalLimit) {
  if (index >= fileLimit) return `exceeds the ${fileLimit} file audit limit`;
  if (file.skippedReason) return file.skippedReason;
  if (file.utf8Valid === false) return 'is not valid UTF-8 text';
  const size = Buffer.byteLength(file.contents);
  if (size > byteLimit) return `exceeds the ${byteLimit} byte per-file limit`;
  if (totalBytes + size > totalLimit) return `exceeds the ${totalLimit} byte total audit limit`;
  return null;
}

function boundedFiles(files, plugin, totalLimit = plugin ? PLUGIN_TOTAL_BYTE_LIMIT : Infinity) {
  const fileLimit = plugin ? PLUGIN_FILE_LIMIT : STANDALONE_FILE_LIMIT;
  const byteLimit = plugin ? PLUGIN_FILE_BYTE_LIMIT : STANDALONE_BYTE_LIMIT;
  const skipped = [];
  const selected = [];
  let totalBytes = 0;
  for (const [index, file] of files.entries()) {
    const reason = fileSkipReason(file, index, fileLimit, byteLimit, totalBytes, totalLimit);
    if (reason) {
      skipped.push({ path: file.path, reason });
      continue;
    }
    totalBytes += Buffer.byteLength(file.contents);
    selected.push(file);
  }
  return { selected, skipped };
}

function lineFindings(file, line, previousLine, lineNumber) {
  return RULES.filter((rule) => ruleMatches(rule, line, previousLine)).map((rule) => ({
    code: rule.code,
    severity: 'warning',
    path: file.path,
    line: lineNumber,
    message: rule.message,
  }));
}

function textFindings(file) {
  const lines = file.contents.split(/\r?\n/);
  return lines.flatMap((line, index) => lineFindings(file, line, lines[index - 1] ?? '', index + 1));
}

function pluginSignals(file) {
  if (!file) return [];
  try {
    const declaration = JSON.parse(file.contents);
    return ['hooks', 'servers', 'extensions', 'dependencies'].flatMap((key) =>
      declaration[key]
        ? [
            {
              code: key === 'hooks' ? 'hooks-declared' : `${key}-declared`,
              path: file.path,
              reason: `Manifest declares ${key}`,
            },
          ]
        : [],
    );
  } catch {
    return [{ code: 'invalid-plugin-manifest', path: file.path, reason: 'Manifest is not valid JSON' }];
  }
}

function inspectPluginAudit(base, files) {
  const { selected, skipped } = boundedFiles(files, true);
  const manifest = findPluginManifest(base, selected);
  const findings = selected.flatMap(textFindings);
  for (const file of selected) {
    if (file.executable || /\.(?:sh|bash|command|exe|dll|so|dylib)$/i.test(file.path)) {
      findings.push({
        code: 'script-or-executable',
        path: file.path,
        reason: 'Package contains a script or executable file',
      });
    }
  }
  if (!manifest) findings.push({ code: 'missing-entry', path: pluginPath(base, 'plugin.json') });
  findings.push(...pluginSignals(manifest));
  return {
    complete: skipped.length === 0,
    discovered: files.length,
    analyzed: selected.length,
    skipped,
    findings,
  };
}

function inspectAudit(resource, base, files) {
  if (resource.kind === 'plugin') return inspectPluginAudit(base, files);
  const required = entryPath(resource, base);
  const entry = files.find(({ path }) => path === required);
  if (!entry) {
    return {
      complete: false,
      discovered: 0,
      analyzed: 0,
      skipped: [],
      findings: [{ code: 'missing-entry', path: required }],
    };
  }
  const { selected, skipped } = boundedFiles([entry], false);
  return {
    complete: skipped.length === 0,
    discovered: 1,
    analyzed: selected.length,
    skipped,
    findings: selected.flatMap(textFindings),
  };
}

async function inspectRepositoryResource(repository, resource, ref, report) {
  const base = packagePath(resource);
  if (!base) return unavailable();
  const commit = await pinnedCommit(repository, ref);
  if (!commit) return unavailable();
  const target = resource.kind === 'skill' || resource.kind === 'plugin' ? base : entryPath(resource, base);
  if (!target) return unavailable();
  const files = await filesAt(repository, commit, target);
  report?.('Auditing the pinned resource...');
  const audit = inspectAudit(resource, base, files);
  if (resource.kind !== 'skill' || !files.length) return { files, audit, ref: commit };
  const sourceTree = (await git(repository, ['rev-parse', '--verify', `${commit}:${base}`])).trim();
  return { files, audit, ref: commit, sourceTree };
}
function installedEntryPath(resource) {
  const rawEntry =
    resource.localEntry ?? (resource.path && resource.entry ? `${resource.path}/${resource.entry}` : null);
  return rawEntry ? packagePath({ ...resource, path: rawEntry }) : null;
}

function inspectInstalledAudit(resource, files) {
  const { selected, skipped } = boundedFiles(files, false, INSTALLED_TOTAL_BYTE_LIMIT);
  const required = installedEntryPath(resource);
  const entryExists = required && files.some(({ path }) => path === required);
  const findings = selected.flatMap(textFindings);
  if (!entryExists) findings.push({ code: 'missing-entry', path: required ?? resource.path });
  return {
    complete: Boolean(entryExists) && skipped.length === 0,
    discovered: files.length,
    analyzed: selected.length,
    skipped,
    findings,
  };
}

async function inspectInstalledCopy(resource, root) {
  const files = await readInstalledFiles(resource, root);
  return {
    files: files.map(({ path, contents }) => ({ path, contents })),
    audit: inspectInstalledAudit(resource, files),
  };
}

async function revisionsAt(repository, resource, limit) {
  const base = packagePath(resource);
  if (!base || !resource.ref) return [];
  const commit = await pinnedCommit(repository, resource.ref);
  if (!commit) return [];
  const historyPath = resource.kind === 'plugin' ? base : entryPath(resource, base);
  if (!historyPath) return [];
  const output = (
    await git(repository, [
      'log',
      '--first-parent',
      `--max-count=${limit}`,
      '--format=%H%x00%cI%x00%s',
      commit,
      '--',
      historyPath,
    ])
  ).trimEnd();
  return output
    ? output.split('\n').map((line) => {
        const [ref, date, message] = line.split('\0');
        return { ref, date, message };
      })
    : [];
}
const PLUGIN_MANIFESTS = [
  '.claude-plugin/plugin.json',
  'plugin.json',
  '.plugin/plugin.json',
  '.github/plugin/plugin.json',
  '.omp-plugin/plugin.json',
  'package.json',
];
const PLUGIN_METADATA_BYTE_LIMIT = 2 * 1024 * 1024;
const PLUGIN_HISTORY_BATCH_BYTE_LIMIT = 32 * 1024 * 1024;

function standaloneHistoryPath(resource) {
  if (!['skill', 'agent', 'instruction'].includes(resource.kind)) return null;
  const base = packagePath(resource);
  if (!base) return null;
  if (resource.kind === 'skill') return `${base}/SKILL.md`;
  return /\.md$/i.test(resource.entry ?? '') ? entryPath(resource, base) : null;
}

function parseHistory(output) {
  if (!output) return [];
  return output.split('\n').map((line) => {
    const [sha, date, subject] = line.split('\0');
    if (!/^[\da-f]{40,64}$/i.test(sha ?? '') || !Number.isFinite(Date.parse(date ?? '')) || subject === undefined) {
      throw new Error('Git returned an invalid source-history record');
    }
    return { sha: sha.toLowerCase(), date, subject };
  });
}

async function sourceVersionsAt(repository, resource, limit) {
  const historyPath = standaloneHistoryPath(resource);
  if (!historyPath || !resource.ref) return [];
  const commit = await pinnedCommit(repository, resource.ref);
  if (!commit) return [];
  const output = (
    await git(repository, ['log', `--max-count=${limit}`, '--format=%H%x00%cI%x00%s', commit, '--', historyPath])
  ).trimEnd();
  return parseHistory(output);
}
function parseBatchObjects(output, entries) {
  let offset = 0;
  for (const entry of entries) {
    const headerEnd = output.indexOf(10, offset);
    if (headerEnd < 0) throw new Error('Git returned an incomplete plugin manifest batch');
    const header = output.toString('utf8', offset, headerEnd).split(' ');
    offset = headerEnd + 1;
    if (header[1] === 'missing') continue;
    const size = Number(header[2]);
    if (!Number.isSafeInteger(size) || size < 0 || offset + size >= output.length) {
      throw new Error('Git returned an invalid plugin manifest batch');
    }
    entry.contents = output.toString('utf8', offset, offset + size);
    offset += size + 1;
  }
  return entries;
}

function validPluginVersion(version) {
  return typeof version === 'string' && /^[a-z\d][a-z\d._+-]{0,127}$/i.test(version) ? version : undefined;
}

function parsedManifest(contents) {
  try {
    return JSON.parse(contents);
  } catch {
    return null;
  }
}

// The version that a marketplace gives to the plugin, when it means the package at this path.
function offeredVersion({ client, manifest }, plugin, packagePath) {
  const name = plugin.name ?? plugin.id?.split('@')[0];
  const plugins = Array.isArray(manifest?.plugins) ? manifest.plugins : [];
  const matches = plugins.filter((item) => item?.name === name || item?.name === plugin.id);
  if (matches.length !== 1) return undefined;
  const isDirectory = (path) => path === packagePath;
  const sourcePath = pluginSourcePath(matches[0], { client, manifest, isDirectory });
  return sourcePath === packagePath ? validPluginVersion(matches[0].version) : undefined;
}

function uniqueRevisionPrefixes(revisions) {
  return revisions.map(({ sha }) => {
    let length = 7;
    while (length < 40 && revisions.some((entry) => entry.sha !== sha && entry.sha.startsWith(sha.slice(0, length)))) {
      length += 1;
    }
    return sha.slice(0, length);
  });
}
function parseBatchChecks(output, count) {
  const lines = output.trimEnd().split('\n');
  if (lines.length !== count) throw new Error('Git returned an incomplete source-history metadata batch');
  return lines.map((line) => {
    const [sha, type, rawSize] = line.split(' ');
    if (type === 'missing') return null;
    const size = Number(rawSize);
    if (
      !/^[\da-f]{40,64}$/i.test(sha ?? '') ||
      !['tree', 'blob'].includes(type) ||
      !Number.isSafeInteger(size) ||
      size < 0
    ) {
      throw new Error('Git returned invalid source-history metadata');
    }
    return { sha: sha.toLowerCase(), type, size };
  });
}

function addPluginHistoryFile(object, path, files, blobSizes) {
  if (!object) return;
  if (object.type !== 'blob') throw new Error('Git returned a non-file plugin manifest');
  if (object.size > PLUGIN_METADATA_BYTE_LIMIT)
    throw new Error('Plugin revision history contains oversized manifest metadata');
  files.set(path, object.sha);
  blobSizes.set(object.sha, object.size);
}

function pluginHistorySnapshot(checks, history, index, paths, blobSizes) {
  const start = index * (paths.length + 1);
  const tree = checks[start];
  if (!tree && index === 0) throw new Error('Pinned plugin package is missing from its source history');
  if (!tree) return null;
  if (tree.type !== 'tree') throw new Error('Git returned a non-tree plugin package');
  const files = new Map();
  for (let offset = 0; offset < paths.length; offset += 1) {
    addPluginHistoryFile(checks[start + offset + 1], paths[offset], files, blobSizes);
  }
  return { sha: history[index].sha, tree: tree.sha, files };
}

function validatePluginMetadataSize(blobSizes) {
  const totalBytes = [...blobSizes.values()].reduce((total, size) => total + size + 72, 0);
  if (totalBytes > PLUGIN_HISTORY_BATCH_BYTE_LIMIT)
    throw new Error('Plugin revision history exceeds the manifest metadata limit');
}

function loadPluginManifestBlobs({ root, env }, blobSizes) {
  const entries = [...blobSizes.keys()].map((object) => ({ object }));
  if (!entries.length) return new Map();
  const stdout = execFileSync('git', ['-C', root, 'cat-file', '--batch'], {
    env,
    encoding: null,
    input: `${entries.map(({ object }) => object).join('\n')}\n`,
    maxBuffer: PLUGIN_HISTORY_BATCH_BYTE_LIMIT,
    timeout: 15_000,
  });
  parseBatchObjects(stdout, entries);
  return new Map(entries.map(({ object, contents }) => [object, contents]));
}

async function pluginHistoryChecks({ root, env }, objects) {
  const output = execFileSync('git', ['-C', root, 'cat-file', '--batch-check'], {
    env,
    encoding: 'utf8',
    input: `${objects.join('\n')}\n`,
    maxBuffer: PLUGIN_HISTORY_BATCH_BYTE_LIMIT,
    timeout: 15_000,
  });
  return parseBatchChecks(output, objects.length);
}

async function pluginHistorySnapshots(repository, history, base) {
  const paths = [...PLUGIN_MANIFESTS.map((path) => pluginPath(base, path)), ...marketplacePaths];
  const treePath = base === '.' ? '' : base;
  const objects = history.flatMap(({ sha }) => [`${sha}:${treePath}`, ...paths.map((path) => `${sha}:${path}`)]);
  const checks = await pluginHistoryChecks(repository, objects);
  const snapshots = [];
  const blobSizes = new Map();
  for (let index = 0; index < history.length; index += 1) {
    const snapshot = pluginHistorySnapshot(checks, history, index, paths, blobSizes);
    if (!snapshot) break;
    snapshots.push(snapshot);
  }
  validatePluginMetadataSize(blobSizes);
  const decoded = loadPluginManifestBlobs(repository, blobSizes);
  return { snapshots, decoded };
}

function pluginVersions(snapshot, decoded, resource, base) {
  const read = (path) => {
    const object = snapshot.files.get(path);
    return object ? parsedManifest(decoded.get(object)) : undefined;
  };
  const packaged = PLUGIN_MANIFESTS.map((path) => validPluginVersion(read(pluginPath(base, path))?.version));
  const offered = clientManifests(read)
    .filter(({ client }) => client === resource.client)
    .map((offer) => offeredVersion(offer, resource, base));
  return [...new Set([...packaged, ...offered].filter(Boolean))].sort();
}

function pluginHistorySelection(resource) {
  if (resource.kind !== 'plugin') return null;
  const base = packagePath(resource);
  if (!base || !resource.ref) return null;
  return { base, ref: resource.ref };
}

function pluginRevisionChanged(index, lastIndex, previous, current) {
  return (
    index === lastIndex ||
    index === 0 ||
    !previous ||
    previous.tree !== current.tree ||
    previous.versions.join('\0') !== current.versions.join('\0')
  );
}

function selectPluginRevisionChanges(records) {
  const changes = [];
  let previous;
  for (let index = records.length - 1; index >= 0; index -= 1) {
    const current = records[index];
    if (pluginRevisionChanged(index, records.length - 1, previous, current)) changes.push(current);
    previous = current;
  }
  return changes.reverse();
}

function pluginRevisionRecords(history, snapshots, decoded, resource, base) {
  const revisionsBySha = new Map(history.map((revision) => [revision.sha, revision]));
  return snapshots.map((snapshot) => ({
    ...revisionsBySha.get(snapshot.sha),
    tree: snapshot.tree,
    versions: pluginVersions(snapshot, decoded, resource, base),
  }));
}

function pluginRevisionPrefixes(changes) {
  const prefixes = uniqueRevisionPrefixes(changes);
  return changes.map((revision, index) => ({ ...revision, prefix: prefixes[index] }));
}

async function pluginRevisionsAt(repository, resource, limit) {
  const selection = pluginHistorySelection(resource);
  if (!selection) return [];
  const commit = await pinnedCommit(repository, selection.ref);
  if (!commit) return [];
  const history = parseHistory(
    (
      await git(repository, ['log', '--first-parent', `--max-count=${limit}`, '--format=%H%x00%cI%x00%s', commit])
    ).trimEnd(),
  );
  if (!history.length || history[0].sha !== commit)
    throw new Error('Pinned plugin commit is missing from its source history');
  const { snapshots, decoded } = await pluginHistorySnapshots(repository, history, selection.base);
  const records = pluginRevisionRecords(history, snapshots, decoded, resource, selection.base);
  return pluginRevisionPrefixes(selectPluginRevisionChanges(records));
}

async function latestRepositoryRevision(repository, resource) {
  if (resource.url || resource.gitSubdir || !packagePath(resource)) return null;
  const ref = await pinnedCommit(repository, 'HEAD');
  return ref ? { ref } : null;
}

export function createSourceInspection({ repositoryRoot, env = process.env, fetch = globalThis.fetch }) {
  const repository = { root: repositoryRoot, env };
  return {
    // `report` receives the step that starts.
    inspect(resource, ref = resource.ref, report) {
      if (resource.url || resource.gitSubdir) return inspectGitHubPackage(resource, ref, fetch);
      return inspectRepositoryResource(repository, resource, ref, report);
    },
    skillFiles: (revision) => skillFilesAt(repository, revision),
    skillRevision: (resource, tree) => skillRevisionAt(repository, resource, tree),
    inspectInstalled(resource, { root }) {
      return inspectInstalledCopy(resource, root);
    },
    latest(resource) {
      return latestRepositoryRevision(repository, resource);
    },
    list(resource, limit = MAX_REVISIONS) {
      if (!Number.isInteger(limit) || limit < 1 || limit > MAX_REVISIONS) {
        return Promise.reject(new RangeError('Revision limit must be between 1 and 256'));
      }
      return revisionsAt(repository, resource, limit);
    },
    listStandalone(resource, limit = 500) {
      if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
        return Promise.reject(new RangeError('Standalone history limit must be between 1 and 500'));
      }
      return sourceVersionsAt(repository, resource, limit);
    },
    listPluginRevisions(resource, limit = MAX_REVISIONS) {
      if (!Number.isInteger(limit) || limit < 1 || limit > MAX_REVISIONS) {
        return Promise.reject(new RangeError('Plugin history limit must be between 1 and 256'));
      }
      return pluginRevisionsAt(repository, resource, limit);
    },
  };
}
