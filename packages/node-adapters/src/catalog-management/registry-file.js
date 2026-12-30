import { lstat, mkdir, realpath } from 'node:fs/promises';
import { dirname } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

import { withOperationLock } from '../installations/operation-lock.js';

const PATIENCE = 5000;

function missing(error) {
  if (error.code === 'ENOENT') return undefined;
  throw error;
}

/** The file to replace for a configuration, which can be a symbolic link to where the user keeps it. */
export async function writtenFile(path) {
  const info = await lstat(path).catch(missing);
  if (!info?.isSymbolicLink()) return path;
  return (await realpath(path).catch(missing)) ?? path;
}

/** Runs a change of the registry, one at a time across the processes of Kitia: each reads what the last one wrote. */
export async function withRegistryLock(file, apply) {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const deadline = Date.now() + PATIENCE;
  let started = false;
  const change = () => {
    started = true;
    return apply();
  };
  const attempt = () =>
    withOperationLock(`${file}.lock`, 'catalogs', change).catch(async (error) => {
      if (started || error.code !== 'OPERATION_LOCKED' || Date.now() > deadline) throw error;
      await wait(20);
      return attempt();
    });
  return attempt();
}
