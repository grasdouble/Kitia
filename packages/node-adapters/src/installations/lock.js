import { readFile } from 'node:fs/promises';

import { assertSupportedInventory, isInstallationInventory } from '@grasdouble/kitia-domain/inventory';

import { managedPath, statOrMissing } from './paths.js';

export const LOCK_PATH = '.agents/kitia-lock.json';

function invalidLock() {
  const message = `Invalid installation state in ${LOCK_PATH}; restore it from version control before continuing.`;
  return Object.assign(new Error(message), { lockIssue: { type: 'invalid' } });
}

/** The inventory of a root, or null without one. What an installation cannot have written is refused. */
export async function readInstallationLock(root) {
  const file = await managedPath(root, LOCK_PATH);
  const info = await statOrMissing(file);
  if (!info) return null;
  if (!info.isFile()) throw new Error('Unsafe installation lock file.');
  const lock = JSON.parse(await readFile(file, 'utf8'));
  if (lock === null || typeof lock !== 'object') throw invalidLock();
  assertSupportedInventory(lock);
  if (!isInstallationInventory(lock)) throw invalidLock();
  return lock;
}
