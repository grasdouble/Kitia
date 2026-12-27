import { randomUUID } from 'node:crypto';
import { lstat, readFile, rm, writeFile } from 'node:fs/promises';
import { hostname } from 'node:os';

export const OPERATION_LOCK = '.kitia-operation.lock';

function nullWhenMissing(error) {
  if (error.code === 'ENOENT') return null;
  throw error;
}

async function readRegularFile(path) {
  const stat = await lstat(path).catch(nullWhenMissing);
  return stat?.isFile() ? readFile(path, 'utf8').catch(nullWhenMissing) : null;
}

function lockOwner(contents) {
  try {
    return JSON.parse(contents);
  } catch {
    return null;
  }
}

// A process can only be looked up on the host that recorded it.
function hasExited(owner) {
  if (owner?.host !== hostname() || !Number.isSafeInteger(owner.pid) || owner.pid <= 0) return false;
  try {
    process.kill(owner.pid, 0);
    return false;
  } catch (error) {
    return error.code === 'ESRCH';
  }
}

/** The code of an existing lock: it is stale only when its recorded process is known to have exited. */
export async function operationLockCode(path) {
  return hasExited(lockOwner(await readRegularFile(path))) ? 'STALE_OPERATION_LOCK' : 'OPERATION_LOCKED';
}

async function acquisitionError(path, error) {
  if (error.code !== 'EEXIST') return error;
  return Object.assign(
    new Error('An installation operation lock exists; verify the operation stopped before removing it.'),
    { code: await operationLockCode(path) },
  );
}

async function acquire(path, contents) {
  try {
    await writeFile(path, contents, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    throw await acquisitionError(path, error);
  }
}

// Returns whether the lock was still this operation's own; another operation's lock is left in place.
async function release(path, contents) {
  if ((await readRegularFile(path)) !== contents) return false;
  await rm(path);
  return true;
}

async function applyOrRelease(path, contents, apply) {
  try {
    return await apply();
  } catch (error) {
    await release(path, contents);
    throw error;
  }
}

/** Runs a mutation while holding the lock at `path`, which other Kitia processes respect. */
export async function withOperationLock(path, operation, apply) {
  const owner = { token: randomUUID(), pid: process.pid, host: hostname(), operation };
  const contents = `${JSON.stringify({ ...owner, started_at: new Date().toISOString() })}\n`;
  await acquire(path, contents);
  const result = await applyOrRelease(path, contents, apply);
  if (await release(path, contents)) return result;
  throw Object.assign(
    new Error(
      `Operation lock ownership changed: ${path}; refusing to remove it. The operation completed; review its changes before retrying.`,
    ),
    { code: 'OPERATION_LOCK_CHANGED' },
  );
}
