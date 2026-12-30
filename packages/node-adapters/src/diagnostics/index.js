import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { createCatalogIndexReader } from '@grasdouble/kitia-node-adapters/catalogs';

import { readInstallationLock as readLock } from '../installations/lock.js';
import { managedPath, statOrMissing } from '../installations/paths.js';
import { ownedSkillFiles } from '../installations/skill-files.js';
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

function unreadableLock(error) {
  if (error.lockIssue) throw error;
  const lockIssue = { type: 'unreadable', reason: error.message };
  throw Object.assign(new Error(`Cannot read installation lock: ${error.message}`), { lockIssue });
}

const readInstallationLock = (root) => readLock(root).catch(unreadableLock);

function sameFile({ mode }, contents, { sha256, executable }) {
  // Windows has no executable files.
  const sameMode = process.platform === 'win32' || Boolean(mode & 0o111) === executable;
  return sameMode && createHash('sha256').update(contents).digest('hex') === sha256;
}

async function managedFileState(root, path, metadata) {
  const target = await managedPath(root, path);
  const info = await statOrMissing(target);
  if (!info) return 'missing';
  if (!info.isFile()) throw new Error(`Managed file is not a regular file: ${path}`);
  return sameFile(info, await readFile(target), metadata) ? 'current' : 'modified';
}

async function inspectRecord(root, id, record, missing, modified) {
  for (const [path, metadata] of Object.entries(await ownedSkillFiles(root, id, record))) {
    const state = await managedFileState(root, path, metadata);
    if (state === 'missing') missing.push(`${id}: ${path}`);
    if (state === 'modified') modified.push(`${id}: ${path}`);
  }
}

async function inspectLockResources(root, lock, missing, modified) {
  const records = Object.values(lock.sources).flatMap(Object.values).flatMap(Object.entries);
  for (const [id, record] of records) await inspectRecord(root, id, record, missing, modified);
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
  const lock = await readInstallationLock(root);
  if (lock === null) return [];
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

async function managedResource(root, identity, resource) {
  const files = await ownedSkillFiles(root, identity.id, resource);
  const paths = Object.keys(files).sort();
  const issues = await managedFileIssues(root, paths, files);
  return {
    ...identity,
    status: issues.length ? 'attention' : 'current',
    managed: true,
    paths,
    files,
    issues,
    sourceRepository: resource.source_repository,
    sourcePath: resource.source_path,
    ...(resource.source_ref === undefined ? {} : { sourceRef: resource.source_ref }),
    ...(resource.license_status === undefined ? {} : { licenseStatus: resource.license_status }),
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
  for (const [collection, value] of Object.entries(collections)) {
    const kind = installationKinds.get(collection);
    for (const [id, record] of Object.entries(value)) {
      resources.push(await managedResource(root, { catalog, kind, id }, record));
    }
  }
}

async function inspectInstallationResources(root) {
  const lock = await readInstallationLock(root);
  if (lock === null) return [];
  const resources = [];
  for (const [catalog, collections] of Object.entries(lock.sources)) {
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
