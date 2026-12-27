import { spawnSync } from 'node:child_process';
import { constants } from 'node:fs';
import { access, lstat } from 'node:fs/promises';
import { join } from 'node:path';

import { catalogRepositoryId } from '@grasdouble/kitia-domain/catalog-management';

import { OPERATION_LOCK, operationLockCode } from '../installations/operation-lock.js';
import { createEnvironmentInspector } from './index.js';

function probe(program, args, env) {
  return spawnSync(program, args, {
    encoding: 'utf8',
    timeout: 10000,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...env, GH_PROMPT_DISABLED: '1' },
  });
}

function check(id, ok, success, failure, severity = 'error') {
  return { id, status: ok ? 'ok' : severity, message: ok ? success : failure };
}

function packageCheckIds(result) {
  if (result.id === 'node-runtime') return { ...result, id: 'node' };
  if (result.id === 'github-cli') return { ...result, id: 'gh' };
  return result;
}

async function repositoryChecks(catalogDefinitions, env) {
  let definitions;
  try {
    definitions = await catalogDefinitions.list();
  } catch {
    return [];
  }
  return definitions.map(({ url }) => {
    const repository = catalogRepositoryId(url);
    const result = probe('gh', ['api', '--hostname', 'github.com', `repos/${repository}`, '--silent'], env);
    return check(
      `access:${repository}`,
      result.status === 0,
      `GitHub CLI can read ${repository}`,
      `Cannot read ${repository}; check permissions and connectivity`,
    );
  });
}

async function networkChecks(gh, network, catalogDefinitions, env) {
  if (!network || !gh)
    return [
      {
        id: 'network',
        status: 'skipped',
        message: network ? 'Network checks require GitHub CLI' : 'No network checks requested; use --network',
      },
    ];
  const auth = probe('gh', ['auth', 'status', '--active'], env);
  const result = check(
    'github-auth',
    auth.status === 0,
    'GitHub CLI is authenticated',
    'Authenticate GitHub CLI with access to the configured repositories',
  );
  return [result, ...(auth.status === 0 ? await repositoryChecks(catalogDefinitions, env) : [])];
}

export function createCliEnvironmentInspector({ env, catalogDefinitions }) {
  const base = createEnvironmentInspector({ run: (program, args) => probe(program, args, env) });
  return {
    async inspect({ network }) {
      const checks = (await base.inspect()).map(packageCheckIds);
      const git = probe('git', ['--version'], env);
      checks.push(check('git', git.status === 0, git.stdout?.trim(), 'Git is unavailable; install Git and check PATH'));
      const gh = checks.some(({ id, status }) => id === 'gh' && status === 'ok');
      if (gh) {
        const skill = probe('gh', ['skill', '--help'], env);
        checks.push(
          check(
            'gh-skill',
            skill.status === 0,
            'GitHub CLI supports gh skill',
            'Upgrade GitHub CLI to a version supporting gh skill',
            'warning',
          ),
        );
      }
      checks.push(...(await networkChecks(gh, network, catalogDefinitions, env)));
      return checks;
    },
  };
}

function noOperationLock(error) {
  if (error.code !== 'ENOENT') throw error;
  return { id: 'operation-lock', status: 'ok', message: 'No operation is holding this target' };
}

async function inspectOperationLock(root) {
  const path = join(root, OPERATION_LOCK);
  try {
    await lstat(path);
    return {
      id: 'operation-lock',
      status: 'warning',
      code: await operationLockCode(path),
      message: 'An operation lock exists; do not remove it while an operation may be running',
    };
  } catch (error) {
    return noOperationLock(error);
  }
}

export function withCliTargetChecks(installations, root) {
  return {
    async inspect(request) {
      try {
        if (!(await lstat(root)).isDirectory()) throw new Error('Target is not a directory');
        await access(root, constants.R_OK | constants.W_OK);
        return [
          { id: 'target', status: 'ok', message: 'Target directory is readable and writable' },
          ...(await installations.inspect(request)),
          await inspectOperationLock(root),
        ];
      } catch (error) {
        return [{ id: 'target-inventory', status: 'error', message: error.message }];
      }
    },
  };
}
