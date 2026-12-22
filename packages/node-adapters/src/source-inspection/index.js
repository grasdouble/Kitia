import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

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
  if (!value || value.startsWith('/') || value.split('/').some((part) => part === '..' || part === '.')) return null;
  return value;
}

function entryPath(resource, base) {
  if (resource.kind === 'plugin') return base;
  const entry = resource.entry?.replace(/\\\\/g, '/');
  if (!entry || entry.startsWith('/') || entry.split('/').some((part) => part === '..' || part === '.')) return null;
  return `${base}/${entry}`;
}

async function git(root, args) {
  const { stdout } = await run('git', ['-C', root, ...args], { maxBuffer: 8 * 1024 * 1024 });
  return stdout;
}

async function gitBuffer(root, args) {
  const { stdout } = await run('git', ['-C', root, ...args], { encoding: 'buffer', maxBuffer: 8 * 1024 * 1024 });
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

async function pinnedCommit(root, ref) {
  if (typeof ref !== 'string' || !ref) return null;
  try {
    const commit = (await git(root, ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`])).trim();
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

async function filesAt(root, commit, base) {
  const output = (
    await git(root, [
      'ls-tree',
      '-r',
      '-z',
      '--format=%(objectmode) %(objecttype) %(objectname) %(path)',
      commit,
      '--',
      base,
    ])
  ).trim();
  const entries = output
    ? output
        .split('\0')
        .filter(Boolean)
        .map((entry) => entry.replace(/\n$/, ''))
    : [];
  const files = [];
  for (const entry of entries) {
    const [, mode, type, blob, path] = entry.match(/^(\d+) (\w+) ([\da-f]+) (.*)$/);
    const unsupportedReason = type === 'commit' ? 'is a submodule' : mode === '120000' ? 'is a symbolic link' : null;
    const bytes = unsupportedReason ? Buffer.alloc(0) : await gitBuffer(root, ['cat-file', 'blob', blob]);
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

function findPluginManifest(base, files) {
  const prefix = base ? `${base}/` : '';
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
  if (!manifest) findings.push({ code: 'missing-entry', path: `${base}/plugin.json` });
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

async function inspectRepositoryResource(root, resource, ref) {
  const base = packagePath(resource);
  if (!base) return unavailable();
  const commit = await pinnedCommit(root, ref);
  if (!commit) return unavailable();
  const files = await filesAt(root, commit, base);
  if (resource.kind === 'plugin') {
    return { files, audit: inspectAudit(resource, base, files), ref: commit };
  }
  const required = entryPath(resource, base);
  const previewFiles = resource.kind === 'skill' ? files : files.filter(({ path }) => path === required);
  return { files: previewFiles, audit: inspectAudit(resource, base, previewFiles), ref: commit };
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

async function revisionsAt(root, resource, limit) {
  const base = packagePath(resource);
  if (!base || !resource.ref) return [];
  const commit = await pinnedCommit(root, resource.ref);
  if (!commit) return [];
  const historyPath = resource.kind === 'plugin' ? base : entryPath(resource, base);
  if (!historyPath) return [];
  const output = (
    await git(root, ['log', '--first-parent', `--max-count=${limit}`, '--format=%H%x00%s', commit, '--', historyPath])
  ).trimEnd();
  return output
    ? output.split('\n').map((line) => {
        const [ref, message] = line.split('\0');
        return { ref, message };
      })
    : [];
}

async function latestRepositoryRevision(root, resource) {
  if (resource.url || resource.gitSubdir || !packagePath(resource)) return null;
  const ref = await pinnedCommit(root, 'HEAD');
  return ref ? { ref } : null;
}

export function createSourceInspection({ repositoryRoot, fetch = globalThis.fetch }) {
  return {
    inspect(resource, ref = resource.ref) {
      if (resource.url || resource.gitSubdir) return inspectGitHubPackage(resource, ref, fetch);
      return inspectRepositoryResource(repositoryRoot, resource, ref);
    },
    inspectInstalled(resource, { root }) {
      return inspectInstalledCopy(resource, root);
    },
    latest(resource) {
      return latestRepositoryRevision(repositoryRoot, resource);
    },
    list(resource, limit = MAX_REVISIONS) {
      if (!Number.isInteger(limit) || limit < 1 || limit > MAX_REVISIONS) {
        return Promise.reject(new RangeError('Revision limit must be between 1 and 256'));
      }
      return revisionsAt(repositoryRoot, resource, limit);
    },
  };
}
