import { createHash, randomUUID } from 'node:crypto';
import { chmod, lstat, mkdir, readFile, realpath, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';

import {
  applyReviewedCatalogResourceLifecycle,
  reviewCatalogResourceLifecycle,
} from '@grasdouble/kitia-application/installations';

import { prepareInstruction } from './instructions.js';

async function readStat(path) {
  try {
    return await lstat(path);
  } catch (error) {
    return missingOrThrow(error);
  }
}

function rethrowUnlessExists(error) {
  if (error.code !== 'EEXIST') throw error;
}

async function createDirectory(path, createdDirectories) {
  try {
    await mkdir(path);
    createdDirectories?.push(path);
  } catch (error) {
    rethrowUnlessExists(error);
  }
}

async function assertSafeParents(rootPath, fromRoot, relativePath) {
  let parent = rootPath;
  for (const segment of fromRoot.split(sep).slice(0, -1)) {
    parent = resolve(parent, segment);
    const stat = await readStat(parent);
    if (!stat) return;
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      throw new Error(`Unsafe installation path: ${relativePath}`);
    }
  }
}

async function targetPath(root, relativePath) {
  if (isAbsolute(relativePath)) throw new Error(`Invalid installation path: ${relativePath}`);
  const rootPath = await realpath(root);
  const target = resolve(rootPath, relativePath);
  const fromRoot = relative(rootPath, target);
  if (!fromRoot || fromRoot === '..' || fromRoot.startsWith(`..${sep}`)) {
    throw new Error(`Invalid installation path: ${relativePath}`);
  }
  await assertSafeParents(rootPath, fromRoot, relativePath);
  return target;
}
async function createSafeParents(root, target, createdDirectories) {
  const rootPath = await realpath(root);
  let parent = rootPath;
  for (const segment of relative(rootPath, dirname(target)).split(sep).filter(Boolean)) {
    parent = resolve(parent, segment);
    await createDirectory(parent, createdDirectories);
    const stat = await lstat(parent);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(`Unsafe installation path: ${target}`);
  }
}

function fingerprint(content) {
  return createHash('sha256').update(content).digest('hex');
}
function replacementPayload(replacement) {
  if (Buffer.isBuffer(replacement) || typeof replacement === 'string') {
    return { contents: replacement, executable: false };
  }
  return replacement;
}

function missingOrThrow(error) {
  if (error.code === 'ENOENT') return null;
  throw error;
}

async function currentFingerprint(path) {
  let stat;
  try {
    stat = await lstat(path);
  } catch (error) {
    return missingOrThrow(error);
  }
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`Unsafe installation target: ${path}`);
  return fingerprint(await readFile(path));
}
async function currentExecutable(path) {
  let stat;
  try {
    stat = await lstat(path);
  } catch (error) {
    return missingOrThrow(error);
  }
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`Unsafe installation target: ${path}`);
  return Boolean(stat.mode & 0o111);
}

async function readInstallationLock(path) {
  const stat = await readStat(path);
  if (stat && (!stat.isFile() || stat.isSymbolicLink())) throw new Error('Unsafe installation lock file.');
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    return missingOrThrow(error);
  }
}

async function stageInstallationLock(root, path, lock, createdDirectories) {
  await createSafeParents(root, path, createdDirectories);
  const stat = await readStat(path);
  if (stat && (!stat.isFile() || stat.isSymbolicLink())) throw new Error('Unsafe installation lock file.');
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(lock, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    return temporary;
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

async function publishInstallationLock(temporary, path) {
  await rename(temporary, path);
}

async function writeInstallationLock(root, path, lock, publish = publishInstallationLock, createdDirectories) {
  const temporary = await stageInstallationLock(root, path, lock, createdDirectories);
  try {
    await publish(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

function mergeExpected(target, source) {
  for (const [path, value] of Object.entries(source)) {
    if (Object.hasOwn(target, path) && target[path] !== value) {
      throw new Error(`Conflicting reviewed fingerprints: ${path}`);
    }
    target[path] = value;
  }
}

function replacementFingerprints(replacements) {
  return Object.fromEntries(
    Object.entries(replacements).map(([path, replacement]) => [
      path,
      fingerprint(replacementPayload(replacement).contents),
    ]),
  );
}

async function captureTargetBackup(root, path, expected, expectedExecutable) {
  const target = await targetPath(root, path);
  const stat = await readStat(target);
  if (!stat) {
    if (expected[path] !== null) throw new Error(`Installation target changed since review: ${path}`);
    return { exists: false };
  }
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`Unsafe installation target: ${path}`);
  const contents = await readFile(target);
  const mode = stat.mode & 0o7777;
  if (fingerprint(contents) !== expected[path]) throw new Error(`Installation target changed since review: ${path}`);
  if (expectedExecutable[path] !== undefined && Boolean(mode & 0o111) !== expectedExecutable[path]) {
    throw new Error(`Installation permissions changed since review: ${path}`);
  }
  return { exists: true, contents, mode };
}

async function captureTargetBackups(root, paths, expected, expectedExecutable) {
  const backups = new Map();
  for (const path of paths) backups.set(path, await captureTargetBackup(root, path, expected, expectedExecutable));
  return backups;
}

async function stageReplacement(root, path, replacement, createdDirectories, staged) {
  const target = await targetPath(root, path);
  await createSafeParents(root, target, createdDirectories);
  const temporary = `${target}.${randomUUID()}.tmp`;
  staged.push(temporary);
  const { contents, executable } = replacementPayload(replacement);
  const mode = executable ? 0o755 : 0o644;
  await writeFile(temporary, contents, { flag: 'wx', mode });
  await chmod(temporary, mode);
  return { path, target, temporary };
}

async function restoreTargetBackup(root, path, backup, createdDirectories) {
  const target = await targetPath(root, path);
  if (!backup.exists) {
    await rm(target, { force: true });
    return;
  }
  await createSafeParents(root, target, createdDirectories);
  const temporary = `${target}.${randomUUID()}.rollback`;
  try {
    await writeFile(temporary, backup.contents, { flag: 'wx', mode: backup.mode });
    await chmod(temporary, backup.mode);
    await rename(temporary, target);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

async function captureFailure(path, operation) {
  try {
    await operation(path);
    return null;
  } catch (error) {
    return error;
  }
}

async function collectFailures(paths, operation) {
  const errors = [];
  for (const path of paths) {
    const error = await captureFailure(path, operation);
    if (error) errors.push(error);
  }
  return errors;
}

async function removeEmptyDirectory(path) {
  const error = await captureFailure(path, rmdir);
  if (error && !['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error;
}

function reverseUnique(paths) {
  return [...new Set(paths)].reverse();
}

async function restoreAppliedTargets(root, appliedPaths, backups, createdDirectories) {
  return collectFailures(reverseUnique(appliedPaths), (path) =>
    restoreTargetBackup(root, path, backups.get(path), createdDirectories),
  );
}

async function removeTemporaryFiles(paths) {
  return collectFailures(paths.filter(Boolean), (path) => rm(path, { force: true }));
}

async function removeCreatedDirectories(paths) {
  return collectFailures(reverseUnique(paths), removeEmptyDirectory);
}

function transactionFailure(error, rollbackErrors) {
  if (!rollbackErrors.length) throw error;
  throw new AggregateError([error, ...rollbackErrors], 'Installation failed and rollback was incomplete.');
}

async function applyStagedReplacements(staged, applied) {
  for (const entry of staged) {
    await rename(entry.temporary, entry.target);
    applied.push(entry.path);
  }
}

async function applyStagedRemovals(root, removals, applied) {
  for (const path of removals) {
    applied.push(path);
    await rm(await targetPath(root, path), { force: true });
  }
}

async function applyStagedChanges(
  root,
  expected,
  expectedExecutable,
  staged,
  removals,
  backups,
  publishLock,
  lockTemporary,
  lockTarget,
  createdDirectories,
) {
  const applied = [];
  try {
    await verifyExpectedTargets(root, expected, expectedExecutable);
    await applyStagedReplacements(staged, applied);
    await applyStagedRemovals(root, removals, applied);
    await publishLock(lockTemporary, lockTarget);
  } catch (error) {
    const rollbackErrors = await restoreAppliedTargets(root, applied, backups, createdDirectories);
    transactionFailure(error, rollbackErrors);
  }
}

async function stageReplacementEntries(root, replacements, createdDirectories, temporaryFiles) {
  const staged = [];
  for (const [path, replacement] of replacements) {
    staged.push(await stageReplacement(root, path, replacement, createdDirectories, temporaryFiles));
  }
  return staged;
}

async function commitFileTransaction(
  root,
  lockPath,
  lock,
  expected,
  expectedExecutable,
  replacements,
  removals,
  publishLock,
) {
  const paths = [...new Set([...replacements.keys(), ...removals])];
  const createdDirectories = [];
  const temporaryFiles = [];
  let lockTemporary;
  try {
    await verifyExpectedTargets(root, expected, expectedExecutable);
    const backups = await captureTargetBackups(root, paths, expected, expectedExecutable);
    const staged = await stageReplacementEntries(root, replacements, createdDirectories, temporaryFiles);
    const lockTarget = await targetPath(root, lockPath);
    lockTemporary = await stageInstallationLock(root, lockTarget, lock, createdDirectories);
    await verifyExpectedTargets(root, expected, expectedExecutable);
    await applyStagedChanges(
      root,
      expected,
      expectedExecutable,
      staged,
      [...removals],
      backups,
      publishLock,
      lockTemporary,
      lockTarget,
      createdDirectories,
    );
  } catch (error) {
    const cleanupErrors = await removeTemporaryFiles([...temporaryFiles, lockTemporary]);
    cleanupErrors.push(...(await removeCreatedDirectories(createdDirectories)));
    transactionFailure(error, cleanupErrors);
  }
}

function createFileTransaction(root) {
  const expected = Object.create(null);
  const expectedExecutable = Object.create(null);
  const replacements = new Map();
  const removals = new Set();
  let committed = false;
  return {
    async replace(reviewed, entries, executable = {}) {
      if (committed) throw new Error('Installation transaction is already committed.');
      await assertReviewedPaths(reviewed, entries);
      await verifyExpectedTargets(root, reviewed, executable);
      mergeExpected(expected, reviewed);
      mergeExpected(expectedExecutable, executable);
      for (const [path, replacement] of Object.entries(entries)) replacements.set(path, replacement);
      return replacementFingerprints(entries);
    },
    async remove(reviewed, executable = {}) {
      if (committed) throw new Error('Installation transaction is already committed.');
      await verifyExpectedTargets(root, reviewed, executable);
      mergeExpected(expected, reviewed);
      mergeExpected(expectedExecutable, executable);
      for (const path of Object.keys(reviewed)) removals.add(path);
    },
    async writeLock(path, lock, publishLock) {
      if (committed) throw new Error('Installation transaction is already committed.');
      committed = true;
      return commitFileTransaction(root, path, lock, expected, expectedExecutable, replacements, removals, publishLock);
    },
  };
}

async function releaseOperationLock(path, contents) {
  const stat = await readStat(path);
  if (!stat || !stat.isFile() || stat.isSymbolicLink()) return;
  if ((await readFile(path, 'utf8')) === contents) await rm(path);
}

function operationLockError(error) {
  if (error.code === 'EEXIST') {
    return new Error('An installation operation lock exists; verify the operation stopped before removing it.');
  }
  return error;
}

async function createOperationLock(path, contents) {
  try {
    await writeFile(path, contents, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    throw operationLockError(error);
  }
}

async function runWithOperationLock(path, contents, apply) {
  try {
    return await apply();
  } finally {
    await releaseOperationLock(path, contents);
  }
}

async function withInstallationOperationLock(root, operation, apply) {
  const path = await targetPath(root, '.kitia-operation.lock');
  const contents = `${JSON.stringify({ token: randomUUID(), pid: process.pid, operation, started_at: new Date().toISOString() })}\n`;
  await createOperationLock(path, contents);
  return runWithOperationLock(path, contents, apply);
}

async function applyLifecycle(request, operation, ports, withTransaction) {
  const review = await reviewCatalogResourceLifecycle({ ...request, operation }, ports);
  return withInstallationOperationLock(request.root, operation, () =>
    withTransaction(request.root, () => applyReviewedCatalogResourceLifecycle(review, ports)),
  );
}

export function createStandaloneInstallations({ source, publishLock = publishInstallationLock } = {}) {
  const baseFiles = createInstallationFiles();
  const lockPath = '.agents/kitia-lock.json';
  let transaction;
  const withTransaction = async (root, apply) => {
    if (transaction) throw new Error('A standalone installation transaction is already active.');
    transaction = createFileTransaction(root);
    try {
      return await apply();
    } finally {
      transaction = undefined;
    }
  };
  const ports = {
    source,
    files: {
      ...baseFiles,
      prepareInstruction,
      async replace(root, expected, replacements, expectedExecutable = {}) {
        if (!transaction) return baseFiles.replace(root, expected, replacements, expectedExecutable);
        return transaction.replace(expected, replacements, expectedExecutable);
      },
      async remove(root, expected, expectedExecutable = {}) {
        if (!transaction) return baseFiles.remove(root, expected, expectedExecutable);
        return transaction.remove(expected, expectedExecutable);
      },
      async readLock(root) {
        return readInstallationLock(await targetPath(root, lockPath));
      },
      async writeLock(root, lock) {
        if (transaction) return transaction.writeLock(lockPath, lock, publishLock);
        return writeInstallationLock(root, await targetPath(root, lockPath), lock, publishLock);
      },
    },
  };
  const applyReview = (review) =>
    withInstallationOperationLock(review.request.root, review.operation, () =>
      withTransaction(review.request.root, () => applyReviewedCatalogResourceLifecycle(review, ports)),
    );
  return {
    review(request) {
      return reviewCatalogResourceLifecycle(request, ports);
    },
    applyReview,
    install(request) {
      return applyLifecycle(request, 'install', ports, withTransaction);
    },
    update(request) {
      return applyLifecycle(request, 'update', ports, withTransaction);
    },
    uninstall(request) {
      return applyLifecycle(request, 'uninstall', ports, withTransaction);
    },
  };
}

async function assertReviewedPaths(expected, replacements) {
  for (const relativePath of Object.keys(replacements)) {
    if (!Object.hasOwn(expected, relativePath)) throw new Error(`Unreviewed installation path: ${relativePath}`);
  }
}

async function verifyExpectedTargets(root, expected, expectedExecutable) {
  for (const [relativePath, reviewedFingerprint] of Object.entries(expected)) {
    const target = await targetPath(root, relativePath);
    const actual = await currentFingerprint(target);
    if (actual !== reviewedFingerprint) throw new Error(`Installation target changed since review: ${relativePath}`);
    await verifyExecutable(target, relativePath, expectedExecutable);
  }
}

async function verifyExecutable(target, relativePath, expectedExecutable) {
  if (expectedExecutable[relativePath] === undefined) return;
  const executable = await currentExecutable(target);
  if (executable !== expectedExecutable[relativePath])
    throw new Error(`Installation permissions changed since review: ${relativePath}`);
}

async function writeReplacementEntries(root, entries) {
  for (const [relativePath, replacement] of entries) {
    const target = await targetPath(root, relativePath);
    const { contents, executable } = replacementPayload(replacement);
    await createSafeParents(root, target);
    await writeFile(target, contents);
    await chmod(target, executable ? 0o755 : 0o644);
  }
}

async function fingerprintsOf(root, entries) {
  return Object.fromEntries(
    await Promise.all(entries.map(async ([path]) => [path, fingerprint(await readFile(await targetPath(root, path)))])),
  );
}

async function removeVerifiedTargets(root, expected) {
  for (const relativePath of Object.keys(expected)) {
    await rm(await targetPath(root, relativePath), { force: true });
  }
}

export function createInstallationFiles() {
  return {
    async fingerprint(root, paths) {
      return Object.fromEntries(
        await Promise.all(
          paths.map(async (relativePath) => [
            relativePath,
            await currentFingerprint(await targetPath(root, relativePath)),
          ]),
        ),
      );
    },
    async executable(root, paths) {
      if (process.platform === 'win32') return {};
      return Object.fromEntries(
        await Promise.all(
          paths.map(async (relativePath) => [
            relativePath,
            await currentExecutable(await targetPath(root, relativePath)),
          ]),
        ),
      );
    },
    async replace(root, expected, replacements, expectedExecutable = {}) {
      const entries = Object.entries(replacements);
      await assertReviewedPaths(expected, replacements);
      await verifyExpectedTargets(root, expected, expectedExecutable);
      await writeReplacementEntries(root, entries);
      return fingerprintsOf(root, entries);
    },
    async remove(root, expected, expectedExecutable = {}) {
      await verifyExpectedTargets(root, expected, expectedExecutable);
      await removeVerifiedTargets(root, expected);
    },
  };
}
