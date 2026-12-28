import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';

import { assertSupportedInventory } from '@grasdouble/kitia-domain/inventory';
import { createCatalogIndexReader } from '@grasdouble/kitia-node-adapters/catalogs';

import { resolveInventoryRoot } from '../inventory/index.js';

export { createCliEnvironmentInspector, withCliTargetChecks } from './cli-environment.js';

function catalogValidationResult(definition, unavailable) {
  const error = unavailable.get(definition.name);
  return error
    ? {
        id: `catalog:${definition.id}`,
        status: 'error',
        code: 'CATALOG_INVALID',
        message: `Catalog ${definition.name}: ${error.message}`,
      }
    : { id: `catalog:${definition.id}`, status: 'ok', message: `Catalog ${definition.name} is valid` };
}

export function createStrictCatalogValidator({ catalogDefinitions, indexDirectory, indexFileFor }) {
  const reader = createCatalogIndexReader({ catalogDefinitions, indexDirectory, indexFileFor });
  return {
    async validateAll() {
      const definitions = await catalogDefinitions.list();
      const state = await reader.read();
      const unavailable = new Map(state.unavailable.map(({ catalog, error }) => [catalog, error]));
      return definitions.map((definition) => catalogValidationResult(definition, unavailable));
    },
  };
}

function runtimeCheck(nodeVersion) {
  const major = Number.parseInt(nodeVersion.split('.')[0], 10);
  return major >= 26
    ? { id: 'node-runtime', status: 'ok', message: `Node.js ${nodeVersion} is supported` }
    : {
        id: 'node-runtime',
        status: 'error',
        code: 'NODE_UNSUPPORTED',
        message: `Node.js ${nodeVersion} is unsupported; Kitia requires Node.js 26 or newer`,
      };
}

function commandFailed(result) {
  return result.error || result.status !== 0;
}

function runCommand(run, args) {
  try {
    return run('gh', args, { encoding: 'utf8' });
  } catch (error) {
    return { error };
  }
}

function githubCliCheck(result) {
  return commandFailed(result)
    ? {
        id: 'github-cli',
        status: 'warning',
        code: 'GH_UNAVAILABLE',
        message: 'GitHub CLI (gh) is unavailable',
      }
    : { id: 'github-cli', status: 'ok', message: 'GitHub CLI is available' };
}

function githubAuthCheck(result) {
  return commandFailed(result)
    ? {
        id: 'github-auth',
        status: 'warning',
        code: 'GH_AUTH_REQUIRED',
        message: 'GitHub CLI authentication is unavailable',
      }
    : { id: 'github-auth', status: 'ok', message: 'GitHub CLI is authenticated' };
}

function inspectEnvironment(nodeVersion, run, network) {
  const checks = [runtimeCheck(nodeVersion)];
  const gh = runCommand(run, ['--version']);
  checks.push(githubCliCheck(gh));
  if (!commandFailed(gh) && network) checks.push(githubAuthCheck(runCommand(run, ['auth', 'status'])));
  return checks;
}

export function createEnvironmentInspector({ nodeVersion = process.versions.node, run = spawnSync } = {}) {
  return {
    async inspect({ network = false } = {}) {
      return inspectEnvironment(nodeVersion, run, network);
    },
  };
}

function assertRelativeLockPath(path) {
  if (typeof path !== 'string' || path.includes('\\') || path.includes('\0') || isAbsolute(path)) {
    throw new Error('Invalid managed installation path');
  }
  if (path.split('/').some((part) => !part || part === '.' || part === '..')) {
    throw new Error('Invalid managed installation path');
  }
}

function assertLockPath(root, path) {
  assertRelativeLockPath(path);
  const target = resolve(root, path);
  const fromRoot = relative(root, target);
  if (!fromRoot || fromRoot === '..' || fromRoot.startsWith(`..${sep}`))
    throw new Error('Invalid managed installation path');
  return target;
}

function invalidLockStructure() {
  throw Object.assign(new Error('Invalid installation lock structure'), { lockIssue: { type: 'invalid' } });
}

function validateLockStructure(lock) {
  assertSupportedInventory(validatedObject(lock));
  if (lock.lock_version !== 1 || !lock.sources || typeof lock.sources !== 'object') invalidLockStructure();
}

async function readInstallationLockFile(lockPath) {
  const stat = await lstat(lockPath);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Installation lock is not a regular file');
  return JSON.parse(await readFile(lockPath, 'utf8'));
}

function installationLockReadError(error) {
  if (error.code === 'ENOENT') return null;
  const lockIssue = { type: 'unreadable', reason: error.message };
  throw Object.assign(new Error(`Cannot read installation lock: ${error.message}`), { lockIssue });
}

async function readInstallationLock(root) {
  const directory = resolve(root, '.agents');
  const lockPath = resolve(directory, 'kitia-lock.json');
  try {
    const directoryStat = await lstat(directory);
    if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink()) {
      throw new Error('Installation lock directory is not a regular directory');
    }
    return { value: await readInstallationLockFile(lockPath) };
  } catch (error) {
    return installationLockReadError(error);
  }
}

function validateFileMetadata(metadata) {
  if (!metadata || !/^[a-f\d]{64}$/i.test(metadata.sha256)) throw new Error('Invalid installation lock fingerprint');
}

async function readManagedFile(target) {
  const stat = await lstat(target);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Managed file is not a regular file');
  return readFile(target);
}

async function verifyManagedParents(root, path) {
  let parent = resolve(root);
  for (const segment of path.split('/').slice(0, -1)) {
    parent = resolve(parent, segment);
    const stat = await lstat(parent);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(`Unsafe managed installation path: ${path}`);
  }
}

function missingManagedFile(error) {
  if (error.code === 'ENOENT') return 'missing';
  throw error;
}

async function managedFileState(root, path, metadata) {
  const target = assertLockPath(root, path);
  validateFileMetadata(metadata);
  try {
    await verifyManagedParents(root, path);
    const contents = await readManagedFile(target);
    return createHash('sha256').update(contents).digest('hex') === metadata.sha256 ? 'current' : 'modified';
  } catch (error) {
    return missingManagedFile(error);
  }
}

async function inspectManagedFile(root, id, path, metadata, missing, modified) {
  const state = await managedFileState(root, path, metadata);
  if (state === 'missing') missing.push(`${id}: ${path}`);
  if (state === 'modified') modified.push(`${id}: ${path}`);
}

function validatedObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalidLockStructure();
  return value;
}

async function inspectFiles(root, id, resource, missing, modified) {
  const files = validatedObject(resource?.files);
  for (const [path, metadata] of Object.entries(files))
    await inspectManagedFile(root, id, path, metadata, missing, modified);
}

async function inspectResources(root, resources, missing, modified) {
  for (const [id, resource] of Object.entries(validatedObject(resources)))
    await inspectFiles(root, id, resource, missing, modified);
}

async function inspectCatalogs(root, catalogs, missing, modified) {
  for (const resources of Object.values(validatedObject(catalogs)))
    await inspectResources(root, resources, missing, modified);
}

async function inspectLockResources(root, lock, missing, modified) {
  for (const catalogs of Object.values(lock.sources)) await inspectCatalogs(root, catalogs, missing, modified);
}

function installationIssueResults(missing, modified) {
  return [
    ...(missing.length
      ? [
          {
            id: 'missing-files',
            status: 'warning',
            code: 'MISSING_FILES',
            message: `Missing managed installation files: ${missing.join(', ')}`,
          },
        ]
      : []),
    ...(modified.length
      ? [
          {
            id: 'local-modifications',
            status: 'warning',
            code: 'LOCAL_MODIFICATIONS',
            message: `Locally modified managed installation files: ${modified.join(', ')}`,
          },
        ]
      : []),
  ];
}

async function installationIssues(root) {
  const result = await readInstallationLock(root);
  if (result === null) return [];
  const lock = result.value;
  validateLockStructure(lock);
  const missing = [];
  const modified = [];
  await inspectLockResources(root, lock, missing, modified);
  return installationIssueResults(missing, modified);
}

async function managedFileIssues(root, paths, files) {
  const missing = [];
  const modified = [];
  for (const path of paths) {
    const state = await managedFileState(root, path, files[path]);
    if (state === 'missing') missing.push(path);
    if (state === 'modified') modified.push(path);
  }
  const issues = [];
  if (missing.length) issues.push({ code: 'MISSING_FILES', paths: missing });
  if (modified.length) issues.push({ code: 'LOCAL_MODIFICATIONS', paths: modified });
  return issues;
}

async function managedResource(root, identity, record) {
  const resource = validatedObject(record);
  const files = validatedObject(resource.files);
  const paths = Object.keys(files).sort();
  if (!paths.length) invalidLockStructure();
  const issues = await managedFileIssues(root, paths, files);
  return {
    ...identity,
    status: issues.length ? 'attention' : 'current',
    managed: true,
    paths,
    files,
    issues,
    ...(typeof resource.source_repository === 'string' ? { sourceRepository: resource.source_repository } : {}),
    ...(typeof resource.source_path === 'string' ? { sourcePath: resource.source_path } : {}),
    ...(typeof resource.source_ref === 'string' ? { sourceRef: resource.source_ref } : {}),
    ...managedSkillMetadata(resource),
  };
}

function managedSkillMetadata(resource) {
  return {
    ...(resource.installed_skill_trees && { installedSkillTrees: resource.installed_skill_trees }),
    ...(resource.verified_skill_copies && { verifiedSkillCopies: resource.verified_skill_copies }),
    ...(resource.checked_catalog_trees && { checkedCatalogTrees: resource.checked_catalog_trees }),
  };
}

const installationKinds = new Map([
  ['skills', 'skill'],
  ['agents', 'agent'],
  ['instructions', 'instruction'],
]);

async function collectCatalogResources(root, catalog, collections, resources) {
  for (const [collection, value] of Object.entries(validatedObject(collections))) {
    const kind = installationKinds.get(collection);
    for (const [id, record] of Object.entries(validatedObject(value))) {
      resources.push(await managedResource(root, { catalog, kind, id }, record));
    }
  }
}

async function inspectInstallationResources(root) {
  const result = await readInstallationLock(root);
  if (result === null) return [];
  const lock = result.value;
  validateLockStructure(lock);
  const resources = [];
  for (const [catalog, collections] of Object.entries(validatedObject(lock.sources))) {
    await collectCatalogResources(root, catalog, collections, resources);
  }
  return resources;
}

export function createInstallationResourceInspector({ rootForScope = (scope) => resolveInventoryRoot(scope) } = {}) {
  return {
    async inspect({ scope, root } = {}) {
      const currentScope = scope ?? 'project';
      return inspectInstallationResources(resolve(root ?? rootForScope(currentScope)));
    },
  };
}

function installationScopeRoot(currentScope, target, rootForScope) {
  return resolve(target ? target : rootForScope(currentScope));
}

function installationScopeChecks(currentScope, issues) {
  if (issues.length) return issues.map((issue) => ({ ...issue, id: `${currentScope}:${issue.id}` }));
  return [
    {
      id: `${currentScope}:installations`,
      status: 'ok',
      message: `Managed installations in ${currentScope} scope are consistent`,
    },
  ];
}

function installationScopeError(currentScope, error) {
  return {
    id: `${currentScope}:installations`,
    status: 'error',
    code: error.code ?? 'INSTALLATION_LOCK_INVALID',
    message: `${currentScope} installation diagnostics failed: ${error.message}`,
  };
}

async function inspectInstallationScope(currentScope, rootForScope, target) {
  const root = installationScopeRoot(currentScope, target, rootForScope);
  try {
    return installationScopeChecks(currentScope, await installationIssues(root));
  } catch (error) {
    return [installationScopeError(currentScope, error)];
  }
}

export function createInstallationInspector({ rootForScope = (scope) => resolveInventoryRoot(scope) } = {}) {
  return {
    async inspect({ scope, target } = {}) {
      const currentScope = scope ?? 'project';
      return inspectInstallationScope(currentScope, rootForScope, target);
    },
  };
}
