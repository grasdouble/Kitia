import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, lstat, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, isAbsolute, join, posix, relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';

import { scanInstalledInventory } from '@grasdouble/kitia-application/inventory';
import { isClientInternalDirectory } from '@grasdouble/kitia-domain/inventory';
import { githubMarketplaceRepository } from '@grasdouble/kitia-domain/plugins';
import { createInstalledInventoryReader } from '@grasdouble/kitia-node-adapters/inventory';
import { createNativeMarketplaceClients } from '@grasdouble/kitia-node-adapters/plugins';

import { prepareInstruction } from '../installations/instructions.js';
import { createSourceInspection } from '../source-inspection/index.js';
import { gitEnvironment } from './git-environment.js';
import { createGithubRunner, isNotFound, readableGithub } from './github.js';
import { findPushTarget, readCatalogRepository } from './push-target.js';
import { normalizeNativeSkillEntry } from './skill-entry.js';
import { managedSkillHasChanges, SKILL_LIMITS } from './skill-paths.js';

function invalidArgument(message) {
  return Object.assign(new Error(message), { code: 'INVALID_ARGUMENT' });
}

const exec = promisify(execFile);
function hasUnsafePathCharacter(value) {
  for (const character of value) {
    const code = character.codePointAt(0);
    if (character === ':' || code < 32 || (code >= 127 && code <= 159)) return true;
  }
  return false;
}

const SAFE_PATH = (value) =>
  typeof value === 'string' &&
  value.length > 0 &&
  !isAbsolute(value) &&
  !value.includes('\\') &&
  !hasUnsafePathCharacter(value) &&
  !value.startsWith('/') &&
  value.split('/').every((part) => part && part !== '.' && part !== '..');
const STANDALONE_KINDS = new Set(['skill', 'agent', 'instruction']);
const CLIENTS = new Set(['claude', 'copilot', 'omp']);
const ROOTS = {
  skill: ['skills'],
  agent: ['agents', '.agents/agents', '.claude/agents', '.github/agents', '.copilot/agents'],
  instruction: ['instructions', '.agents/instructions', '.claude/rules', '.github/instructions'],
};
const LOCAL_COPY_ROOTS = {
  skill: {
    project: ['.agents/skills', '.github/skills', '.claude/skills', '.vibe/skills'],
    user: ['.agents/skills', '.copilot/skills', '.claude/skills'],
  },
  agent: {
    project: ['.agents/agents', '.github/agents', '.claude/agents', 'agents'],
    user: ['.agents/agents', '.copilot/agents', '.claude/agents'],
  },
  instruction: { project: ['.agents/instructions', '.github/instructions', 'instructions', '.claude/rules'] },
};
const MANIFESTS = {
  claude: ['.claude-plugin/marketplace.json'],
  copilot: [
    'marketplace.json',
    '.plugin/marketplace.json',
    '.github/plugin/marketplace.json',
    '.claude-plugin/marketplace.json',
  ],
  omp: ['.omp-plugin/marketplace.json', '.claude-plugin/marketplace.json'],
};

function within(root, path) {
  const child = relative(root, path);
  return child !== '' && child !== '..' && !child.startsWith(`..${sep}`) && !isAbsolute(child);
}

function absoluteRoot(scope, options, ctx) {
  if (scope === 'user') return resolve(ctx.home);
  return resolve(ctx.cwd, options.target ?? '.');
}

function parseRepositoryUrl(repository) {
  try {
    return new URL(repository);
  } catch {
    throw new Error('Contribution source must be a GitHub repository URL');
  }
}

function isSupportedRepositoryUrl(url, parts) {
  return (
    url.protocol === 'https:' &&
    url.hostname === 'github.com' &&
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash &&
    parts.length === 2
  );
}

function repoCoordinates(repository) {
  const url = parseRepositoryUrl(repository);
  const parts = url.pathname.split('/').filter(Boolean);
  if (!isSupportedRepositoryUrl(url, parts)) throw new Error('Contribution source must be a GitHub repository URL');
  const repo = parts[1].replace(/\.git$/i, '');
  if (!repo) throw new Error('Contribution source must be a GitHub repository URL');
  const repositoryName = `${parts[0]}/${repo}`;
  return { repository: `https://github.com/${repositoryName}.git`, repositoryName };
}

function recordedRepositoryName(source) {
  if (typeof source !== 'string') return undefined;
  if (/^[\w.-]+\/[\w.-]+$/.test(source)) return source.toLowerCase();
  try {
    return repoCoordinates(source).repositoryName.toLowerCase();
  } catch {
    return undefined;
  }
}

function matchesCatalogRepository(source, configuredUrl) {
  return recordedRepositoryName(source) === repoCoordinates(configuredUrl).repositoryName.toLowerCase();
}

async function defaultBranchHead(repository, repositoryName, branch, ctx) {
  const args = ['ls-remote', '--heads', repository, `refs/heads/${branch}`];
  const options = { cwd: ctx.cwd, env: gitEnvironment(ctx.env) };
  const result = ctx.runGitCommand
    ? await ctx.runGitCommand(args, options)
    : await exec('git', args, { ...options, encoding: 'utf8', maxBuffer: 1024 * 1024 });
  const base = result.stdout.trim().split(/\s+/)[0];
  if (!/^[\da-f]{40,64}$/i.test(base ?? '')) throw new Error(`Cannot resolve the default branch for ${repositoryName}`);
  return base;
}

async function repositoryContext(source, ctx, runGithub) {
  const { repository, repositoryName } = repoCoordinates(source);
  const { upstream, baseBranch, visibility } = await readCatalogRepository(runGithub, repositoryName);
  const base = await defaultBranchHead(repository, repositoryName, baseBranch, ctx);
  return { upstream, repo: { repository, repositoryName, baseBranch, base, visibility } };
}

// The repository of a proposal, and where its branch is pushed.
async function contributionTarget(source, ctx, runGithub) {
  const { upstream, repo } = await repositoryContext(source, ctx, runGithub);
  return { ...repo, ...(await findPushTarget(runGithub, upstream)) };
}

function requireCatalogPorts(ctx) {
  if (!ctx.catalogDefinitions || !ctx.catalogIndex || !ctx.indexFileFor) {
    throw new Error('Catalog contribution requires configured catalog definitions and indexes');
  }
}

function selectCatalogDefinition(definitions, name) {
  const matches = definitions.filter((definition) => definition.name === name || definition.id === name);
  if (matches.length !== 1) throw new Error(matches.length ? `Ambiguous catalog: ${name}` : `Unknown catalog: ${name}`);
  return matches[0];
}

function assertCatalogAvailable(snapshot, definition) {
  const unavailable = snapshot.unavailable?.find((item) => item.catalog === definition.name);
  if (unavailable)
    throw new Error(`Catalog ${definition.name} is unavailable: ${unavailable.error?.message ?? 'index error'}`);
}

async function readConfiguredIndex(ctx, definition) {
  try {
    return JSON.parse(await readFile(ctx.indexFileFor(definition), 'utf8'));
  } catch (error) {
    throw new Error(`Cannot read catalog ${definition.name} index: ${error.message}`);
  }
}

function assertCatalogIndex(index, definition) {
  const valid =
    index.catalog_version === 1 &&
    index.catalog_name === definition.name &&
    matchesCatalogRepository(index.source_repository, definition.url) &&
    /^[\da-f]{40,64}$/i.test(index.source_ref ?? '') &&
    Array.isArray(index.resources);
  if (!valid) throw new Error(`Catalog ${definition.name} index provenance does not match its configuration`);
}

async function readCatalogDefinition(ctx, name) {
  requireCatalogPorts(ctx);
  const definition = selectCatalogDefinition(await ctx.catalogDefinitions.list(), name);
  const snapshot = await ctx.catalogIndex.read();
  assertCatalogAvailable(snapshot, definition);
  const index = await readConfiguredIndex(ctx, definition);
  assertCatalogIndex(index, definition);
  return { definition, snapshot, index };
}

function missingPathInfo(error) {
  if (error.code === 'ENOENT') return null;
  throw error;
}

async function pathInfo(path) {
  try {
    return await lstat(path);
  } catch (error) {
    return missingPathInfo(error);
  }
}

async function assertNoSymlinkPath(root, path) {
  const rootInfo = await lstat(root);
  if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory())
    throw new Error('Contribution root must be a regular directory');
  let current = root;
  for (const part of relative(root, path).split(sep).filter(Boolean)) {
    current = join(current, part);
    const info = await pathInfo(current);
    if (!info) break;
    if (info.isSymbolicLink()) throw new Error(`Symlink in selected contribution path: ${current}`);
  }
}

function copyPath(copy, root) {
  if (typeof copy !== 'string' || !SAFE_PATH(copy))
    throw invalidArgument('--copy must be a root-relative path without traversal');
  const entry = resolve(root, ...copy.split('/'));
  if (!within(root, entry)) throw invalidArgument('--copy must stay inside the selected root');
  return entry;
}

function matchesCopyIdentity(copy, entry, kind, id, roots) {
  const leaf = id.split('/').at(-1);
  const basename = entry.slice(entry.lastIndexOf(sep) + 1).toLowerCase();
  if (kind === 'skill') return basename === 'skill.md' && roots.some((base) => copy === `${base}/${id}/SKILL.md`);
  return markdownCopyNames(kind, leaf, copy).includes(basename);
}

function markdownCopyNames(kind, leaf, copy) {
  if (kind === 'agent') return [`${leaf}.agent.md`, `${leaf}.md`];
  return copy.startsWith('.claude/rules/') ? [`${leaf}.instructions.md`, `${leaf}.md`] : [`${leaf}.instructions.md`];
}

function assertCopyAllowed(copy, entry, kind, scope, id) {
  const roots = LOCAL_COPY_ROOTS[kind]?.[scope] ?? [];
  if (!roots.some((base) => copy.startsWith(`${base}/`)))
    throw invalidArgument(`--copy is outside the ${scope} ${kind} inventory`);
  if (!matchesCopyIdentity(copy, entry, kind, id, roots)) {
    throw invalidArgument(
      kind === 'skill'
        ? '--copy must select this identifier’s skill SKILL.md entry'
        : '--copy must select a Markdown entry matching the identifier',
    );
  }
}

async function safeCopyPath(copy, root, kind, scope, id) {
  const entry = copyPath(copy, root);
  assertCopyAllowed(copy, entry, kind, scope, id);
  assertNotClientInternal(copy);
  await assertNoSymlinkPath(root, entry);
  return entry;
}

function copyCandidates(kind, id, scope) {
  const roots = LOCAL_COPY_ROOTS[kind]?.[scope] ?? [];
  const leaf = id.split('/').at(-1);
  if (kind === 'skill') return roots.map((base) => `${base}/${id}/SKILL.md`);
  if (kind === 'agent') return roots.flatMap((base) => [`${base}/${leaf}.agent.md`, `${base}/${leaf}.md`]);
  return roots
    .map((base) => `${base}/${leaf}.instructions.md`)
    .concat(scope === 'project' ? [`.claude/rules/${leaf}.md`] : []);
}

async function existingCandidates(candidates, root) {
  const found = [];
  for (const candidate of candidates) {
    const path = resolve(root, ...candidate.split('/'));
    if (await pathInfo(path)) found.push(path);
  }
  return found;
}

function uniqueDetectedCopy(found) {
  if (found.length === 1) return found[0];
  throw new Error(
    found.length
      ? 'Multiple local copies match; select one with --copy'
      : 'No local copy found; select an entry with --copy',
  );
}

function assertNotClientInternal(path) {
  if (isClientInternalDirectory(posix.dirname(path)))
    throw invalidArgument(`A copy in a hidden directory of a client cannot be proposed: ${path}`);
}

async function findStandaloneCopy(kind, id, scope, scopeRoot, copy) {
  if (copy !== undefined) return safeCopyPath(copy, scopeRoot, kind, scope, id);
  const found = await existingCandidates(copyCandidates(kind, id, scope), scopeRoot);
  const selected = uniqueDetectedCopy(found);
  assertNotClientInternal(relative(scopeRoot, selected).split(sep).join('/'));
  await assertNoSymlinkPath(scopeRoot, selected);
  return selected;
}

function customMappings(mappings) {
  if (Array.isArray(mappings)) return mappings;
  return Object.entries(mappings ?? {}).flatMap(([kind, paths]) =>
    (Array.isArray(paths) ? paths : [paths]).map((path) => ({ kind, path })),
  );
}

function assertBasicDestination(kind, id, directory) {
  if (id.includes('/')) throw new Error('Basic catalog contributions require a single-segment identifier');
  if (!ROOTS[kind].some((base) => directory === base || directory.startsWith(`${base}/`))) {
    throw new Error(`Catalog Basic layout does not discover ${directory} for ${kind}`);
  }
}

function assertCustomDestination(kind, directory, mappings) {
  const matches = customMappings(mappings).filter(
    (entry) =>
      entry.kind === kind &&
      typeof entry.path === 'string' &&
      (entry.path === directory || directory.startsWith(`${entry.path}/`)),
  );
  if (!matches.length) throw new Error(`Catalog Custom mappings do not discover ${directory} for ${kind}`);
  if (matches.some((entry) => entry.id !== undefined))
    throw new Error('Catalog Custom mapping fixes the artifact identifier and cannot accept a new contribution');
}

function destinationFor(kind, id, destination, setup, mappings) {
  const directory = destination ?? ROOTS[kind][0];
  if (!SAFE_PATH(directory)) throw invalidArgument('--destination must be a safe repository-relative directory');
  if (setup === 'basic') assertBasicDestination(kind, id, directory);
  else assertCustomDestination(kind, directory, mappings);
  return kind === 'skill' ? `${directory}/${id}` : directory;
}

function mappedBasename(kind, id, entry) {
  const name = id.split('/').at(-1);
  const actual = entry.slice(entry.lastIndexOf(sep) + 1);
  const stem = actual.replace(/\.md$/i, '').replace(kind === 'agent' ? /\.agent$/i : /\.instructions$/i, '');
  if (kind !== 'skill' && stem !== name)
    throw new Error(`Selected entry does not match contribution identifier: ${id}`);
  return actual;
}

function sourceFileBytes(file) {
  const bytes = Buffer.isBuffer(file.contentsBytes)
    ? file.contentsBytes
    : Buffer.isBuffer(file.bytes)
      ? file.bytes
      : typeof file.bytes === 'string'
        ? Buffer.from(file.bytes, 'base64')
        : typeof file.contents === 'string'
          ? Buffer.from(file.contents, 'utf8')
          : typeof file.text === 'string'
            ? Buffer.from(file.text, 'utf8')
            : null;
  if (!bytes) throw new Error(`Pinned source file cannot be verified: ${file.path}`);
  return bytes;
}

function sourceFileInfo(file) {
  const bytes = sourceFileBytes(file);
  return { digest: createHash('sha256').update(bytes).digest('hex'), size: bytes.length, executable: file.executable };
}

function sourceDirectory(resource) {
  if (resource.kind !== 'skill') return resource.path;
  return resource.path.endsWith('/SKILL.md') ? dirname(resource.path).split(sep).join('/') : resource.path;
}

function catalogEntryPath(resource) {
  const directory = sourceDirectory(resource);
  return posix.join(directory, resource.entry ?? 'SKILL.md');
}

function sourceFilesUnder(directory, inspection) {
  const prefix = `${directory}/`;
  const files = Object.create(null);
  for (const file of inspection.files ?? []) {
    if (!file.path.startsWith(prefix)) continue;
    const path = file.path.slice(prefix.length);
    if (path) files[path] = sourceFileInfo(file);
  }
  return files;
}

function mappedSourceFile(resource, inspection) {
  const path = catalogEntryPath(resource);
  return inspection.files?.find((item) => item.path === path);
}

function managedFileBaseline(resource, inspection, { record, path }) {
  const file = mappedSourceFile(resource, inspection);
  if (!file) throw new Error(`Cannot verify pinned source files for ${resource.kind} ${resource.id}`);
  const source = sourceFileBytes(file);
  const instruction = resource.kind === 'instruction' ? source : undefined;
  const installed = instruction ? prepareInstruction(source, file.path).render(path) : source;
  if (record.files?.[path]?.sha256 !== createHash('sha256').update(installed).digest('hex')) {
    throw new Error(`Installed baseline does not match the pinned catalog source at ${path}`);
  }
  return { baseline: { [resource.entry]: sourceFileInfo(file) }, instruction };
}

function historicalSkillFiles(selected, inspected, baseline, prefix) {
  const { record, path } = selected;
  const tree = record.installedSkillTrees?.[path];
  if (tree && tree !== inspected.sourceTree)
    throw new Error('Recorded installed skill tree does not match the pinned catalog tree');
  const missing = new Set();
  for (const file of Object.keys(baseline)) {
    if (Object.hasOwn(record.files, `${prefix}${file}`)) continue;
    if (record.verifiedSkillCopies?.includes(path)) {
      throw new Error(`Installed baseline does not match the pinned catalog source at ${prefix}${file}`);
    }
    missing.add(file);
  }
  return missing;
}

function assertNoExtraLockedFiles(files, baseline, prefix, nativeEntry) {
  for (const [installedPath, locked] of Object.entries(files)) {
    if (!installedPath.startsWith(prefix) || installedPath === nativeEntry) continue;
    const sourcePath = installedPath.slice(prefix.length);
    if (!locked || !Object.hasOwn(baseline, sourcePath) || locked.sha256 !== baseline[sourcePath].digest) {
      throw new Error(`Installation lock contains unverified upstream content at ${installedPath}`);
    }
  }
}

async function verifySkillBaseline(selected, inspected, resource, localArtifactRoot, baseline) {
  const prefix = `${localArtifactRoot}/`;
  const historical = historicalSkillFiles(selected, inspected, baseline, prefix);
  const nativeEntry = await verifyNativeEntry(selected, inspected, resource, baseline);
  assertNoExtraLockedFiles(selected.record.files, baseline, prefix, nativeEntry && selected.path);
  return { baseline, historical, nativeEntry };
}

async function verifyNativeEntry(selected, inspected, resource, baseline) {
  const { record, path, entry } = selected;
  if (record.files[path]?.sha256 === baseline['SKILL.md']?.digest) return;
  // Old GitHub CLI installs fingerprinted an entry with injected metadata rather than the pinned bytes.
  const info = await lstat(entry);
  if (info.size > SKILL_LIMITS.fileLimit) throw new Error(`Cannot verify oversized native skill entry: ${path}`);
  const file = inspected.files.find(({ path }) => path === catalogEntryPath(resource));
  const native = {
    source: sourceFileBytes(file),
    repository: recordedRepositoryName(record.sourceRepository),
    path: record.sourcePath,
    pin: record.sourceRef ?? null,
    tree: inspected.sourceTree,
  };
  try {
    normalizeNativeSkillEntry(await readFile(entry), native);
  } catch (error) {
    throw new Error(`Installed baseline does not match the pinned catalog source at ${path}`, { cause: error });
  }
  return native;
}

function matchingCatalogResource(resources, request) {
  return resources.find((resource) => resource.kind === request.kind && resource.id === request.id);
}

function assertManagedResource(existing, definition, request) {
  if (!existing) throw new Error(`No installed catalog resource matches ${request.kind} ${request.id}`);
  if (!matchesCatalogRepository(existing.sourceRepository, definition.url))
    throw new Error('Installed resource repository no longer matches the configured catalog');
}

function managedInventoryRecords(items, request, catalog) {
  return items.filter(
    (item) => item.managed && item.kind === request.kind && item.id === request.id && item.catalog === catalog,
  );
}

function managedEntryPaths(records, kind) {
  return records.flatMap((record) =>
    (record.paths ?? [])
      .filter((path) => (kind === 'skill' ? path.endsWith('/SKILL.md') : path.toLowerCase().endsWith('.md')))
      .map((path) => ({ record, path })),
  );
}

function uniqueChangedManagedEntry(entries) {
  const changed = entries.filter(({ record }) => record.status !== 'current');
  const unique = [...new Map(changed.map((entry) => [entry.path, entry])).values()];
  return requireChangedCopy(unique, ({ path }) => path);
}

function requireChangedCopy(copies, pathFor) {
  if (copies.length !== 1) {
    const choices = copies.map(pathFor).join(', ');
    throw new Error(
      copies.length
        ? `Multiple changed managed copies match; select a verified copy with --copy: ${choices}`
        : 'No local changes to contribute',
    );
  }
  return copies[0];
}

async function selectManagedEntry(entries, options, scopeRoot, request) {
  if (options.copy === undefined) {
    const selected = request.kind === 'skill' && entries.length === 1 ? entries[0] : uniqueChangedManagedEntry(entries);
    return {
      ...selected,
      entry: await safeCopyPath(selected.path, scopeRoot, request.kind, request.scope, request.id),
    };
  }
  const entry = await safeCopyPath(options.copy, scopeRoot, request.kind, request.scope, request.id);
  const path = relative(scopeRoot, entry).split(sep).join('/');
  const selected = entries.find((candidate) => candidate.path === path);
  if (!selected) throw new Error('Selected --copy is not a recorded managed installation');
  if (request.kind !== 'skill' && selected.record.status === 'current')
    throw new Error('No local changes to contribute');
  return { ...selected, entry };
}

function indexedContributionPath(index, resource) {
  const indexed = index.resources.find(({ kind, id }) => kind === resource.kind && id === resource.id);
  if (resource.kind === 'skill' && indexed?.source_path?.endsWith('/SKILL.md')) {
    return posix.dirname(indexed.source_path);
  }
  return indexed?.source_path;
}

function verifyManagedRecord(record, definition, index, resource) {
  const sourcePath = resource.kind === 'skill' ? sourceDirectory(resource) : catalogEntryPath(resource);
  if (
    indexedContributionPath(index, resource) !== sourcePath ||
    !matchesCatalogRepository(record.sourceRepository, definition.url) ||
    record.sourcePath !== sourcePath
  ) {
    throw new Error('Installation lock provenance does not match the configured catalog resource');
  }
}

// An update by an earlier version recorded the Git tree of a skill, and not the commit.
async function installedRevision(ctx, { record, path }, resource) {
  if (record.sourceRef) return record.sourceRef.toLowerCase();
  const tree = record.installedSkillTrees?.[path] ?? record.checkedCatalogTrees?.[path];
  const revision = tree && (await ctx.sourceFor(resource, ctx.env).skillRevision(resource, tree));
  if (revision) return revision;
  throw new Error(
    `The installed revision of ${resource.kind} ${resource.id} is not known. Back up your edits, reinstall it from the catalog, then reapply them.`,
  );
}

async function inspectManagedBaseline(ctx, resource, selected, scopeRoot) {
  const sourcePort = ctx.sourceFor(resource, ctx.env);
  if (!sourcePort?.inspect) throw new Error('Pinned source inspection is unavailable for this installation');
  const inspected = await sourcePort.inspect(resource, resource.sourceRef);
  if (inspected.audit?.complete !== true || inspected.ref !== resource.sourceRef)
    throw new Error('Pinned catalog source is incomplete; the installation baseline cannot be verified');
  if (resource.kind !== 'skill') return managedFileBaseline(resource, inspected, selected);
  const baseline = sourceFilesUnder(resource.path, inspected);
  if (!Object.keys(baseline).length) throw new Error(`Cannot verify pinned source files for skill ${resource.id}`);
  const localArtifactRoot = relative(scopeRoot, dirname(selected.entry)).split(sep).join('/');
  if (!localArtifactRoot || localArtifactRoot.startsWith('..'))
    throw invalidArgument('--copy must stay inside the selected root');
  return verifySkillBaseline(selected, inspected, resource, localArtifactRoot, baseline);
}

async function selectVerifiedCopy(entries, options, scopeRoot, request, { verify, env }) {
  if (request.kind !== 'skill' || options.copy !== undefined || entries.length <= 1) {
    return verify(await selectManagedEntry(entries, options, scopeRoot, request));
  }
  const changed = [];
  for (const { path } of entries) {
    const copy = await verify(await selectManagedEntry(entries, { copy: path }, scopeRoot, request));
    const native = copy.verified.nativeEntry;
    if (
      await managedSkillHasChanges(
        dirname(copy.selected.entry),
        copy.verified,
        native && ((bytes) => normalizeNativeSkillEntry(bytes, native)),
        env,
      )
    ) {
      changed.push(copy);
    }
  }
  return requireChangedCopy(changed, ({ selected }) => selected.path);
}

async function resolveInstalledSelection(request, options, ctx, scopeRoot, records, existing) {
  assertManagedResource(existing, records.definition, request);
  if (existing.sourceRef !== records.index.source_ref)
    throw new Error('Installed resource pin no longer matches the configured catalog');
  const inventory = await scanInstalledInventory(
    { scope: request.scope, root: scopeRoot },
    { installedInventory: createInstalledInventoryReader({ includeUnmanaged: false }) },
  );
  const matching = managedInventoryRecords(inventory.resources, request, records.definition.name);
  const entries = managedEntryPaths(matching, request.kind);
  const verify = async (selected) => {
    verifyManagedRecord(selected.record, records.definition, records.index, existing);
    const sourceRef = await installedRevision(ctx, selected, existing);
    const resource = { ...existing, path: sourceDirectory(existing), ref: sourceRef, sourceRef };
    return { selected, resource, verified: await inspectManagedBaseline(ctx, resource, selected, scopeRoot) };
  };
  const ports = { verify, env: ctx.env };
  const { selected, resource, verified } = await selectVerifiedCopy(entries, options, scopeRoot, request, ports);
  request.installation = { verified: true, changed: true };
  return {
    entry: selected.entry,
    copyRelative: selected.path,
    resource,
    ...verified,
    repositoryPath: sourceDirectory(existing),
    mappedPath: request.kind === 'skill' ? undefined : existing.entry,
  };
}

async function resolveUnmanagedSelection(request, options, scopeRoot, records) {
  const entry = await findStandaloneCopy(request.kind, request.id, request.scope, scopeRoot, options.copy);
  const entryName = mappedBasename(request.kind, request.id, entry);
  const repositoryPath = destinationFor(
    request.kind,
    request.id,
    options.destination,
    records.definition.setup ?? 'basic',
    records.definition.mappings ?? records.definition.entries,
  );
  return {
    entry,
    copyRelative: relative(scopeRoot, entry).split(sep).join('/'),
    baseline: {},
    repositoryPath,
    mappedPath: request.kind === 'skill' ? undefined : entryName,
  };
}

function existingCatalogPaths(resources, kind) {
  return resources.filter((resource) => resource.kind === kind).map(catalogEntryPath);
}

function reviewProvenance(request, records, selection) {
  return {
    catalog: records.definition.name,
    catalogId: records.definition.id,
    kind: request.kind,
    scope: request.scope,
    sourceRepository: selection.resource?.sourceRepository ?? records.index.source_repository,
    sourcePath: selection.resource?.path ?? selection.repositoryPath,
    sourceRef: selection.resource?.sourceRef ?? records.index.source_ref,
    setup: records.definition.setup ?? 'basic',
    mappings: records.definition.mappings ?? records.definition.entries ?? null,
    mode: request.mode,
    copy: selection.copyRelative,
  };
}

function selectionRemotePath(request, selection) {
  return request.kind === 'skill' ? selection.repositoryPath : `${selection.repositoryPath}/${selection.mappedPath}`;
}

async function managedUpstream({ resource }, base, ctx) {
  if (!resource || base === resource.sourceRef) return;
  const inspected = await ctx.sourceFor(resource, ctx.env).inspect(resource, base);
  if (inspected.ref !== base)
    throw new Error(`Cannot verify the current upstream ${resource.kind}; refresh the source catalog and review again`);
  if (resource.kind === 'skill') return sourceFilesUnder(resource.path, inspected);
  const file = mappedSourceFile(resource, inspected);
  return file ? { [resource.entry]: sourceFileInfo(file) } : {};
}

// Why a new artifact cannot go to its destination, for a review that keeps its problems instead of failing.
async function destinationProblem(request, selection, { repo, existing, options }, runGithub) {
  const { kind, id, mode } = request;
  if (mode === 'installed') return undefined;
  const path = selectionRemotePath(request, selection);
  if (!options.keepProblems) return assertRemotePathAbsent(runGithub, repo.repositoryName, path, repo.baseBranch);
  if (await remotePathExists(runGithub, repo.repositoryName, path, repo.baseBranch))
    return `The catalog already contains ${path}. Nothing can be overwritten.`;
  return existing ? `The catalog already contains ${kind}:${id}. Contributions can only add new artifacts.` : undefined;
}

function assertNewArtifact(existing, { mode }, { keepProblems }) {
  if (existing && mode === 'unmanaged' && !keepProblems)
    throw new Error('This artifact is already cataloged; use --installed to propose local changes');
}

async function resolveStandalone(request, options, ctx, runGithub) {
  const scopeRoot = absoluteRoot(request.scope, options, ctx);
  const requestedCatalog = options.catalog ?? (await inferCatalogForRequest(request, ctx));
  const records = await readCatalogDefinition(ctx, requestedCatalog);
  const catalogResources = records.snapshot.resources.filter(
    (resource) => resource.catalog === records.definition.name,
  );
  const existing = matchingCatalogResource(catalogResources, request);
  assertNewArtifact(existing, request, options);
  const selection =
    request.mode === 'installed'
      ? await resolveInstalledSelection(request, options, ctx, scopeRoot, records, existing)
      : await resolveUnmanagedSelection(request, options, scopeRoot, records);
  const repo = await contributionTarget(records.definition.url, ctx, runGithub);
  const problem = await destinationProblem(request, selection, { repo, existing, options }, runGithub);
  return {
    ...repo,
    directory: dirname(selection.entry),
    repositoryPath: selection.repositoryPath,
    baseline: selection.baseline,
    historical: selection.historical,
    nativeEntry: selection.nativeEntry,
    upstream: await managedUpstream(selection, repo.base, ctx),
    mappedPath: selection.mappedPath,
    localEntry: selection.mappedPath ? selection.entry : undefined,
    instruction: selection.instruction,
    existingPaths: existingCatalogPaths(catalogResources, request.kind),
    problem,
    provenance: reviewProvenance(request, records, selection),
  };
}

async function inferCatalogForRequest(request, ctx) {
  if (!ctx.catalogDefinitions || !ctx.catalogIndex) throw new Error('Catalog definitions are unavailable');
  const snapshot = await ctx.catalogIndex.read();
  const catalogs = [
    ...new Set(
      snapshot.resources
        .filter((resource) => resource.kind === request.kind && resource.id === request.id)
        .map((resource) => resource.catalog),
    ),
  ];
  if (catalogs.length === 1) return catalogs[0];
  if (catalogs.length > 1) throw new Error('Choose a catalog with --catalog');
  const definitions = await ctx.catalogDefinitions.list();
  if (definitions.length === 1) return definitions[0].name;
  throw new Error('Choose a configured catalog with --catalog');
}

function parseRemoteFile(response, path) {
  let file;
  try {
    file = JSON.parse(response.stdout);
  } catch {
    throw new Error(`GitHub returned an invalid marketplace manifest at ${path}`);
  }
  if (file.type !== 'file' || typeof file.content !== 'string')
    throw new Error(`Marketplace manifest is not a regular file: ${path}`);
  return file;
}

function validMarketplaceIdentity(value) {
  return (
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    typeof value.name === 'string' &&
    value.name &&
    typeof value.owner?.name === 'string' &&
    value.owner.name
  );
}

function parseMarketplaceManifest(file, path) {
  let value;
  let text;
  try {
    // The proposal edits this text, so bytes that are not text must not be replaced.
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.from(file.content, 'base64'));
    value = JSON.parse(text);
  } catch {
    throw new Error(`Marketplace manifest is invalid JSON: ${path}`);
  }
  if (!validMarketplaceIdentity(value) || !Array.isArray(value.plugins))
    throw new Error(`Marketplace manifest is invalid: ${path}`);
  return { path, value, text };
}

async function remoteJson(runGithub, repositoryName, path, branch) {
  const response = await runGithub([
    'api',
    `repos/${repositoryName}/contents/${path}?ref=${encodeURIComponent(branch)}`,
  ]);
  return parseMarketplaceManifest(parseRemoteFile(response, path), path);
}

function ignoreMissingManifest(error) {
  if (!isNotFound(error)) throw error;
}

async function marketplaceManifestAtPath(repository, branch, path, runGithub) {
  try {
    return await remoteJson(runGithub, repository, path, branch);
  } catch (error) {
    ignoreMissingManifest(error);
    return null;
  }
}

async function matchingMarketplaceManifest(marketplaceName, repository, branch, path, runGithub) {
  const descriptor = await marketplaceManifestAtPath(repository, branch, path, runGithub);
  return descriptor?.value.name === marketplaceName ? descriptor : null;
}

async function inspectMarketplace(clientName, marketplaceName, repository, branch, runGithub) {
  for (const path of MANIFESTS[clientName]) {
    const descriptor = await matchingMarketplaceManifest(marketplaceName, repository, branch, path, runGithub);
    if (descriptor) return descriptor;
  }
  throw new Error(`Cannot verify the ${clientName} marketplace manifest for ${marketplaceName}`);
}

const PLUGIN_PACKAGE_MANIFESTS = {
  claude: ['.claude-plugin/plugin.json'],
  copilot: ['plugin.json', '.plugin/plugin.json', '.github/plugin/plugin.json', '.claude-plugin/plugin.json'],
  omp: ['.claude-plugin/plugin.json', 'plugin.json', 'package.json'],
};

function parseLocalPluginName(text, path) {
  let manifest;
  try {
    manifest = JSON.parse(text);
  } catch {
    throw new Error(`Plugin manifest is invalid JSON: ${path}`);
  }
  if (
    !manifest ||
    typeof manifest !== 'object' ||
    Array.isArray(manifest) ||
    typeof manifest.name !== 'string' ||
    !manifest.name.trim()
  ) {
    throw new Error(`Plugin manifest has no valid name: ${path}`);
  }
  return manifest.name.trim();
}

async function localPluginNameAtPath(directory, path) {
  const absolute = join(directory, ...path.split('/'));
  const info = await pathInfo(absolute);
  if (!info) return null;
  if (!info.isFile() || info.isSymbolicLink()) throw new Error(`Plugin manifest must be a regular file: ${path}`);
  return parseLocalPluginName(await readFile(absolute, 'utf8'), path);
}

async function localPluginName(directory, client) {
  for (const path of PLUGIN_PACKAGE_MANIFESTS[client]) {
    const name = await localPluginNameAtPath(directory, path);
    if (name) return name;
  }
  throw new Error(`No supported ${client} plugin package manifest found`);
}

function ignoreMissingRemotePath(error) {
  if (!isNotFound(error)) throw error;
}

async function remotePathExists(runGithub, repositoryName, path, branch) {
  try {
    await runGithub(['api', `repos/${repositoryName}/contents/${path}?ref=${encodeURIComponent(branch)}`]);
  } catch (error) {
    ignoreMissingRemotePath(error);
    return false;
  }
  return true;
}

async function assertRemotePathAbsent(runGithub, repositoryName, path, branch) {
  if (await remotePathExists(runGithub, repositoryName, path, branch))
    throw new Error(`Contribution destination already exists: ${path}`);
}

function safeMarketplacePackage(entry) {
  const source = entry?.source;
  if (typeof source !== 'string' || !source.startsWith('./') || source.includes('#') || entry.ref !== undefined)
    return null;
  const path = source.slice(2);
  return SAFE_PATH(path) ? path : null;
}

function sourceBaseline(resource, inspection) {
  return sourceFilesUnder(resource.gitSubdir, inspection);
}

function validatePluginClient(options) {
  if (!CLIENTS.has(options.client)) throw invalidArgument('--client must be claude, copilot, or omp');
}

function validatePluginActionOptions(action, options) {
  if (action === 'add' && !options.destination) throw invalidArgument('plugin contribute add requires --destination');
  if (action === 'update' && options.destination)
    throw invalidArgument('--destination cannot override an existing plugin package path');
  if (action === 'update' && !options.plugin) throw invalidArgument('plugin contribute update requires --plugin');
}

function validatePluginOptions(action, directoryArg, options) {
  validatePluginClient(options);
  if (!options.marketplace || !directoryArg)
    throw invalidArgument('A package directory and --marketplace are required');
  if (options.exclude?.length) throw invalidArgument('--exclude is only supported for standalone skills');
  validatePluginActionOptions(action, options);
}

function selectMarketplaceClient(clients, clientName) {
  const client = clients[clientName];
  if (!client) throw new Error(`Native marketplace client is unavailable: ${clientName}`);
  return client;
}

function selectMarketplaceRegistration(registrations, name) {
  const matches = registrations.filter((item) => item.name === name);
  if (matches.length !== 1)
    throw new Error(
      matches.length ? 'Marketplace registration is ambiguous' : `Marketplace is not registered: ${name}`,
    );
  const market = matches[0];
  if (market.source.includes('#')) throw new Error('Pinned marketplace registrations cannot be changed');
  return market;
}

function contributionRepository({ source, unsupportedContributionSource }) {
  const repository = unsupportedContributionSource ? undefined : githubMarketplaceRepository(source);
  if (!repository)
    throw invalidArgument(
      'Select one configured GitHub repository marketplace on its default branch. Local sources, catalog URLs, and pinned or ambiguous registrations are unsupported.',
    );
  return `https://github.com/${repository}`;
}

async function nativeMarketplaceSnapshot(options, clients, ctx, runGithub) {
  const client = selectMarketplaceClient(clients, options.client);
  const market = selectMarketplaceRegistration(await client.listMarketplaces(), options.marketplace);
  const repo = await contributionTarget(contributionRepository(market), ctx, runGithub);
  const offers = await client.browseOffers(options.marketplace);
  const descriptor = await inspectMarketplace(
    options.client,
    options.marketplace,
    repo.repositoryName,
    repo.baseBranch,
    runGithub,
  );
  return { client, market, repo, offers, descriptor };
}

// Where the clients keep what they installed: an edit there is lost with the next update.
function nativeCaches(env) {
  const home = homedir();
  const { CLAUDE_CONFIG_DIR, COPILOT_HOME, COPILOT_CACHE_HOME, XDG_CACHE_HOME, XDG_DATA_HOME, PI_CODING_AGENT_DIR } =
    env;
  return [
    join(home, '.claude/plugins'),
    CLAUDE_CONFIG_DIR && resolve(CLAUDE_CONFIG_DIR, 'plugins'),
    join(home, '.copilot/installed-plugins'),
    COPILOT_HOME && resolve(COPILOT_HOME, 'installed-plugins'),
    join(home, '.cache/copilot/marketplaces'),
    join(home, 'Library/Caches/copilot/marketplaces'),
    COPILOT_CACHE_HOME && resolve(COPILOT_CACHE_HOME, 'marketplaces'),
    XDG_CACHE_HOME && resolve(XDG_CACHE_HOME, 'copilot/marketplaces'),
    XDG_DATA_HOME && resolve(XDG_DATA_HOME, 'omp'),
    XDG_CACHE_HOME && resolve(XDG_CACHE_HOME, 'omp'),
    PI_CODING_AGENT_DIR && resolve(PI_CODING_AGENT_DIR, 'plugins'),
  ].filter(Boolean);
}

const ompCache = /(?:^|[\\/])\.omp[\\/](?:profiles[\\/][^\\/]+[\\/])?(?:agent[\\/])?plugins(?:[\\/]|$)/i;

async function isNativeCache(directory, env) {
  if (ompCache.test(directory)) return true;
  const roots = await Promise.all(nativeCaches(env).map((cache) => realpath(cache).catch(() => cache)));
  const wanted = directory.toLowerCase();
  return roots.some((root) => wanted === root.toLowerCase() || within(root.toLowerCase(), wanted));
}

async function inspectLocalPackage(directoryArg, clientName, ctx) {
  const packageDirectory = resolve(ctx.cwd, directoryArg);
  const packageInfo = await pathInfo(packageDirectory);
  if (packageInfo?.isSymbolicLink()) throw invalidArgument('Select the real plugin directory, not a symbolic link.');
  if (!packageInfo?.isDirectory()) throw invalidArgument('Select an existing editable plugin directory.');
  await assertNoSymlinkPath(ctx.cwd, packageDirectory);
  if (await isNativeCache(await realpath(packageDirectory), ctx.env ?? process.env))
    throw invalidArgument('Select an editable source checkout, not a native plugin installation or marketplace cache.');
  return { packageDirectory, localName: await localPluginName(packageDirectory, clientName) };
}

function selectLocalPluginName(action, options, localName) {
  const name = action === 'update' ? options.plugin : (options.plugin ?? localName);
  if (typeof name !== 'string' || !/^[a-z\d][a-z\d._-]{0,63}$/i.test(name))
    throw invalidArgument('A plugin name must be a native marketplace identity');
  if (localName.toLowerCase() !== name.toLowerCase())
    throw new Error(`Local package identity does not match marketplace plugin ${name}`);
  return name;
}

function marketplaceEntry(descriptor, action, name) {
  const entries = descriptor.value.plugins.filter((item) => item?.name?.toLowerCase() === name.toLowerCase());
  if (entries.length > 1) throw new Error(`Marketplace contains ambiguous plugin entries: ${name}`);
  if (action === 'update' && entries.length !== 1) throw new Error(`Marketplace plugin was not found: ${name}`);
  if (action === 'add' && entries.length) throw new Error(`Marketplace already contains plugin: ${name}`);
  return entries[0];
}

function assertNativeOffer(action, offers, name) {
  const matches = offers.filter(({ plugin }) => plugin?.id?.split('@')[0]?.toLowerCase() === name.toLowerCase());
  if (action === 'update' && matches.length !== 1)
    throw new Error(`Native marketplace inventory cannot verify plugin: ${name}`);
  if (action === 'add' && matches.length) throw new Error(`Native marketplace already offers plugin: ${name}`);
}

function contributionPackagePath(action, entry, options) {
  const path = action === 'update' ? safeMarketplacePackage(entry) : options.destination;
  if (!SAFE_PATH(path)) throw new Error('Marketplace package path must be a safe repository-relative path');
  return path;
}

async function inspectOverGit({ kind, url, packagePath, ref }, ctx) {
  const repositoryRoot = await mkdtemp(join(tmpdir(), 'kitia-package-'));
  const args = ['clone', '--quiet', '--no-checkout', url, repositoryRoot];
  const options = { cwd: ctx.cwd, env: gitEnvironment(ctx.env) };
  try {
    if (ctx.runGitCommand) await ctx.runGitCommand(args, options);
    else await exec('git', args, { ...options, timeout: 45_000 });
    return await createSourceInspection({ repositoryRoot, env: ctx.env }).inspect({ kind, packagePath }, ref);
  } catch (error) {
    throw new Error('Current marketplace package source could not be read', { cause: error });
  } finally {
    await rm(repositoryRoot, { recursive: true, force: true });
  }
}

async function pluginBaseline(action, resource, ctx) {
  const sourcePort = ctx.sourceFor(resource, ctx.env);
  if (!sourcePort?.inspect) throw new Error('Native package source inspection is unavailable');
  if (action !== 'update') return {};
  const read = await sourcePort.inspect(resource, resource.ref);
  // The public API of GitHub does not serve a private repository, which Git can reach.
  const inspected = read.audit?.complete === true ? read : await inspectOverGit(resource, ctx);
  if (inspected.audit?.complete !== true) throw new Error('Current marketplace package source is incomplete');
  const baseline = sourceBaseline(resource, inspected);
  if (!Object.keys(baseline).length) throw new Error('Current marketplace package has no verifiable files');
  return baseline;
}

function pluginRequest(action, options, packagePath, name, sourceDirectory) {
  return {
    kind: 'plugin',
    mode: action,
    client: options.client,
    marketplace: options.marketplace,
    packagePath,
    pluginName: name,
    sourceDirectory,
    ...(action === 'update' ? { plugin: { verified: true, packagePath, name } } : {}),
  };
}

async function resolvePlugin(action, directoryArg, options, ctx, runGithub, marketplaceClients) {
  validatePluginOptions(action, directoryArg, options);
  const current = await nativeMarketplaceSnapshot(options, marketplaceClients, ctx, runGithub);
  const { packageDirectory, localName } = await inspectLocalPackage(directoryArg, options.client, ctx);
  const name = selectLocalPluginName(action, options, localName);
  const entry = marketplaceEntry(current.descriptor, action, name);
  assertNativeOffer(action, current.offers, name);
  const packagePath = contributionPackagePath(action, entry, options);
  if (action === 'add')
    await assertRemotePathAbsent(runGithub, current.repo.repositoryName, packagePath, current.repo.baseBranch);
  const resource = {
    kind: 'plugin',
    url: current.repo.repository,
    gitSubdir: packagePath,
    packagePath,
    ref: current.repo.base,
  };
  const baseline = await pluginBaseline(action, resource, ctx);
  return {
    request: pluginRequest(action, options, packagePath, name, directoryArg),
    context: {
      ...current.repo,
      directory: packageDirectory,
      repositoryPath: packagePath,
      baseline,
      marketplaceManifest: current.descriptor,
      client: options.client,
      pluginName: name,
      provenance: {
        client: options.client,
        marketplace: options.marketplace,
        packagePath,
        registrationSource: current.market.source,
      },
    },
  };
}

// What a new artifact can be published from: its copies that Kitia did not install, and every catalog.
async function unmanagedOptions({ kind, id, scope }, root, ctx) {
  const definitions = await ctx.catalogDefinitions.list();
  const inventory = await scanInstalledInventory(
    { scope, root },
    { installedInventory: createInstalledInventoryReader() },
  );
  const found = inventory.resources.filter((item) => !item.managed && item.kind === kind && item.id === id);
  const paths = managedEntryPaths(found, kind).map(({ path }) => path);
  return { catalogs: definitions.map(({ name, url }) => ({ name, repository: url })), copies: [...new Set(paths)] };
}

async function hasLocalChanges({ kind }, { entry, nativeEntry, baseline, historical }, env) {
  if (kind !== 'skill') return true;
  const restore = nativeEntry && ((bytes) => normalizeNativeSkillEntry(bytes, nativeEntry));
  return managedSkillHasChanges(dirname(entry), { baseline, historical }, restore, env);
}

// The copies of an installed artifact with changes to propose. One that cannot be verified does not hide the others.
async function installedOptions(request, root, ctx) {
  const records = await readCatalogDefinition(ctx, request.catalog ?? (await inferCatalogForRequest(request, ctx)));
  const { name, url } = records.definition;
  const resources = records.snapshot.resources.filter((resource) => resource.catalog === name);
  const existing = matchingCatalogResource(resources, request);
  assertManagedResource(existing, records.definition, request);
  const inventory = await scanInstalledInventory(
    { scope: request.scope, root },
    { installedInventory: createInstalledInventoryReader({ includeUnmanaged: false }) },
  );
  const entries = managedEntryPaths(managedInventoryRecords(inventory.resources, request, name), request.kind);
  const copies = [];
  const problems = [];
  const inspect = async ({ path }) => {
    const copy = await resolveInstalledSelection({ ...request }, { copy: path }, ctx, root, records, existing);
    if (await hasLocalChanges(request, copy, ctx.env)) copies.push(path);
  };
  for (const entry of entries.filter(({ record }) => request.kind === 'skill' || record.status !== 'current')) {
    await inspect(entry).catch(({ message }) => problems.push(`${entry.path}: ${message}`));
  }
  const advice = copies.length ? 'Select a verified changed copy explicitly.' : 'No verified change is available.';
  return {
    catalogs: [{ name, repository: url }],
    copies,
    sourcePath: entries[0]?.record.sourcePath,
    copyWarning: problems.length ? `Could not verify every installed copy. ${advice} ${problems.join(' ')}` : undefined,
  };
}

// The type of every path of the default branch of a repository.
async function repositoryTree(url, ctx) {
  const directory = await mkdtemp(join(tmpdir(), 'kitia-catalog-'));
  const options = { cwd: ctx.cwd, env: gitEnvironment(ctx.env), maxBuffer: 32 * 1024 * 1024, timeout: 45_000 };
  const git = (args) => (ctx.runGitCommand ? ctx.runGitCommand(args, options) : exec('git', args, options));
  try {
    await git(['clone', '--quiet', '--no-checkout', '--depth=1', url, directory]);
    const { stdout } = await git(['-C', directory, 'ls-tree', '-r', '-t', '-z', 'HEAD']);
    const entries = stdout.split('\0').filter(Boolean);
    return new Map(entries.map((entry) => [entry.slice(entry.indexOf('\t') + 1), entry.split(' ')[1]]));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

// A directory inside a skill is part of that skill.
function belongsToSkill(tree, directory, root) {
  for (let path = directory; ; path = posix.dirname(path)) {
    if (tree.has(`${path}/SKILL.md`)) return true;
    if (path === root || path === '.') return false;
  }
}

async function catalogDirectories(catalog, kind, ctx, runGithub) {
  requireCatalogPorts(ctx);
  const {
    url,
    setup = 'basic',
    mappings,
    entries,
  } = selectCatalogDefinition(await ctx.catalogDefinitions.list(), catalog);
  const { repo } = await repositoryContext(url, ctx, runGithub);
  const tree = await repositoryTree(repo.repository, ctx);
  const [main] = ROOTS[kind];
  const mapped = customMappings(mappings ?? entries).filter((entry) => entry.kind === kind);
  const candidates = setup === 'basic' ? ROOTS[kind] : mapped.map(({ path }) => path);
  const discovers = (path) => {
    if (tree.get(path) !== 'tree') return false;
    return kind !== 'skill' || !belongsToSkill(tree, path, setup === 'basic' ? main : path);
  };
  const available = candidates.filter(discovers);
  // The usual directory of a Basic catalog can be created.
  if (setup === 'basic' && !available.length && !tree.has(main)) return [main];
  return [...new Set(available)].sort();
}

export function createContributionResolver(context = {}) {
  const ctx = {
    cwd: process.cwd(),
    home: process.env.HOME,
    ...context,
  };
  const runGithub = readableGithub(createGithubRunner(ctx));
  let marketplaceClients = ctx.marketplaceClients;
  const getMarketplaceClients = () =>
    (marketplaceClients ??= createNativeMarketplaceClients({ cwd: ctx.cwd, env: ctx.env }));

  async function selectStandaloneRequest(request) {
    const context = await resolveStandalone(
      request,
      {
        target: request.target,
        catalog: request.catalog,
        copy: request.copy,
        destination: request.destination,
        keepProblems: request.keepProblems,
      },
      ctx,
      runGithub,
    );
    return { request, context };
  }

  async function selectPluginRequest(request) {
    const sourceDirectory = request.sourceDirectory ?? request.source;
    if (typeof sourceDirectory !== 'string' || !sourceDirectory) {
      throw new Error('Native plugin contribution requires a selected local package directory');
    }
    const options = {
      client: request.client,
      marketplace: request.marketplace,
      ...(request.mode === 'add'
        ? { destination: request.destination ?? request.packagePath }
        : { plugin: request.pluginName ?? request.plugin?.name }),
    };
    const resolved = await resolvePlugin(
      request.mode,
      sourceDirectory,
      options,
      ctx,
      runGithub,
      getMarketplaceClients(),
    );
    assertSamePluginSelection(request, resolved.request);
    return resolved;
  }

  function assertSamePluginSelection(request, resolved) {
    const changed = ['packagePath', 'pluginName', 'client', 'marketplace'].some(
      (field) => request[field] && resolved[field] !== request[field],
    );
    if (changed) throw new Error('Contribution identity changed; review it again');
  }

  function select(request) {
    return request.kind === 'plugin' ? selectPluginRequest(request) : selectStandaloneRequest(request);
  }

  return {
    // What the user can choose for a request: `{ catalogs, copies, sourcePath, copyWarning }`.
    async options(request) {
      requireCatalogPorts(ctx);
      const read = request.mode === 'installed' ? installedOptions : unmanagedOptions;
      return read(request, absoluteRoot(request.scope, request, ctx), ctx);
    },
    // The directories of a catalog where it finds new artifacts of this kind.
    directories(catalog, kind) {
      return catalogDirectories(catalog, kind, ctx, runGithub);
    },
    resolveStandalone(request, options = {}) {
      return resolveStandalone(request, options, ctx, runGithub);
    },
    resolvePlugin(action, directory, options = {}) {
      return resolvePlugin(action, directory, options, ctx, runGithub, getMarketplaceClients());
    },
    select,
    async resolveRequest(request) {
      return (await select(request)).context;
    },
  };
}
