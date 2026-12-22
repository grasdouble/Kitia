import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';

import { createCatalogIndexReader } from '@grasdouble/kitia-node-adapters/catalogs';

import { resolveInventoryRoot } from '../inventory/index.js';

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

function assertLockPath(root, path) {
  if (typeof path !== 'string' || path.includes('\\') || path.includes('\0') || isAbsolute(path)) {
    throw new Error('Invalid managed installation path');
  }
  const target = resolve(root, path);
  const fromRoot = relative(root, target);
  if (!fromRoot || fromRoot === '..' || fromRoot.startsWith(`..${sep}`))
    throw new Error('Invalid managed installation path');
  return target;
}

function invalidLockStructure() {
  throw new Error('Invalid installation lock structure');
}

function validateLockStructure(lock) {
  if (
    !lock ||
    typeof lock !== 'object' ||
    Array.isArray(lock) ||
    lock.lock_version !== 1 ||
    !lock.sources ||
    typeof lock.sources !== 'object'
  )
    invalidLockStructure();
}

async function readInstallationLockFile(lockPath) {
  const stat = await lstat(lockPath);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Installation lock is not a regular file');
  return JSON.parse(await readFile(lockPath, 'utf8'));
}

function installationLockReadError(error) {
  if (error.code === 'ENOENT') return null;
  throw new Error(`Cannot read installation lock: ${error.message}`);
}

async function readInstallationLock(root) {
  const lockPath = resolve(root, '.agents/kitia-lock.json');
  try {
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

function recordManagedFileError(error, id, path, missing) {
  if (error.code === 'ENOENT') {
    missing.push(`${id}: ${path}`);
    return;
  }
  throw error;
}

async function inspectManagedFile(root, id, path, metadata, missing, modified) {
  const target = assertLockPath(root, path);
  validateFileMetadata(metadata);
  try {
    const contents = await readManagedFile(target);
    const fingerprint = createHash('sha256').update(contents).digest('hex');
    if (fingerprint !== metadata.sha256) modified.push(`${id}: ${path}`);
  } catch (error) {
    recordManagedFileError(error, id, path, missing);
  }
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
    code: 'INSTALLATION_LOCK_INVALID',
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
