import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, lstat, readFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';

import { prepareContributionProposal, submitContributionProposal } from '@grasdouble/kitia-application/contributions';
import { scanInstalledInventory } from '@grasdouble/kitia-application/inventory';
import { createContributionAdapter } from '@grasdouble/kitia-node-adapters/contributions';
import { createInventoryDirectory } from '@grasdouble/kitia-node-adapters/inventory';
import { createNativeMarketplaceClients } from '@grasdouble/kitia-node-adapters/plugins';

import { invalidArgument, parseOptions } from '../command-line/options.js';
import { terminalLine } from '../source-inspection/installed.js';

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

function githubRunner(ctx) {
  if (typeof ctx.runGithubCommand === 'function') return (args) => ctx.runGithubCommand(args);
  return async (args) => {
    const { stdout = '', stderr = '' } = await exec('gh', args, {
      cwd: ctx.cwd,
      env: ctx.env ?? process.env,
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
    });
    return { stdout: stdout.trim(), stderr: stderr.trim() };
  };
}

function parseRepositoryMetadata(result, repositoryName) {
  let metadata;
  try {
    metadata = JSON.parse(result.stdout);
  } catch {
    throw new Error(`GitHub did not return repository metadata for ${repositoryName}`);
  }
  const baseBranch = metadata.defaultBranchRef?.name;
  if (metadata.nameWithOwner?.toLowerCase() !== repositoryName.toLowerCase() || !baseBranch) {
    throw new Error(`GitHub repository metadata is incomplete for ${repositoryName}`);
  }
  return { metadata, baseBranch };
}

async function defaultBranchHead(repository, repositoryName, branch, ctx) {
  const args = ['ls-remote', '--heads', repository, `refs/heads/${branch}`];
  const options = { cwd: ctx.cwd, env: ctx.env ?? process.env };
  const result = ctx.runGitCommand
    ? await ctx.runGitCommand(args, options)
    : await exec('git', args, { ...options, encoding: 'utf8', maxBuffer: 1024 * 1024 });
  const base = result.stdout.trim().split(/\s+/)[0];
  if (!/^[\da-f]{40,64}$/i.test(base ?? '')) throw new Error(`Cannot resolve the default branch for ${repositoryName}`);
  return base;
}

async function repositoryContext(source, ctx, runGithub) {
  const { repository, repositoryName } = repoCoordinates(source);
  const result = await runGithub([
    'repo',
    'view',
    repositoryName,
    '--json',
    'nameWithOwner,defaultBranchRef,isPrivate',
  ]);
  const { metadata, baseBranch } = parseRepositoryMetadata(result, repositoryName);
  const base = await defaultBranchHead(repository, repositoryName, baseBranch, ctx);
  return {
    repository,
    repositoryName,
    baseBranch,
    base,
    visibility: metadata.isPrivate === true ? 'private' : 'public',
  };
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
    index.source_repository === definition.repository &&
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
  const suffix = kind === 'agent' ? '.agent.md' : kind === 'instruction' ? '.instructions.md' : '.md';
  return basename === `${leaf}${suffix}` || (kind === 'agent' && basename === `${leaf}.md`);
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

async function findStandaloneCopy(kind, id, scope, scopeRoot, copy) {
  if (copy !== undefined) return safeCopyPath(copy, scopeRoot, kind, scope, id);
  const found = await existingCandidates(copyCandidates(kind, id, scope), scopeRoot);
  const selected = uniqueDetectedCopy(found);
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

function sourceFileInfo(file) {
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
  return { digest: createHash('sha256').update(bytes).digest('hex'), size: bytes.length };
}

function sourceDirectory(resource) {
  if (resource.kind !== 'skill') return resource.path;
  return resource.path.endsWith('/SKILL.md') ? dirname(resource.path).split(sep).join('/') : resource.path;
}

function catalogEntryPath(resource) {
  const directory = sourceDirectory(resource);
  return `${directory}/${resource.entry ?? 'SKILL.md'}`;
}

function sourceFilesUnder(directory, inspection) {
  const prefix = `${directory}/`;
  const files = {};
  for (const file of inspection.files ?? []) {
    if (!file.path.startsWith(prefix)) continue;
    const path = file.path.slice(prefix.length);
    if (path) files[path] = sourceFileInfo(file);
  }
  return files;
}

function relativeSourceFiles(resource, inspection) {
  const baseline =
    resource.kind === 'skill'
      ? sourceFilesUnder(resource.path, inspection)
      : inspection.files?.some((file) => file.path === `${resource.path}/${resource.entry}`)
        ? {
            [resource.entry]: sourceFileInfo(
              inspection.files.find((file) => file.path === `${resource.path}/${resource.entry}`),
            ),
          }
        : {};
  if (!Object.keys(baseline).length)
    throw new Error(`Cannot verify pinned source files for ${resource.kind} ${resource.id}`);
  return baseline;
}

function assertExpectedLockFiles(files, baseline, prefix) {
  for (const [path, file] of Object.entries(baseline)) {
    const installedPath = `${prefix}${path}`;
    const locked = files[installedPath];
    if (!locked || !/^[\da-f]{64}$/i.test(locked.sha256 ?? '') || locked.sha256 !== file.digest) {
      throw new Error(`Installed baseline does not match the pinned catalog source at ${installedPath}`);
    }
  }
}

function assertNoExtraLockedFiles(files, baseline, prefix) {
  for (const [installedPath, locked] of Object.entries(files)) {
    if (!installedPath.startsWith(prefix)) continue;
    const sourcePath = installedPath.slice(prefix.length);
    if (!locked || !Object.hasOwn(baseline, sourcePath) || locked.sha256 !== baseline[sourcePath].digest) {
      throw new Error(`Installation lock contains unverified upstream content at ${installedPath}`);
    }
  }
}

function assertLockMatchesSource(record, baseline, localArtifactRoot) {
  if (!record.files || typeof record.files !== 'object' || Array.isArray(record.files) || record.issues?.length) {
    throw new Error(
      'Managed installation lock cannot be verified; back up edits and reinstall from the original catalog',
    );
  }
  const prefix = `${localArtifactRoot}/`;
  assertExpectedLockFiles(record.files, baseline, prefix);
  assertNoExtraLockedFiles(record.files, baseline, prefix);
}

function matchingCatalogResource(resources, request) {
  return resources.find((resource) => resource.kind === request.kind && resource.id === request.id);
}

function assertManagedResource(existing, definition, request) {
  if (!existing) throw new Error(`No installed catalog resource matches ${request.kind} ${request.id}`);
  if (existing.sourceRepository !== definition.repository)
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
  const unique = [...new Map(changed.map(({ record, path }) => [path, { record, path }])).values()];
  if (unique.length !== 1) {
    const choices = unique.map(({ path }) => path).join(', ');
    throw new Error(
      unique.length
        ? `Multiple changed managed copies match; select a verified copy with --copy: ${choices}`
        : 'No local changes to contribute',
    );
  }
  return unique[0];
}

async function selectManagedEntry(entries, options, scopeRoot, request) {
  if (options.copy === undefined) {
    const selected = uniqueChangedManagedEntry(entries);
    return {
      ...selected,
      entry: await safeCopyPath(selected.path, scopeRoot, request.kind, request.scope, request.id),
    };
  }
  const entry = await safeCopyPath(options.copy, scopeRoot, request.kind, request.scope, request.id);
  const path = relative(scopeRoot, entry).split(sep).join('/');
  const selected = entries.find((candidate) => candidate.path === path);
  if (!selected) throw new Error('Selected --copy is not a recorded managed installation');
  if (selected.record.status === 'current') throw new Error('No local changes to contribute');
  return { ...selected, entry };
}

function verifyManagedRecord(record, definition, index, request) {
  const resource = index.resources.find((item) => item.kind === request.kind && item.id === request.id);
  if (
    !resource ||
    record.sourceRepository !== definition.repository ||
    record.sourcePath !== resource.source_path ||
    record.sourceRef !== index.source_ref
  ) {
    throw new Error('Installation lock provenance does not match the configured catalog resource');
  }
}

async function inspectManagedBaseline(ctx, resource, record, directory, scopeRoot) {
  const sourcePort = ctx.sourceFor(resource);
  if (!sourcePort?.inspect) throw new Error('Pinned source inspection is unavailable for this installation');
  const inspected = await sourcePort.inspect(resource, resource.sourceRef);
  if (inspected.audit?.complete !== true)
    throw new Error('Pinned catalog source is incomplete; the installation baseline cannot be verified');
  const baseline = relativeSourceFiles(resource, inspected);
  const localArtifactRoot = relative(scopeRoot, directory).split(sep).join('/');
  if (!localArtifactRoot || localArtifactRoot.startsWith('..'))
    throw invalidArgument('--copy must stay inside the selected root');
  assertLockMatchesSource(record, baseline, localArtifactRoot);
  return baseline;
}

async function resolveInstalledSelection(request, options, ctx, scopeRoot, records, existing) {
  assertManagedResource(existing, records.definition, request);
  if (existing.sourceRef !== records.index.source_ref)
    throw new Error('Installed resource pin no longer matches the configured catalog');
  const inventory = await scanInstalledInventory(
    { scope: request.scope, root: scopeRoot },
    { inventoryDirectory: createInventoryDirectory() },
  );
  const matching = managedInventoryRecords(inventory.items, request, records.definition.name);
  const entries = managedEntryPaths(matching, request.kind);
  const selected = await selectManagedEntry(entries, options, scopeRoot, request);
  verifyManagedRecord(selected.record, records.definition, records.index, request);
  const resource = { ...existing, path: sourceDirectory(existing), ref: existing.sourceRef };
  const baseline = await inspectManagedBaseline(ctx, resource, selected.record, dirname(selected.entry), scopeRoot);
  request.installation = { verified: true, changed: true };
  return {
    entry: selected.entry,
    copyRelative: selected.path,
    resource,
    baseline,
    repositoryPath: sourceDirectory(existing),
    mappedPath: request.kind === 'skill' ? undefined : existing.entry,
  };
}

async function resolveUnmanagedSelection(request, options, scopeRoot, existing, records) {
  if (existing) throw new Error('This artifact is already cataloged; use --installed to propose local changes');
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

async function resolveStandalone(request, options, ctx, runGithub) {
  const scopeRoot = absoluteRoot(request.scope, options, ctx);
  const requestedCatalog = options.catalog ?? (await inferCatalogForRequest(request, ctx));
  const records = await readCatalogDefinition(ctx, requestedCatalog);
  const catalogResources = records.snapshot.resources.filter(
    (resource) => resource.catalog === records.definition.name,
  );
  const existing = matchingCatalogResource(catalogResources, request);
  const selection =
    request.mode === 'installed'
      ? await resolveInstalledSelection(request, options, ctx, scopeRoot, records, existing)
      : await resolveUnmanagedSelection(request, options, scopeRoot, existing, records);
  const repo = await repositoryContext(records.definition.repository, ctx, runGithub);
  if (request.mode === 'unmanaged') {
    await assertRemotePathAbsent(
      runGithub,
      repo.repositoryName,
      selectionRemotePath(request, selection),
      repo.baseBranch,
    );
  }
  return {
    ...repo,
    directory: dirname(selection.entry),
    repositoryPath: selection.repositoryPath,
    baseline: selection.baseline,
    mappedPath: selection.mappedPath,
    existingPaths: existingCatalogPaths(catalogResources, request.kind),
    exclude: request.exclude ?? [],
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
  try {
    value = JSON.parse(Buffer.from(file.content, 'base64').toString('utf8'));
  } catch {
    throw new Error(`Marketplace manifest is invalid JSON: ${path}`);
  }
  if (!validMarketplaceIdentity(value) || !Array.isArray(value.plugins))
    throw new Error(`Marketplace manifest is invalid: ${path}`);
  return value;
}

async function remoteJson(runGithub, repositoryName, path, branch) {
  const response = await runGithub([
    'api',
    `repos/${repositoryName}/contents/${path}?ref=${encodeURIComponent(branch)}`,
  ]);
  const file = parseRemoteFile(response, path);
  return { path, value: parseMarketplaceManifest(file, path) };
}

function isMissingRemoteFile(error) {
  return /not found|404/i.test(`${error.message} ${error.stderr ?? ''}`);
}

function ignoreMissingManifest(error) {
  if (!isMissingRemoteFile(error)) throw error;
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
  if (!isMissingRemoteFile(error)) throw error;
}

async function assertRemotePathAbsent(runGithub, repositoryName, path, branch) {
  try {
    await runGithub(['api', `repos/${repositoryName}/contents/${path}?ref=${encodeURIComponent(branch)}`]);
  } catch (error) {
    ignoreMissingRemotePath(error);
    return;
  }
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
  if (market.builtIn) throw new Error('Built-in marketplaces cannot be changed');
  if (market.source.includes('#')) throw new Error('Pinned marketplace registrations cannot be changed');
  return market;
}

async function nativeMarketplaceSnapshot(options, clients, ctx, runGithub) {
  const client = selectMarketplaceClient(clients, options.client);
  const market = selectMarketplaceRegistration(await client.listMarketplaces(), options.marketplace);
  const repo = await repositoryContext(market.source, ctx, runGithub);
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

async function inspectLocalPackage(directoryArg, clientName, ctx) {
  const packageDirectory = resolve(ctx.cwd, directoryArg);
  const packageInfo = await lstat(packageDirectory);
  if (packageInfo.isSymbolicLink() || !packageInfo.isDirectory())
    throw new Error('Plugin package must be a regular directory');
  await assertNoSymlinkPath(ctx.cwd, packageDirectory);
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

async function pluginBaseline(action, resource, ctx) {
  const sourcePort = ctx.sourceFor(resource);
  if (!sourcePort?.inspect) throw new Error('Native package source inspection is unavailable');
  if (action !== 'update') return {};
  const inspected = await sourcePort.inspect(resource, resource.ref);
  if (inspected.audit?.complete !== true) throw new Error('Current marketplace package source is incomplete');
  const baseline = sourceBaseline(resource, inspected);
  if (!Object.keys(baseline).length) throw new Error('Current marketplace package has no verifiable files');
  return baseline;
}

function pluginRequest(action, options, packagePath, name) {
  return {
    kind: 'plugin',
    mode: action,
    client: options.client,
    marketplace: options.marketplace,
    packagePath,
    pluginName: name,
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
    request: pluginRequest(action, options, packagePath, name),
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

function terminalText(value) {
  return String(value)
    .split(/\r\n|\n|\r/)
    .map((line) => terminalLine(line))
    .join('\n');
}

function reviewHeaderLines(proposal, review) {
  return [
    `Proposal: ${terminalText(proposal.title)}`,
    `Repository: ${terminalText(review.repositoryName ?? review.repository)}`,
    `Base: ${terminalText(review.baseBranch)} @ ${terminalText(review.base)}`,
    ...(review.pushRepositoryName ? [`Push repository: ${terminalText(review.pushRepositoryName)}`] : []),
    ...(review.plannedFork ? ['A personal fork is planned for publication.'] : []),
    'Files:',
  ];
}

function reviewFileLines(file) {
  const header = `  ${terminalText(file.change)} ${terminalText(file.path)}`;
  if (file.text !== undefined && file.text !== null)
    return [
      header,
      ...terminalText(file.text)
        .split('\n')
        .map((line) => `    ${line}`),
    ];
  if (file.digest) return [header, `    ${file.size ?? 0} bytes; SHA-256 ${terminalText(file.digest)}`];
  return [header];
}

function renderReview(proposal) {
  const lines = reviewHeaderLines(proposal, proposal.review);
  for (const file of proposal.review.files) lines.push(...reviewFileLines(file));
  if (proposal.body) lines.push('', terminalText(proposal.body));
  return `${lines.join('\n')}\n`;
}

function reportError(stderr, error) {
  stderr.write(`kitia: ${terminalText(error.message)}\n`);
  return 1;
}

function contributionPorts(resolveRequest, runGithub, initialContext) {
  let firstContext = initialContext;
  return createContributionAdapter({
    resolveRequest: async (currentRequest) => {
      if (!firstContext) return resolveRequest(currentRequest);
      const current = firstContext;
      firstContext = null;
      return current;
    },
    runGithubCommand: runGithub,
  });
}

async function confirmContribution(ctx) {
  if (typeof ctx.confirm !== 'function') throw new Error('Submission requires an interactive confirmation');
  return (await ctx.confirm('Submit this reviewed contribution as a pull request?')) === true;
}

function reportSubmission(result, ctx) {
  if (result.submitted) {
    ctx.stdout.write(`Pull request: ${terminalText(result.pullRequest.url)}\n`);
    return;
  }
  if (result.reason === 'stale-review') throw new Error('The review is stale; review the contribution again');
  if (result.reason !== 'preview-only') throw new Error(`Contribution was not submitted: ${result.reason}`);
}

async function runProposal(request, resolveRequest, options, ctx, runGithub, initialContext) {
  const ports = contributionPorts(resolveRequest, runGithub, initialContext);
  const proposal = await prepareContributionProposal(request, ports, {
    title: options.title,
    body: options.body,
    previewOnly: options['preview-only'] === true,
  });
  ctx.stdout.write(renderReview(proposal));
  if (proposal.previewOnly || !(await confirmContribution(ctx))) return 0;
  const result = await submitContributionProposal(proposal, ports, { confirmed: true });
  reportSubmission(result, ctx);
  return 0;
}

const STANDALONE_OPTIONS = {
  scope: 'value',
  target: 'value',
  catalog: 'value',
  copy: 'value',
  destination: 'value',
  exclude: 'repeat',
  installed: 'flag',
  'preview-only': 'flag',
  title: 'value',
  body: 'value',
};
const PLUGIN_OPTIONS = {
  client: 'value',
  marketplace: 'value',
  destination: 'value',
  plugin: 'value',
  title: 'value',
  body: 'value',
  'preview-only': 'flag',
};

function assertStandalonePositionals(kind, id, extra) {
  if (!STANDALONE_KINDS.has(kind) || !SAFE_PATH(id) || extra.length) {
    throw invalidArgument('Usage: kitia contribute <skill|agent|instruction> <id> [options]');
  }
}

function assertStandaloneScope(kind, options) {
  if (options.scope !== undefined && !['project', 'user'].includes(options.scope))
    throw invalidArgument('--scope must be project or user');
  if (kind === 'instruction' && options.scope === 'user') throw invalidArgument('Instructions are Project-only');
}

function assertStandaloneSelectors(options) {
  if (options.target && options.scope === 'user')
    throw invalidArgument('--target cannot be combined with --scope user');
  if (options.installed && options.destination)
    throw invalidArgument('--destination cannot override an installed resource path');
}

function assertStandaloneExclusions(kind, options) {
  if (options.installed && options.exclude?.length) throw invalidArgument('--exclude cannot be used with --installed');
  if (options.installed) return;
  if (options.exclude?.some((path) => !SAFE_PATH(path)))
    throw invalidArgument('--exclude paths must be safe paths relative to the selected skill');
  if (options.exclude?.length && kind !== 'skill') throw invalidArgument('--exclude is only supported for skills');
}

function parseStandaloneArguments(args) {
  const { positionals, options } = parseOptions(args, STANDALONE_OPTIONS);
  const [kind, id, ...extra] = positionals;
  assertStandalonePositionals(kind, id, extra);
  assertStandaloneScope(kind, options);
  assertStandaloneSelectors(options);
  assertStandaloneExclusions(kind, options);
  const request = {
    kind,
    id,
    scope: options.scope ?? 'project',
    mode: options.installed ? 'installed' : 'unmanaged',
    ...(options.exclude ? { exclude: options.exclude } : {}),
  };
  return { request, options };
}

function commandContext(context) {
  return { cwd: process.cwd(), home: process.env.HOME, stdout: process.stdout, stderr: process.stderr, ...context };
}

async function runStandaloneContribution(args, ctx) {
  const { request, options } = parseStandaloneArguments(args);
  const runGithub = githubRunner(ctx);
  const initialContext =
    request.mode === 'installed' ? await resolveStandalone(request, options, ctx, runGithub) : undefined;
  return runProposal(
    request,
    () => resolveStandalone(request, options, ctx, runGithub),
    options,
    ctx,
    runGithub,
    initialContext,
  );
}

export async function runContributionArgv(args, context = {}) {
  const ctx = commandContext(context);
  try {
    return await runStandaloneContribution(args, ctx);
  } catch (error) {
    return reportError(ctx.stderr, error);
  }
}

function parsePluginArguments(args) {
  const { positionals, options } = parseOptions(args, PLUGIN_OPTIONS);
  const [action, directory, ...extra] = positionals;
  if (!['add', 'update'].includes(action) || extra.length) {
    throw invalidArgument('Usage: kitia plugin contribute <add|update> <directory> [options]');
  }
  return { action, directory, options };
}

async function currentPluginContext(action, directory, options, ctx, runGithub, clients, original) {
  const current = await resolvePlugin(action, directory, options, ctx, runGithub, clients);
  if (JSON.stringify(current.request) !== JSON.stringify(original.request))
    throw new Error('Contribution identity changed; review it again');
  return current.context;
}

async function runPluginContribution(args, ctx) {
  const { action, directory, options } = parsePluginArguments(args);
  const runGithub = githubRunner(ctx);
  const clients = ctx.marketplaceClients ?? createNativeMarketplaceClients({ cwd: ctx.cwd, env: ctx.env });
  const resolved = await resolvePlugin(action, directory, options, ctx, runGithub, clients);
  const resolveCurrent = () => currentPluginContext(action, directory, options, ctx, runGithub, clients, resolved);
  return runProposal(resolved.request, resolveCurrent, options, ctx, runGithub, resolved.context);
}

export async function runPluginContributionArgv(args, context = {}) {
  const ctx = commandContext(context);
  try {
    return await runPluginContribution(args, ctx);
  } catch (error) {
    return reportError(ctx.stderr, error);
  }
}
