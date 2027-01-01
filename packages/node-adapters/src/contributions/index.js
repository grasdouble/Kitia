import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { devNull, tmpdir } from 'node:os';
import { dirname, join, posix, resolve, sep } from 'node:path';
import { promisify } from 'node:util';

import { mayContainSecret } from '@grasdouble/kitia-domain/contributions';

import { restoreInstructionSource } from '../installations/instructions.js';
import { watchCatalog } from './catalog-check.js';
import { gitEnvironment } from './git-environment.js';
import { createGithubRunner, readableGithub } from './github.js';
import { addMarketplaceEntry, updateMarketplaceVersion } from './marketplace-manifest.js';
import { prepareFork } from './push-target.js';
import { normalizeNativeSkillEntry } from './skill-entry.js';
import { scanManagedSkill, SKILL_LIMITS } from './skill-paths.js';

export { createGithubRunner } from './github.js';
export { createContributionResolver } from './resolver.js';

const exec = promisify(execFile);
const { fileLimit: FILE_LIMIT, entryLimit: ENTRY_LIMIT } = SKILL_LIMITS;
const TOTAL_LIMIT = 8 * 1024 * 1024;
const SECRET_FILENAME =
  /^(?:\.env(?:\.(?!(?:example|sample|template)$).+)?|id_(?:rsa|dsa|ecdsa|ed25519)|credentials\.json|\.netrc|\.npmrc)$/i;
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
// What tools leave beside the files of the user.
const IGNORED = /^(?:\.git|\.hg|\.svn|\.DS_Store|\.cache|\.pytest_cache|__pycache__|node_modules)$/i;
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

async function ignoredByGit(root, path, env) {
  try {
    await command('git', ['-C', root, 'check-ignore', '--quiet', '--', path], { env });
    return true;
  } catch {
    return false;
  }
}

// `rules` are `{ rejectIgnored, tracked, excluded }`, and the `env` of Git.
async function collect(root, relativePath, files, total, rules) {
  const entries = await readdir(join(root, relativePath), { withFileTypes: true });
  for (const entry of entries) {
    await collectEntry(root, entry, relativePath, files, total, rules);
  }
  return files;
}

async function collectEntry(root, entry, relativePath, files, total, rules) {
  const path = relativePath ? `${relativePath}/${entry.name}` : entry.name;
  if (rules.excluded.has(path)) return total.omitted?.push(path);
  if (skipIgnored(entry.name, path, rules)) return total.automatic?.push(path);
  if (!safePath(path)) throw Object.assign(new Error(`Unsafe contribution path: ${path}`), { code: 'unsafe-path' });
  if (await skipGitIgnored(root, path, rules)) return total.automatic?.push(path);
  if (rules.rejectIgnored) countPackageEntry(path, total);
  await collectPath(root, path, files, total, rules);
}

// The directories of a package count too.
function countPackageEntry(path, total) {
  total.entries = (total.entries ?? 0) + 1;
  if (total.entries > ENTRY_LIMIT) throw overLimit(path);
}

function skipIgnored(name, path, { rejectIgnored, tracked }) {
  if (!IGNORED.test(name)) return false;
  // A package is published whole, so a client would not get what was tested.
  if (rejectIgnored)
    throw Object.assign(new Error(`Remove local metadata or dependencies before reviewing: ${path}`), {
      code: name.toLowerCase() === '.git' ? 'git-metadata' : 'local-metadata',
    });
  return name.toLowerCase() === '.git' || !tracked.has(path);
}

async function skipGitIgnored(root, path, { rejectIgnored, tracked, env }) {
  if (!(await ignoredByGit(root, path, env)) || tracked.has(path)) return false;
  if (rejectIgnored) throw Object.assign(new Error(`Git-ignored contribution file: ${path}`), { code: 'ignored-path' });
  return true;
}

async function collectPath(root, path, files, total, rules) {
  const absolute = join(root, path);
  const info = await lstat(absolute);
  if (info.isSymbolicLink()) throw Object.assign(new Error(`Symlink in contribution: ${path}`), { code: 'symlink' });
  if (info.isDirectory()) return collectDirectory(root, path, files, total, rules);
  if (!info.isFile())
    throw Object.assign(new Error(`Unsupported contribution entry: ${path}`), { code: 'unsupported-entry' });
  await collectFile(absolute, path, info.size, files, total);
}

async function collectDirectory(root, path, files, total, rules) {
  const previousCount = files.length;
  await collect(root, path, files, total, rules);
  if (rules.rejectIgnored && files.length === previousCount) {
    throw Object.assign(new Error(`Empty plugin package directory: ${path}`), { code: 'empty-directory' });
  }
}

function overLimit(path) {
  const limits = `2 MiB per file, 8 MiB in total and ${ENTRY_LIMIT} entries`;
  return Object.assign(new Error(`Contribution exceeds file limits at ${path} (${limits})`), { code: 'size-limit' });
}

async function collectFile(absolute, path, size, files, total, restore) {
  if (size > FILE_LIMIT || total.bytes + size > TOTAL_LIMIT || files.length + 1 > ENTRY_LIMIT) throw overLimit(path);
  const contents = await readFile(absolute);
  const { mode } = await lstat(absolute);
  const bytes = restore ? restore(contents) : contents;
  appendFile(path, bytes, files, total, Boolean(mode & 0o111));
}

function appendFile(path, bytes, files, total, executable) {
  if (bytes.length > FILE_LIMIT) throw overLimit(path);
  const digest = createHash('sha256').update(bytes).digest('hex');
  const text = contributionText(bytes);
  const secret = containsSecret(path, bytes, text);
  files.push({
    path,
    bytes: secret ? undefined : bytes.toString('base64'),
    text,
    secret,
    size: bytes.length,
    digest,
    ...(executable ? { executable } : {}),
  });
  total.bytes += bytes.length;
}

async function collectMappedEntry(root, request, context, env) {
  const { localEntry, mappedPath, instruction, provenance } = context;
  const info = await lstat(localEntry);
  if (!info.isFile() || !safePath(mappedPath)) {
    throw Object.assign(new Error(`Unsafe mapped contribution entry: ${mappedPath}`), { code: 'unsafe-path' });
  }
  if (request.mode === 'unmanaged' && (await ignoredByGit(root, localEntry, env))) return [];
  const files = [];
  const restore = instruction ? (bytes) => restoreInstructionSource(bytes, instruction, provenance.copy) : undefined;
  await collectFile(localEntry, mappedPath, info.size, files, { bytes: 0 }, restore);
  return files;
}

async function collectManagedSkill(root, request, { baseline, historical, nativeEntry }, env, automatic, omitted) {
  const paths = await scanManagedSkill(root, baseline ?? {}, historical, env, automatic);
  const files = [];
  const total = { bytes: 0 };
  omitted.push(...(request.exclude ?? []).filter((path) => paths.delete(path)));
  for (const [path, size] of paths) {
    // A missing historical file that cannot be proposed is not a deletion.
    if (size === null) files.push({ path, digest: baseline[path].digest });
    else {
      const restore =
        path === 'SKILL.md' && nativeEntry ? (bytes) => normalizeNativeSkillEntry(bytes, nativeEntry) : undefined;
      await collectFile(join(root, path), path, size, files, total, restore);
    }
  }
  return files;
}

// The files to propose. The paths that the rules leave out are added to `automatic`, and those that the request leaves
// out to `omitted`.
function collectContribution(root, request, context, env, automatic, omitted = []) {
  if (request.kind === 'skill' && request.mode === 'installed')
    return collectManagedSkill(root, request, context, env, automatic, omitted);
  if (context.localEntry) return collectMappedEntry(root, request, context, env);
  const rules = {
    rejectIgnored: request.kind === 'plugin',
    tracked: new Set(Object.keys(context.baseline ?? {})),
    excluded: new Set(request.exclude ?? []),
    env,
  };
  return collect(root, '', [], { bytes: 0, automatic, omitted }, rules);
}

function contributionText(bytes) {
  if (bytes.includes(0)) return null;
  try {
    return utf8.decode(bytes);
  } catch {
    return null;
  }
}

function containsSecret(path, bytes, text) {
  if (SECRET_FILENAME.test(posix.basename(path))) return true;
  if (text !== null) return mayContainSecret(text);
  return mayContainSecret(bytes.toString('latin1')) || mayContainSecret(bytes.toString('utf16le'));
}

function reviewedFile({ change, bytes, text, size, digest, secret, executable }, path, findings) {
  if (secret) findings.push({ code: 'secret', path, blocking: true });
  return {
    path,
    change,
    bytes: secret ? undefined : bytes,
    text: secret ? null : text,
    size,
    digest,
    ...(executable ? { executable } : {}),
  };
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

// What was reviewed is committed as it is: no conversion of line endings, no hook, and no signature to unlock.
const checkoutSettings = [
  ['core.autocrlf', 'false'],
  ['core.hooksPath', devNull],
  ['commit.gpgSign', 'false'],
];

async function runGit(args, env, identity) {
  return command('git', args, { env: { ...gitEnvironment(env, checkoutSettings), ...identity } });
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

async function prepareCheckout(checkout, review, env) {
  await runGit(['clone', '--no-checkout', review.repository, checkout], env);
  const { stdout: base } = await runGit(['-C', checkout, 'rev-parse', `origin/${review.baseBranch}`], env);
  if (base !== review.base) return base;
  await runGit(['-C', checkout, 'checkout', '-b', 'kitia/review', base], env);
  return base;
}

async function stageReviewedFiles(checkout, files, forceAdditions, env) {
  for (const file of files) {
    await stageReviewedFile(checkout, file);
    if (forceAdditions && file.change === 'add') {
      await runGit(['-C', checkout, '--literal-pathspecs', 'add', '--force', '--', file.path], env);
    }
  }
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
  // A file that the repository already has keeps its own mode.
  if (file.change === 'add' && file.executable) await chmod(target, 0o755);
}

// The commit is of the GitHub account, whose public address it shows, and not of the local Git configuration.
function commitIdentity(author) {
  if (!author) return undefined;
  const { name, email } = author;
  return { GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email };
}

async function commitReviewedFiles(checkout, title, author, env) {
  await runGit(['-C', checkout, 'add', '--all'], env);
  await runGit(['-C', checkout, 'commit', '-m', title], env, commitIdentity(author));
}

// The repository a branch is pushed to, as GitHub names it.
const pushName = ({ pushRepositoryName, repositoryName, repository }) =>
  pushRepositoryName ?? repositoryName ?? repository;

async function publishBranch(checkout, review, branch, env) {
  const pushRepository = review.pushRepository ?? review.repository;
  const pushRemote = pushRepository === review.repository ? 'origin' : 'kitia-push';
  if (pushRemote !== 'origin') await runGit(['-C', checkout, 'remote', 'add', pushRemote, pushRepository], env);
  const { stdout: remoteBranch } = await runGit(['ls-remote', pushRepository, `refs/heads/${branch}`], env);
  if (remoteBranch)
    return assertMatchingRemoteBranch(checkout, { pushRepository, name: pushName(review), branch }, env);
  await runGit(['-C', checkout, 'push', pushRemote, `HEAD:refs/heads/${branch}`], env);
}

// The changes of a commit: the path, and the mode and contents before and after of every file.
async function committedChanges(checkout, commit, env) {
  const { stdout: parents } = await runGit(['-C', checkout, 'rev-list', '--parents', '--max-count=1', commit], env);
  if (parents.split(' ').length !== 2) return undefined;
  const options = ['-r', '--no-renames', '--full-index', '--no-ext-diff'];
  const { stdout } = await runGit(['-C', checkout, 'diff-tree', ...options, `${commit}^`, commit], env);
  return stdout;
}

// The catalog can have moved since the branch was pushed, so its changes are compared and not its whole tree.
async function assertMatchingRemoteBranch(checkout, { pushRepository, name, branch }, env) {
  await runGit(['-C', checkout, 'fetch', pushRepository, branch], env);
  if ((await committedChanges(checkout, 'FETCH_HEAD', env)) !== (await committedChanges(checkout, 'HEAD', env)))
    throw Object.assign(
      new Error(`The existing branch ${name}:${branch} does not match this contribution. It was not changed.`),
      { code: 'branch-conflict' },
    );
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
      // Only the owner of a personal fork changes it.
      ...(review.headOwner ? ['--no-maintainer-edit'] : []),
    ]);
    return { url: stdout };
  } catch (error) {
    return recoverPullRequest(head, branch, review, runGithubCommand, error);
  }
}

async function recoverPullRequest(head, branch, review, runGithubCommand, error) {
  try {
    const { stdout } = await runGithubCommand([
      'pr',
      'view',
      head,
      '--repo',
      review.repositoryName ?? review.repository,
      '--json',
      'url',
      '--jq',
      '.url',
    ]);
    return { url: stdout };
  } catch {
    throw new Error(
      `Contribution branch ${pushName(review)}:${branch} is available. The pull request could not be confirmed; retry the same proposal. ${error.message}`,
      { cause: error },
    );
  }
}

// The patch of each reviewed file against the base branch, from the same staging as the pull request, and what would
// make the catalog unusable.
async function stagedReview(review, { request, context, forceAdditions, env }) {
  const root = await mkdtemp(join(tmpdir(), 'kitia-contribution-'));
  try {
    const checkout = join(root, 'repo');
    if ((await prepareCheckout(checkout, review, env)) !== review.base) throw staleReview();
    const catalogProblem = context.provenance?.setup ? watchCatalog(checkout, request, context) : () => undefined;
    await stageReviewedFiles(checkout, review.files, forceAdditions, env);
    const problem = catalogProblem(review);
    await runGit(['-C', checkout, 'add', '--all'], env);
    const patches = new Map();
    for (const { path } of review.files) patches.set(path, await stagedPatch(checkout, path, env));
    return { patches, problem };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

function staleReview() {
  return Object.assign(new Error('Contribution review is missing or has changed; review it again'), {
    code: 'stale-review',
  });
}

// A patch can also show what the repository had: a secret there is not shown either.
async function stagedPatch(checkout, path, env) {
  const options = ['--no-ext-diff', '--no-textconv', '--no-color', '--no-renames', '--no-relative', '--unified=2'];
  const args = ['-C', checkout, '--literal-pathspecs', 'diff', '--cached', ...options, '--', path];
  const { stdout } = await exec('git', args, {
    env: gitEnvironment(env, checkoutSettings),
    maxBuffer: 8 * 1024 * 1024,
  });
  return mayContainSecret(stdout) || SECRET_FILENAME.test(posix.basename(path)) ? undefined : stdout;
}

// The same proposal always has the same branch, so sending it again after a failure reuses what was already pushed. The
// changes of an artifact stay the same proposal when the catalog moves. A plugin is reviewed against one base.
async function proposalBranch(checkout, review, kind, env) {
  const { account, repository, pushRepository, baseBranch, base } = review;
  const target = kind === 'plugin' ? [pushRepository, base] : [repository, baseBranch];
  const identity = JSON.stringify([account, ...target, await committedChanges(checkout, 'HEAD', env)]);
  return `kitia/contribute-${createHash('sha256').update(identity).digest('hex').slice(0, 32)}`;
}

async function publishProposal(proposal, runGithubCommand, { kind, author, forceAdditions, wait, env }) {
  const { review } = proposal;
  if (!review.repository || !review.baseBranch || !review.base)
    throw new Error('Review is missing repository/base provenance');
  await runGithubCommand(['auth', 'status']);
  const root = await mkdtemp(join(tmpdir(), 'kitia-contribution-'));
  try {
    const checkout = join(root, 'repo');
    const base = await prepareCheckout(checkout, review, env);
    if (base !== review.base) return { submitted: false, reason: 'stale-review' };
    await stageReviewedFiles(checkout, review.files, forceAdditions, env);
    await commitReviewedFiles(checkout, proposal.title, author, env);
    const branch = await proposalBranch(checkout, review, kind, env);
    // The first change outside this computer: everything that can fail locally is done.
    if (review.headOwner) await prepareFork(runGithubCommand, review, wait);
    if (!(await isBaseCurrent(review, env))) return { submitted: false, reason: 'stale-review' };
    await publishBranch(checkout, review, branch, env);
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

async function isSavedReviewCurrent(saved, resolveRequest, env) {
  const context = await resolveRequest(saved.request);
  if (!sameReviewContext(context, saved.context)) return false;
  const root = selectedRoot(saved.request, context);
  if (root !== saved.root) return false;
  const current = await collectContribution(root, saved.request, context, env);
  if (JSON.stringify(snapshotFiles(current)) !== JSON.stringify(snapshotFiles(saved.all))) return false;
  return isBaseCurrent(saved.review, env);
}

async function isBaseCurrent({ repository, baseBranch, base }, env) {
  const { stdout } = await runGit(['ls-remote', repository, `refs/heads/${baseBranch}`], env);
  return stdout.trim().split(/\s+/)[0] === base;
}

function sameReviewContext(context, previous) {
  return sameRepository(context, previous) && sameReviewPaths(context, previous) && sameReviewInputs(context, previous);
}

function sameRepository(context, previous) {
  return (
    context.repository === previous.repository &&
    context.baseBranch === previous.baseBranch &&
    samePushTarget(context, previous)
  );
}

function samePushTarget(context, previous) {
  const target = ({ repository, pushRepository = repository, visibility, plannedFork = false }) =>
    JSON.stringify([pushRepository, visibility, plannedFork]);
  return target(context) === target(previous);
}

function sameReviewPaths(context, previous) {
  return (
    context.repositoryPath === previous.repositoryPath &&
    context.mappedPath === previous.mappedPath &&
    context.localEntry === previous.localEntry &&
    JSON.stringify(context.existingPaths ?? []) === JSON.stringify(previous.existingPaths ?? [])
  );
}

function baselineIdentity({ baseline, historical, upstream }) {
  return JSON.stringify([baseline, historical && [...historical], upstream]);
}

function sameMarketplaceManifest(context, previous) {
  return JSON.stringify(context.marketplaceManifest ?? null) === JSON.stringify(previous.marketplaceManifest ?? null);
}

function sameProvenance(context, previous) {
  return JSON.stringify(context.provenance ?? null) === JSON.stringify(previous.provenance ?? null);
}

function sameReviewInputs(context, previous) {
  return (
    baselineIdentity(context) === baselineIdentity(previous) &&
    sameMarketplaceManifest(context, previous) &&
    sameProvenance(context, previous)
  );
}

function snapshotFiles(entries) {
  return entries.map(({ path, digest }) => [path, digest]).sort(([left], [right]) => left.localeCompare(right));
}

// A mistyped exclusion would publish the file it was meant to keep.
function validateExclusionsFound({ exclude = [] }, { baseline = {} }, files, omitted, automatic) {
  // A deleted file is only in the baseline.
  const known = new Set([...files.map(({ path }) => path), ...Object.keys(baseline), ...omitted]);
  const left = (path) => automatic.some((skipped) => path === skipped || path.startsWith(`${skipped}/`));
  const missing = exclude.find((path) => !known.has(path) && !left(path));
  if (missing === undefined) return;
  throw Object.assign(new Error(`Excluded file is not in the selected artifact: ${JSON.stringify(missing)}`), {
    code: 'invalid-exclusions',
  });
}

async function inspectContribution(request, context, env) {
  const root = selectedRoot(request, context);
  validatePluginPackagePath(request, context);
  const automatic = [];
  const omittedPaths = [];
  const all = await collectContribution(root, request, context, env, automatic, omittedPaths);
  validateExclusionsFound(request, context, all, omittedPaths, automatic);
  validateCollectedEntries(request, context, all);
  const resolvedContext = resolvePluginVersion(request, context, all);
  const omitted = new Set(request.exclude);
  const files = compareFiles(all, resolvedContext.baseline).filter(({ path }) => !omitted.has(path));
  assertUnchangedUpstream(files, resolvedContext);
  const marketplaceFile = request.kind === 'plugin' ? pluginManifestChange(request, resolvedContext) : null;
  validateNonEmptyReview(request, files, marketplaceFile);
  const prefix = validateRepositoryPrefix(resolvedContext.repositoryPath);
  validateUnmanagedDestinations(request, resolvedContext, files, prefix);
  const review = createReview(resolvedContext, files, marketplaceFile, prefix);
  return { root, all, review, automatic: automatic.sort() };
}

function assertUnchangedUpstream(files, { baseline, upstream }) {
  if (!upstream) return;
  for (const { path } of files) {
    const pinned = baseline[path];
    const current = upstream[path];
    if (pinned?.digest !== current?.digest || pinned?.executable !== current?.executable) {
      throw new Error(`Installed baseline does not match the upstream file at ${path}`);
    }
  }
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

function validPluginVersion(version) {
  if (version === undefined) return true;
  return typeof version === 'string' && /^[a-z\d][a-z\d._+-]{0,127}$/i.test(version) && !version.includes('..');
}

function resolvePluginVersion(request, context, all) {
  if (request.kind !== 'plugin') return context;
  const { path, manifest } = findPluginPackageManifest(all, context.client);
  if (!validPluginVersion(manifest.version))
    throw Object.assign(new Error(`Invalid plugin version in ${path}.`), { code: 'invalid-plugin-version' });
  return { ...context, pluginVersion: manifest.version };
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
  const reviewFindings = [];
  const reviewFiles = files.map((file) =>
    reviewedFile(file, prefix ? `${prefix}/${file.path}` : file.path, reviewFindings),
  );
  if (marketplaceFile) reviewFiles.push(reviewedFile(marketplaceFile, marketplaceFile.path, reviewFindings));
  if (context.problem) reviewFindings.push({ code: 'destination', message: context.problem, blocking: true });
  return {
    reviewId: randomUUID(),
    repository: context.repository,
    repositoryName: context.repositoryName,
    baseBranch: context.baseBranch,
    base: context.base,
    pushRepository: context.pushRepository ?? context.repository,
    pushRepositoryName: context.pushRepositoryName,
    headOwner: context.headOwner,
    account: context.account,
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
  const index = descriptor.value.plugins.findIndex((entry) => entry?.name?.toLowerCase() === name.toLowerCase());
  const edit = request.mode === 'add' ? addMarketplacePlugin : updateMarketplacePlugin;
  return marketplaceChange(descriptor, edit(descriptor, index, name, context));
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

function addMarketplacePlugin(descriptor, index, name, { repositoryPath, pluginVersion }) {
  if (index >= 0)
    throw Object.assign(new Error(`Marketplace already contains plugin: ${name}`), { code: 'plugin-exists' });
  if (!safePath(repositoryPath))
    throw Object.assign(new Error('Plugin package must be in a repository-relative path'), { code: 'unsafe-path' });
  return addMarketplaceEntry(descriptor, {
    name,
    source: `./${repositoryPath}`,
    ...(pluginVersion ? { version: pluginVersion } : {}),
  });
}

function updateMarketplacePlugin(descriptor, index, name, context) {
  if (index < 0)
    throw Object.assign(new Error(`Marketplace plugin was not found: ${name}`), { code: 'plugin-not-found' });
  const recordedSource = descriptor.value.plugins[index].source;
  if (
    typeof recordedSource !== 'string' ||
    (recordedSource.startsWith('./') ? recordedSource.slice(2) : recordedSource) !== context.repositoryPath
  ) {
    throw Object.assign(new Error('Marketplace plugin package path does not match the recorded source'), {
      code: 'plugin-path-mismatch',
    });
  }
  return updateMarketplaceVersion(descriptor, index, context.pluginVersion);
}

function marketplaceChange(descriptor, text) {
  if (text === descriptor.text) return null;
  const bytes = Buffer.from(text);
  const secret = containsSecret(descriptor.path, bytes, text);
  return {
    path: descriptor.path,
    change: 'modify',
    text,
    secret,
    bytes: secret ? undefined : bytes.toString('base64'),
    size: bytes.length,
    digest: createHash('sha256').update(bytes).digest('hex'),
  };
}

// `env` is the environment of every Git and GitHub command.
export function createContributionAdapter({ resolveRequest, runGithubCommand, wait, env = process.env }) {
  if (typeof resolveRequest !== 'function')
    throw new TypeError('resolveRequest must resolve catalog and installation provenance');
  const runGithub = readableGithub(createGithubRunner({ runGithubCommand, env }));
  const reviewed = new Map();
  const savedReview = (proposal) => {
    const saved = reviewed.get(proposal.review?.reviewId);
    return saved && JSON.stringify(saved.review) === JSON.stringify(proposal.review) ? saved : undefined;
  };
  const forcesAdditions = ({ request }) => request.kind === 'skill' && request.mode === 'installed';
  // The same staging tells both, so it is kept with the review.
  async function stage(saved) {
    const { review, request, context } = saved;
    saved.staged ??= await stagedReview(review, { request, context, forceAdditions: forcesAdditions(saved), env });
    return saved.staged;
  }
  async function checkCatalog(saved) {
    if (!saved.context.provenance?.setup) return;
    const { problem } = await stage(saved);
    if (problem) saved.review.findings.push({ code: 'catalog', message: problem, blocking: true });
  }
  return {
    async inspect(request) {
      const context = await resolveRequest(request);
      const inspected = await inspectContribution(request, context, env);
      const { review } = inspected;
      const saved = { request, context, ...inspected };
      reviewed.set(review.reviewId, saved);
      if (review.findings.length) return review;
      await runGithub(['auth', 'status']);
      await checkCatalog(saved);
      return review;
    },
    async isCurrent(proposal) {
      const saved = savedReview(proposal);
      if (!saved || saved.review.findings.length) return false;
      return isSavedReviewCurrent(saved, resolveRequest, env);
    },
    // For an interface that shows changes rather than files: the patches of a review by path, and the paths that the
    // rules left out. A review that cannot be submitted has no patches.
    async describe(proposal) {
      const saved = savedReview(proposal);
      if (!saved) throw staleReview();
      const { review, automatic } = saved;
      const { patches } = review.findings.length ? { patches: new Map() } : await stage(saved);
      return { patches, excluded: automatic };
    },
    publish(proposal) {
      const saved = savedReview(proposal);
      if (!saved || saved.review.findings.length) throw staleReview();
      const { request, context } = saved;
      const options = { kind: request.kind, author: context.author, forceAdditions: forcesAdditions(saved), wait, env };
      return publishProposal({ ...proposal, review: saved.review }, runGithub, options);
    },
  };
}
