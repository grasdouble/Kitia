import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const FILE_LIMIT = 2 * 1024 * 1024;
const TOTAL_LIMIT = 8 * 1024 * 1024;
const ENTRY_LIMIT = 512;
const SECRET =
  /(?:-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16})\b|\b(?:api[_-]?key|secret|token)\s*[:=]\s*["'][^"']{12,}["'])/i;
const LINK = /https?:\/\//i;
const IGNORED = new Set(['.git', 'node_modules', '__pycache__', '.DS_Store']);
const PLUGIN_MANIFESTS = {
  claude: ['.claude-plugin/plugin.json'],
  copilot: ['plugin.json', '.plugin/plugin.json', '.github/plugin/plugin.json', '.claude-plugin/plugin.json'],
  omp: ['.claude-plugin/plugin.json', 'plugin.json', 'package.json'],
};

function safePath(value) {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    !value.startsWith('/') &&
    !value.includes('\\') &&
    value.split('/').every((part) => part && part !== '.' && part !== '..')
  );
}

async function ignoredByGit(root, path) {
  try {
    await command('git', ['-C', root, 'check-ignore', '--quiet', '--', path]);
    return true;
  } catch {
    return false;
  }
}

async function collect(
  root,
  relativePath = '',
  files = [],
  total = { bytes: 0 },
  rejectIgnored = false,
  tracked = new Set(),
  excluded = new Set(),
) {
  const entries = await readdir(join(root, relativePath), { withFileTypes: true });
  for (const entry of entries) {
    await collectEntry(root, entry, relativePath, files, total, rejectIgnored, tracked, excluded);
  }
  return files;
}

async function collectEntry(root, entry, relativePath, files, total, rejectIgnored, tracked, excluded) {
  const path = relativePath ? `${relativePath}/${entry.name}` : entry.name;
  if (excluded.has(path)) return;
  if (skipGitMetadata(entry.name, rejectIgnored) || (IGNORED.has(entry.name) && !tracked.has(path))) return;
  if (!safePath(path)) throw Object.assign(new Error(`Unsafe contribution path: ${path}`), { code: 'unsafe-path' });
  if (await skipGitIgnored(root, path, rejectIgnored, tracked)) return;
  await collectPath(root, path, files, total, rejectIgnored, tracked, excluded);
}

function skipGitMetadata(name, rejectIgnored) {
  if (name !== '.git') return false;
  if (rejectIgnored)
    throw Object.assign(new Error(`Git metadata or submodule in plugin package: ${name}`), {
      code: 'git-metadata',
    });
  return true;
}

async function skipGitIgnored(root, path, rejectIgnored, tracked) {
  if (!(await ignoredByGit(root, path)) || tracked.has(path)) return false;
  if (rejectIgnored) throw Object.assign(new Error(`Git-ignored contribution file: ${path}`), { code: 'ignored-path' });
  return true;
}

async function collectPath(root, path, files, total, rejectIgnored, tracked, excluded) {
  const absolute = join(root, path);
  const info = await lstat(absolute);
  if (info.isSymbolicLink()) throw Object.assign(new Error(`Symlink in contribution: ${path}`), { code: 'symlink' });
  if (info.isDirectory()) return collectDirectory(root, path, files, total, rejectIgnored, tracked, excluded);
  if (!info.isFile())
    throw Object.assign(new Error(`Unsupported contribution entry: ${path}`), { code: 'unsupported-entry' });
  await collectFile(absolute, path, info.size, files, total);
}

async function collectDirectory(root, path, files, total, rejectIgnored, tracked, excluded) {
  const previousCount = files.length;
  await collect(root, path, files, total, rejectIgnored, tracked, excluded);
  if (rejectIgnored && files.length === previousCount) {
    throw Object.assign(new Error(`Empty plugin package directory: ${path}`), { code: 'empty-directory' });
  }
}

async function collectFile(absolute, path, size, files, total) {
  if (size > FILE_LIMIT || total.bytes + size > TOTAL_LIMIT || files.length + 1 > ENTRY_LIMIT) {
    throw Object.assign(new Error(`Contribution exceeds file limits at ${path}`), { code: 'size-limit' });
  }
  const bytes = await readFile(absolute);
  const digest = createHash('sha256').update(bytes).digest('hex');
  const text = bytes.includes(0) ? null : bytes.toString('utf8');
  files.push({ path, bytes: bytes.toString('base64'), text, size: bytes.length, digest });
  total.bytes += bytes.length;
}

function findings(files) {
  const result = [];
  for (const file of files) {
    if (file.text === null) continue;
    if (SECRET.test(file.text)) result.push({ code: 'secret', path: file.path, blocking: true });
    if (LINK.test(file.text)) result.push({ code: 'link', path: file.path, blocking: true });
  }
  return result;
}

async function command(commandName, args, options = {}) {
  const { stdout = '', stderr = '' } = await exec(commandName, args, { maxBuffer: 8 * 1024 * 1024, ...options });
  return { stdout: stdout.trim(), stderr: stderr.trim() };
}

function selectedRoot(request, context) {
  const path = context.directory ?? request.directory;
  if (!path) throw Object.assign(new Error('Contribution directory is required'), { code: 'missing-directory' });
  return resolve(path);
}

function compareFiles(files, baseline = {}) {
  const changes = [];
  const found = new Set();
  for (const file of files) {
    found.add(file.path);
    appendChangedFile(changes, file, baseline[file.path]);
  }
  appendDeletedFiles(changes, baseline, found);
  return changes;
}

function appendChangedFile(changes, file, old) {
  if (!old) changes.push({ ...file, change: 'add' });
  else if ((typeof old === 'string' ? old : old.digest) !== file.digest) changes.push({ ...file, change: 'modify' });
}

function appendDeletedFiles(changes, baseline, found) {
  for (const [path, value] of Object.entries(baseline)) {
    if (found.has(path)) continue;
    changes.push({
      path,
      change: 'delete',
      digest: typeof value === 'string' ? value : value.digest,
      size: value.size ?? 0,
    });
  }
}

async function runGit(args, options) {
  return command('git', args, options);
}

async function assertSafeDestination(root, path) {
  const parts = path.split('/');
  for (let index = 0; index < parts.length; index += 1) {
    const current = join(root, ...parts.slice(0, index + 1));
    if (!(await inspectDestinationPart(current, index < parts.length - 1, path))) break;
  }
}

async function inspectDestinationPart(current, isParent, path) {
  let info;
  try {
    info = await lstat(current);
  } catch (error) {
    return destinationLookupFailed(error);
  }
  validateDestinationInfo(info, isParent, path);
  return true;
}

function destinationLookupFailed(error) {
  if (error.code === 'ENOENT') return false;
  throw error;
}

function validateDestinationInfo(info, isParent, path) {
  if (info.isSymbolicLink())
    throw Object.assign(new Error(`Repository symlink blocks contribution path: ${path}`), {
      code: 'repository-symlink',
    });
  if (isParent && !info.isDirectory())
    throw Object.assign(new Error(`Repository path is not a directory: ${path}`), {
      code: 'repository-path-conflict',
    });
}

async function prepareCheckout(checkout, review, branch) {
  await runGit(['clone', '--no-checkout', review.repository, checkout]);
  const { stdout: base } = await runGit(['-C', checkout, 'rev-parse', `origin/${review.baseBranch}`]);
  if (base !== review.base) return base;
  await runGit(['-C', checkout, 'checkout', '-b', branch, base]);
  return base;
}

async function stageReviewedFiles(checkout, files) {
  for (const file of files) await stageReviewedFile(checkout, file);
}

async function stageReviewedFile(checkout, file) {
  if (!safePath(file.path))
    throw Object.assign(new Error(`Unsafe reviewed path: ${file.path}`), { code: 'unsafe-path' });
  const target = resolve(checkout, file.path);
  if (target !== checkout && !target.startsWith(`${checkout}${sep}`))
    throw Object.assign(new Error('Path escapes repository'), { code: 'unsafe-path' });
  await assertSafeDestination(checkout, file.path);
  if (file.change === 'delete') {
    await rm(target, { force: true });
    return;
  }
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, Buffer.from(file.bytes, 'base64'));
}

async function commitReviewedFiles(checkout, title) {
  await runGit(['-C', checkout, 'add', '--all']);
  await runGit(['-C', checkout, 'commit', '-m', title]);
}

async function publishBranch(checkout, review, branch) {
  const pushRepository = review.pushRepository ?? review.repository;
  const pushRemote = pushRepository === review.repository ? 'origin' : 'kitia-push';
  if (pushRemote !== 'origin') await runGit(['-C', checkout, 'remote', 'add', pushRemote, pushRepository]);
  const { stdout: remoteBranch } = await runGit(['ls-remote', pushRepository, `refs/heads/${branch}`]);
  if (remoteBranch) return assertMatchingRemoteBranch(checkout, pushRepository, branch);
  await runGit(['-C', checkout, 'push', '-u', pushRemote, branch]);
}

async function assertMatchingRemoteBranch(checkout, pushRepository, branch) {
  await runGit(['-C', checkout, 'fetch', pushRepository, branch]);
  const { stdout: localTree } = await runGit(['-C', checkout, 'rev-parse', 'HEAD^{tree}']);
  const { stdout: remoteTree } = await runGit(['-C', checkout, 'rev-parse', 'FETCH_HEAD^{tree}']);
  if (localTree !== remoteTree)
    throw Object.assign(new Error('Proposal branch contains different files; review again'), {
      code: 'branch-conflict',
    });
}

async function createPullRequest(proposal, review, branch, runGithubCommand) {
  const head = review.headOwner ? `${review.headOwner}:${branch}` : branch;
  try {
    const { stdout } = await runGithubCommand([
      'pr',
      'create',
      '--repo',
      review.repositoryName ?? review.repository,
      '--base',
      review.baseBranch,
      '--head',
      head,
      '--title',
      proposal.title,
      '--body',
      proposal.body ?? '',
    ]);
    return { url: stdout };
  } catch (error) {
    return recoverPullRequest(branch, review, runGithubCommand, error);
  }
}

async function recoverPullRequest(branch, review, runGithubCommand, error) {
  try {
    const { stdout } = await runGithubCommand([
      'pr',
      'view',
      branch,
      '--repo',
      review.repositoryName ?? review.repository,
      '--json',
      'url',
      '--jq',
      '.url',
    ]);
    return { url: stdout };
  } catch {
    throw error;
  }
}
async function publishProposal(proposal, runGithubCommand) {
  const { review } = proposal;
  if (!review.repository || !review.baseBranch || !review.base)
    throw new Error('Review is missing repository/base provenance');
  await runGithubCommand(['auth', 'status']);
  const root = await mkdtemp(join(tmpdir(), 'kitia-contribution-'));
  const branch = `kitia/contribute-${review.reviewId}`;
  try {
    const checkout = join(root, 'repo');
    const base = await prepareCheckout(checkout, review, branch);
    if (base !== review.base) return { submitted: false, reason: 'stale-review' };
    await stageReviewedFiles(checkout, review.files);
    await commitReviewedFiles(checkout, proposal.title);
    await publishBranch(checkout, review, branch);
    return await createPullRequest(proposal, review, branch, runGithubCommand);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

function findPluginPackageManifest(files, client) {
  const candidates = PLUGIN_MANIFESTS[client];
  if (!candidates)
    throw Object.assign(new Error(`Unsupported native plugin client: ${client}`), {
      code: 'unsupported-plugin-client',
    });
  for (const path of candidates) {
    const file = files.find((entry) => entry.path === path);
    if (file) return parsePluginManifest(file, path);
  }
  throw Object.assign(new Error(`No supported ${client} plugin manifest found`), { code: 'manifestless-plugin' });
}

function parsePluginManifest(file, path) {
  if (file.text === null)
    throw Object.assign(new Error(`Plugin manifest is binary: ${path}`), { code: 'invalid-plugin-manifest' });
  let manifest;
  try {
    manifest = JSON.parse(file.text);
  } catch {
    throw Object.assign(new Error(`Plugin manifest is invalid JSON: ${path}`), { code: 'invalid-plugin-manifest' });
  }
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw Object.assign(new Error(`Plugin manifest is invalid: ${path}`), { code: 'invalid-plugin-manifest' });
  }
  return { path, manifest };
}

async function isSavedReviewCurrent(saved, resolveRequest) {
  const context = await resolveRequest(saved.request);
  if (!sameReviewContext(context, saved.context)) return false;
  const root = selectedRoot(saved.request, context);
  if (root !== saved.root) return false;
  const current = await collect(
    root,
    '',
    [],
    { bytes: 0 },
    saved.request.kind === 'plugin',
    new Set(Object.keys(context.baseline ?? {})),
    new Set(saved.request.exclude ?? []),
  );
  if (JSON.stringify(snapshotFiles(current)) !== JSON.stringify(snapshotFiles(saved.all))) return false;
  const { stdout } = await runGit(['ls-remote', saved.review.repository, `refs/heads/${saved.review.baseBranch}`]);
  return stdout.trim().split(/\s+/)[0] === saved.review.base;
}

function sameReviewContext(context, previous) {
  return sameRepository(context, previous) && sameReviewPaths(context, previous) && sameReviewInputs(context, previous);
}

function sameRepository(context, previous) {
  return (
    context.repository === previous.repository &&
    context.baseBranch === previous.baseBranch &&
    (context.pushRepository ?? context.repository) === (previous.pushRepository ?? previous.repository)
  );
}

function sameReviewPaths(context, previous) {
  return (
    context.repositoryPath === previous.repositoryPath &&
    context.mappedPath === previous.mappedPath &&
    JSON.stringify(context.existingPaths ?? []) === JSON.stringify(previous.existingPaths ?? [])
  );
}

function sameBaseline(context, previous) {
  return JSON.stringify(context.baseline ?? {}) === JSON.stringify(previous.baseline ?? {});
}

function sameMarketplaceManifest(context, previous) {
  return JSON.stringify(context.marketplaceManifest ?? null) === JSON.stringify(previous.marketplaceManifest ?? null);
}

function sameProvenance(context, previous) {
  return JSON.stringify(context.provenance ?? null) === JSON.stringify(previous.provenance ?? null);
}

function sameReviewInputs(context, previous) {
  return (
    sameBaseline(context, previous) && sameMarketplaceManifest(context, previous) && sameProvenance(context, previous)
  );
}

function snapshotFiles(entries) {
  return entries.map(({ path, digest }) => [path, digest]).sort(([left], [right]) => left.localeCompare(right));
}
async function inspectContribution(request, context) {
  const root = selectedRoot(request, context);
  validatePluginPackagePath(request, context);
  const all = await collect(
    root,
    '',
    [],
    { bytes: 0 },
    request.kind === 'plugin',
    new Set(Object.keys(context.baseline ?? {})),
    new Set(request.exclude ?? []),
  );
  validateCollectedEntries(request, context, all);
  const resolvedContext = resolvePluginVersion(request, context, all);
  const files = compareFiles(all, resolvedContext.baseline);
  const marketplaceFile = request.kind === 'plugin' ? pluginManifestChange(request, resolvedContext) : null;
  validateNonEmptyReview(request, files, marketplaceFile);
  const prefix = validateRepositoryPrefix(resolvedContext.repositoryPath);
  validateUnmanagedDestinations(request, resolvedContext, files, prefix);
  const review = createReview(resolvedContext, files, marketplaceFile, prefix);
  return { root, all, review };
}

function validatePluginPackagePath(request, context) {
  if (request.kind === 'plugin' && context.repositoryPath !== request.packagePath) {
    throw Object.assign(new Error('Plugin package path does not match the reviewed marketplace entry'), {
      code: 'plugin-path-mismatch',
    });
  }
}

function validateCollectedEntries(request, context, all) {
  if (request.kind === 'skill' && request.mode === 'unmanaged' && !all.some(({ path }) => path === 'SKILL.md')) {
    throw Object.assign(new Error('A skill contribution requires SKILL.md'), { code: 'missing-skill-entry' });
  }
  if (['agent', 'instruction'].includes(request.kind)) validateMappedMarkdown(request, context, all);
}

function validateMappedMarkdown(request, context, all) {
  const mappedPath = context.mappedPath;
  if (isValidMappedMarkdown(request, context, all, mappedPath)) return;
  throw Object.assign(new Error('Agents and instructions contribute only their mapped Markdown file'), {
    code: 'invalid-entry-count',
  });
}

function isValidMappedMarkdown(request, context, all, mappedPath) {
  return (
    isValidUnmanagedMarkdown(request, all) &&
    isValidInstalledMarkdown(request, context, all, mappedPath) &&
    allMatchMappedPath(all, mappedPath)
  );
}

function isValidUnmanagedMarkdown(request, all) {
  return request.mode !== 'unmanaged' || (all.length === 1 && isMarkdownPath(all[0].path));
}

function isValidInstalledMarkdown(request, context, all, mappedPath) {
  if (request.mode !== 'installed') return true;
  if (!mappedPath || all.length > 1) return false;
  if (all.length > 0) return all[0].path === mappedPath && isMarkdownPath(all[0].path);
  return Object.hasOwn(context.baseline ?? {}, mappedPath);
}

function allMatchMappedPath(all, mappedPath) {
  return !mappedPath || all.every(({ path }) => path === mappedPath);
}

function isMarkdownPath(path) {
  return path.toLowerCase().endsWith('.md');
}

function resolvePluginVersion(request, context, all) {
  if (request.kind !== 'plugin') return context;
  const packageManifest = findPluginPackageManifest(all, context.client);
  return { ...context, pluginVersion: context.pluginVersion ?? packageManifest.manifest.version };
}

function validateNonEmptyReview(request, files, marketplaceFile) {
  if ((request.mode === 'installed' || request.kind === 'plugin') && files.length === 0 && !marketplaceFile) {
    throw Object.assign(new Error('No local changes to contribute'), { code: 'no-local-changes' });
  }
}

function validateRepositoryPrefix(repositoryPath) {
  const prefix = repositoryPath ?? '';
  if (prefix && !safePath(prefix))
    throw Object.assign(new Error('Unsafe repository destination'), { code: 'unsafe-path' });
  return prefix;
}

function validateUnmanagedDestinations(request, context, files, prefix) {
  if (request.mode !== 'unmanaged') return;
  for (const file of files) {
    const destination = prefix ? `${prefix}/${file.path}` : file.path;
    if (context.existingPaths?.includes(destination))
      throw Object.assign(new Error(`Catalog path already exists: ${destination}`), { code: 'path-conflict' });
  }
}

function createReview(context, files, marketplaceFile, prefix) {
  const reviewFiles = files.map(({ path, change, bytes, text, size, digest }) => ({
    path: prefix ? `${prefix}/${path}` : path,
    change,
    bytes,
    text,
    size,
    digest,
  }));
  const reviewFindings = findings(reviewFiles);
  if (marketplaceFile) reviewFiles.push(marketplaceFile);
  return {
    reviewId: randomUUID(),
    repository: context.repository,
    repositoryName: context.repositoryName,
    baseBranch: context.baseBranch,
    base: context.base,
    pushRepository: context.pushRepository ?? context.repository,
    pushRepositoryName: context.pushRepositoryName,
    headOwner: context.headOwner,
    visibility: context.visibility,
    plannedFork: context.plannedFork ?? false,
    repositoryPath: prefix,
    files: reviewFiles,
    findings: reviewFindings,
  };
}
function pluginManifestChange(request, context) {
  const descriptor = verifiedMarketplaceDescriptor(context.marketplaceManifest);
  const name = requestedPluginName(request);
  const manifest = structuredClone(descriptor.value);
  const index = manifest.plugins.findIndex((entry) => entry?.name?.toLowerCase() === name.toLowerCase());
  applyMarketplacePluginChange(request.mode, manifest, index, name, context);
  return serializeMarketplaceChange(descriptor, manifest);
}

function verifiedMarketplaceDescriptor(descriptor) {
  if (descriptor && safePath(descriptor.path) && descriptor.value && Array.isArray(descriptor.value.plugins)) {
    return descriptor;
  }
  throw Object.assign(new Error('Configured marketplace manifest could not be verified'), {
    code: 'unverified-marketplace',
  });
}

function requestedPluginName(request) {
  const name = request.pluginName ?? request.plugin?.name ?? request.name;
  if (typeof name === 'string' && name) return name;
  throw Object.assign(new Error('Plugin name is required'), { code: 'missing-plugin-name' });
}

function applyMarketplacePluginChange(mode, manifest, index, name, context) {
  if (mode === 'add') return addMarketplacePlugin(manifest, index, name, context);
  updateMarketplacePlugin(manifest, index, name, context);
}

function addMarketplacePlugin(manifest, index, name, context) {
  if (index >= 0)
    throw Object.assign(new Error(`Marketplace already contains plugin: ${name}`), { code: 'plugin-exists' });
  const repositoryPath = context.repositoryPath;
  if (!safePath(repositoryPath))
    throw Object.assign(new Error('Plugin package must be in a repository-relative path'), { code: 'unsafe-path' });
  manifest.plugins.push({
    name,
    source: `./${repositoryPath}`,
    ...(context.pluginDescription ? { description: context.pluginDescription } : {}),
  });
}

function updateMarketplacePlugin(manifest, index, name, context) {
  if (index < 0)
    throw Object.assign(new Error(`Marketplace plugin was not found: ${name}`), { code: 'plugin-not-found' });
  const entry = manifest.plugins[index];
  const recordedSource = entry.source;
  if (
    typeof recordedSource !== 'string' ||
    (recordedSource.startsWith('./') ? recordedSource.slice(2) : recordedSource) !== context.repositoryPath
  ) {
    throw Object.assign(new Error('Marketplace plugin package path does not match the recorded source'), {
      code: 'plugin-path-mismatch',
    });
  }
  if (typeof context.pluginVersion === 'string' && entry.version !== undefined) {
    manifest.plugins[index] = { ...entry, version: context.pluginVersion };
  }
}

function serializeMarketplaceChange(descriptor, manifest) {
  const text = `${JSON.stringify(manifest, null, 2)}\n`;
  const previous = `${JSON.stringify(descriptor.value, null, 2)}\n`;
  if (text === previous) return null;
  return {
    path: descriptor.path,
    change: 'modify',
    text,
    bytes: Buffer.from(text).toString('base64'),
    size: Buffer.byteLength(text),
    digest: createHash('sha256').update(text).digest('hex'),
  };
}

export function createContributionAdapter({ resolveRequest, ghCommand = 'gh', runGithubCommand }) {
  if (typeof resolveRequest !== 'function')
    throw new TypeError('resolveRequest must resolve catalog and installation provenance');
  const runGithub = runGithubCommand ?? ((args) => command(ghCommand, args));
  const reviewed = new Map();
  return {
    async inspect(request) {
      const context = await resolveRequest(request);
      const { root, all, review } = await inspectContribution(request, context);
      reviewed.set(review.reviewId, { request, context, root, all, review });
      await runGithub(['auth', 'status']);
      return review;
    },
    async isCurrent(proposal) {
      const saved = reviewed.get(proposal.review?.reviewId);
      if (!saved || JSON.stringify(saved.review) !== JSON.stringify(proposal.review)) return false;
      return isSavedReviewCurrent(saved, resolveRequest);
    },
    publish(proposal) {
      const saved = reviewed.get(proposal.review?.reviewId);
      if (!saved || JSON.stringify(saved.review) !== JSON.stringify(proposal.review)) {
        throw Object.assign(new Error('Contribution review is missing or has changed; review it again'), {
          code: 'stale-review',
        });
      }
      return publishProposal({ ...proposal, review: saved.review }, runGithub);
    },
  };
}
