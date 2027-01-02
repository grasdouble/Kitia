import { createHash, randomUUID } from 'node:crypto';
import { chmod, lstat, mkdir, readFile, readdir, realpath, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, posix, relative, resolve, sep } from 'node:path';

import {
  applyReviewedCatalogResourceLifecycle,
  reviewCatalogResourceLifecycle,
} from '@grasdouble/kitia-application/installations';
import { installationDestinations, localConflict } from '@grasdouble/kitia-domain/installations';
import { isClientInternalDirectory } from '@grasdouble/kitia-domain/inventory';

import { createInstalledInventoryReader } from '../inventory/index.js';
import { prepareInstruction } from './instructions.js';
import { LOCK_PATH, readInstallationLock } from './lock.js';
import { OPERATION_LOCK, withOperationLock } from './operation-lock.js';
import { diskPath, excludeEachOther, existingFile, managedPath, missing, statOrMissing } from './paths.js';
import { findSharedPlace } from './shared-place.js';
import { ownedSkillFiles } from './skill-files.js';

function safeRemovalPath(path) {
  return (
    typeof path === 'string' &&
    !isAbsolute(path) &&
    !path.includes('\\') &&
    path.split(/[\\/]/).every((segment) => segment && segment !== '.' && segment !== '..')
  );
}

const skillRoots = ['project', 'user'].flatMap((scope) =>
  installationDestinations({ kind: 'skill', id: 'any' }, scope).map(({ directory }) => `${directory}/`),
);

// Removing a skill removes its directory: never the one that holds every skill, or one elsewhere.
function skillDirectoryOf(path) {
  if (!/\/SKILL\.md$/i.test(path)) throw new Error(`Unexpected unmanaged skill entry file: ${path}`);
  const directory = path.slice(0, path.lastIndexOf('/'));
  if (skillRoots.some((parent) => directory.startsWith(parent))) return directory;
  throw new Error(`Refusing to remove a skill outside a supported skills directory: ${path}`);
}

function removalPaths(kind, artifact) {
  if (!artifact || artifact.managed !== false || artifact.status !== 'unmanaged') return [];
  if (kind !== artifact.kind || !Array.isArray(artifact.paths)) return [];
  const paths = artifact.paths.map((path) => {
    if (!safeRemovalPath(path)) throw new Error(`Unsafe unmanaged artifact path: ${path}`);
    if (isClientInternalDirectory(posix.dirname(path)))
      throw new Error(`Refusing to remove what a client keeps in a hidden directory: ${path}`);
    if (kind === 'skill') return skillDirectoryOf(path);
    if (!path.endsWith('.md')) throw new Error(`Unexpected unmanaged artifact file: ${path}`);
    return path;
  });
  return [...new Set(paths)].sort();
}

function assertSupportedRemovalSelection(request) {
  assertSupportedRemovalScope(request.scope);
  assertSupportedRemovalKind(request.kind);
  assertSupportedRemovalScopeKind(request.scope, request.kind);
  assertValidRemovalIdentity(request.id, request.paths);
}

function assertSupportedRemovalScope(scope) {
  if (!['project', 'user'].includes(scope)) throw new Error(`Unsupported inventory scope: ${scope}`);
}

function assertSupportedRemovalKind(kind) {
  if (!['skill', 'agent', 'instruction'].includes(kind)) {
    throw new Error(`Unsupported unmanaged artifact kind: ${kind}`);
  }
}

function assertSupportedRemovalScopeKind(scope, kind) {
  if (scope === 'user' && kind === 'instruction') {
    throw new Error('Unsupported unmanaged artifact scope: user instructions are not available.');
  }
}

function hasValidRemovalIdentity(id, paths) {
  if (typeof id !== 'string') return false;
  if (!id) return false;
  if (!Array.isArray(paths)) return false;
  return paths.length > 0;
}

function assertValidRemovalIdentity(id, paths) {
  if (!hasValidRemovalIdentity(id, paths)) throw new Error('Invalid unmanaged artifact review.');
}

function assertReviewedRemovalPaths(currentPaths, reviewedPaths) {
  if (!currentPaths.length || JSON.stringify(currentPaths) !== JSON.stringify(reviewedPaths)) {
    throw new Error('Unmanaged artifact changed since review; review the action again.');
  }
}

// What a link leads to is not what the review shows.
async function assertRemovedInPlace(root, path) {
  if ((await managedPath(root, path)) !== resolve(await realpath(root), path))
    throw new Error(`Refusing to remove a path through a symbolic link: ${path}`);
}

// Compared as the disk names them: a tracked file can be reached by another spelling, or be missing.
async function assertNoTrackedRemovalPaths(root, paths, resources) {
  const trackedPaths = resources.filter((entry) => entry.managed !== false).flatMap((entry) => entry.paths ?? []);
  const tracked = await Promise.all(trackedPaths.map((path) => diskPath(root, path)));
  for (const path of paths) {
    const target = await diskPath(root, path);
    if (tracked.some((file) => file === target || file.startsWith(`${target}${sep}`)))
      throw new Error(`Refusing to remove ${path}; it contains files tracked by Kitia.`);
  }
}

async function freshRemovalPaths({ scope, root, kind, id }, inspector) {
  const resources = await inspector.inspect({ scope, root });
  const artifact = resources.find((entry) => entry.kind === kind && entry.id === id && entry.managed === false);
  return { resources, paths: removalPaths(kind, artifact) };
}

async function assertFreshUnmanagedRemoval(request, inspector) {
  assertSupportedRemovalSelection(request);
  const { resources, paths } = await freshRemovalPaths(request, inspector);
  assertReviewedRemovalPaths(paths, request.paths);
  for (const path of paths) await assertRemovedInPlace(request.root, path);
  await assertNoTrackedRemovalPaths(request.root, paths, resources);
  return paths;
}

function assertRemovalRootType(stat, path, kind) {
  const isExpectedType = kind === 'skill' ? stat.isDirectory() : stat.isFile();
  if (!isExpectedType) throw new Error(`Unsafe unmanaged artifact target: ${path}`);
}

function assertNoRemovalLink(entry, parent) {
  if (entry.isSymbolicLink()) {
    throw new Error(`Unsafe symbolic link in unmanaged artifact: ${resolve(parent, entry.name)}`);
  }
}

// The stats are read with `bigint`, as the number of a file does not always fit a JavaScript number. `mtimeMs` would then
// lose the part below a millisecond.
function updateRemovalDigest(digest, path, label, stat) {
  const type = stat.isDirectory() ? 'd' : 'f';
  digest.update(
    `${type}\\0${label}\\0${stat.dev}\\0${stat.ino}\\0${stat.size}\\0${stat.mtimeNs}\\0${stat.mode & 0o7777n}\\0`,
  );
}

async function hashRemovalDirectory(path, label, digest, kind) {
  const entries = (await readdir(path, { withFileTypes: true })).sort((left, right) =>
    left.name.localeCompare(right.name),
  );
  for (const entry of entries) {
    assertNoRemovalLink(entry, path);
    const childLabel = label ? `${label}/${entry.name}` : entry.name;
    await hashRemovalEntry(resolve(path, entry.name), childLabel, digest, kind);
  }
}

async function hashRemovalEntry(path, label, digest, kind) {
  const stat = await lstat(path, { bigint: true });
  if (stat.isSymbolicLink()) throw new Error(`Unsafe symbolic link in unmanaged artifact: ${path}`);
  if (!label) assertRemovalRootType(stat, path, kind);
  if (stat.isDirectory()) {
    updateRemovalDigest(digest, path, label, stat);
    await hashRemovalDirectory(path, label, digest, kind);
    return;
  }
  if (!stat.isFile()) throw new Error(`Unsafe special file in unmanaged artifact: ${path}`);
  updateRemovalDigest(digest, path, label, stat);
  digest.update(await readFile(path));
}

async function snapshotRemovalTarget(root, relativePath, kind) {
  const target = await managedPath(root, relativePath);
  const digest = createHash('sha256');
  await hashRemovalEntry(target, '', digest, kind);
  return { path: relativePath, fingerprint: digest.digest('hex') };
}

async function reviewedRemovalTargets(review) {
  if (!Array.isArray(review?.targets) || !review.targets.length) throw new Error('Invalid unmanaged artifact review.');
  const targets = [];
  for (const entry of review.targets) {
    if (!entry || !safeRemovalPath(entry.path) || typeof entry.fingerprint !== 'string') {
      throw new Error('Invalid unmanaged artifact review target.');
    }
    targets.push(entry.path);
  }
  if (new Set(targets).size !== targets.length) throw new Error('Invalid duplicate unmanaged artifact target.');
  return targets.sort();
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

async function currentFingerprint(root, path, paths) {
  const file = await existingFile(root, path, paths);
  return file && fingerprint(await readFile(file.target));
}

async function currentExecutable(root, path, paths) {
  const file = await existingFile(root, path, paths);
  return file && Boolean(file.info.mode & 0o111);
}

async function stageInstallationLock(root, path, lock, createdDirectories) {
  await createSafeParents(root, path, createdDirectories);
  const stat = await statOrMissing(path);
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

// What a place of the disk holds, or null when it is not a file.
async function readBackup(place) {
  const info = await lstat(place).catch(missing);
  return info?.isFile() ? { contents: await readFile(place), mode: info.mode & 0o7777 } : null;
}

async function verifyBackup(root, path, backup, { expected, expectedExecutable }) {
  const file = await existingFile(root, path, Object.keys(expected));
  if ((file && backup && fingerprint(backup.contents)) !== expected[path])
    throw localConflict(`Installation target changed since review: ${path}`);
  if (!file || expectedExecutable[path] === undefined) return;
  if (Boolean(backup.mode & 0o111) !== expectedExecutable[path])
    throw localConflict(`Installation permissions changed since review: ${path}`);
}

// The files that an operation can change, by their place on the disk: several names can be the same file.
async function captureTargetBackups(root, paths, { places, backups }, reviewed) {
  for (const path of paths) {
    const place = await diskPath(root, path);
    if (!backups.has(place)) backups.set(place, await readBackup(place));
    await verifyBackup(root, path, backups.get(place), reviewed);
    places.set(path, place);
  }
}

async function stageReplacement(root, path, replacement, createdDirectories, staged) {
  const target = await managedPath(root, path);
  await createSafeParents(root, target, createdDirectories);
  const temporary = `${target}.${randomUUID()}.tmp`;
  staged.push(temporary);
  const { contents, executable } = replacementPayload(replacement);
  const mode = executable ? 0o755 : 0o644;
  await writeFile(temporary, contents, { flag: 'wx', mode });
  await chmod(temporary, mode);
  return { path, target, temporary };
}

async function restoreBackup(root, target, backup) {
  await createSafeParents(root, target);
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

// Removes what the operation wrote to a place. Under the name of the file that was there, it is only replaced.
async function clearPlace(place, backup) {
  const info = await lstat(place).catch(missing);
  if (!info?.isFile() || (backup && (await realpath(place)) === place)) return;
  await rm(place, { force: true });
}

// What was there comes back last, when nothing of the operation is left in its way: a created directory can have its place
// or another spelling of its name.
async function restoreChangedPlaces(root, changed, backups, createdDirectories) {
  const places = reverseUnique(changed);
  const errors = await collectFailures(places, (place) => clearPlace(place, backups.get(place)));
  errors.push(...(await removeCreatedDirectories(createdDirectories)));
  const lost = places.filter((place) => backups.get(place));
  errors.push(...(await collectFailures(lost, (place) => restoreBackup(root, place, backups.get(place)))));
  return errors;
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

async function applyStagedReplacements(staged, { places, changed }) {
  for (const entry of staged) {
    await rename(entry.temporary, entry.target);
    changed.push(places.get(entry.path));
  }
}

async function applyRemovals(root, removals, { places, changed }) {
  for (const path of removals) {
    await rm(await managedPath(root, path), { force: true });
    changed.push(places.get(path));
  }
}

// The removals that make room for a replacement: a file where it needs a directory, the files of a directory where it
// needs a file, or the same file under a name that the disk does not tell apart.
async function blockingRemovals(root, removals, replacements) {
  const targets = await Promise.all([...replacements.keys()].map((path) => diskPath(root, path)));
  const blocking = [];
  for (const path of removals) {
    const place = await diskPath(root, path);
    if (targets.some((target) => excludeEachOther(place, target))) blocking.push(path);
  }
  return blocking;
}

async function makeRoom(root, blocking, replacements, isThere, undo) {
  await applyRemovals(root, blocking.filter(isThere), undo);
  await removeEmptySkillDirectories(root, blocking);
  for (const path of replacements.keys())
    if ((await statOrMissing(await managedPath(root, path)))?.isDirectory())
      throw localConflict(`A directory that holds other files is in the place of ${path}. Move them first.`);
}

async function stageReplacementEntries(root, replacements, createdDirectories, temporaryFiles) {
  const staged = [];
  for (const [path, replacement] of replacements) {
    staged.push(await stageReplacement(root, path, replacement, createdDirectories, temporaryFiles));
  }
  return staged;
}

async function undoTransaction(root, { changed, backups, createdDirectories, temporaryFiles }) {
  const errors = await removeTemporaryFiles(temporaryFiles);
  errors.push(...(await restoreChangedPlaces(root, changed, backups, createdDirectories)));
  return errors;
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
  const undo = { places: new Map(), backups: new Map(), changed: [], createdDirectories: [], temporaryFiles: [] };
  // A name without a file of its own has nothing to remove. The disk can give it the file of another name.
  const isThere = (path) => expected[path] !== null;
  try {
    await verifyExpectedTargets(root, expected, expectedExecutable);
    const paths = [...new Set([...replacements.keys(), ...removals])];
    await captureTargetBackups(root, paths, undo, { expected, expectedExecutable });
    const blocking = await blockingRemovals(root, removals, replacements);
    await makeRoom(root, blocking, replacements, isThere, undo);
    const staged = await stageReplacementEntries(root, replacements, undo.createdDirectories, undo.temporaryFiles);
    const lockTarget = await managedPath(root, lockPath);
    const lockTemporary = await stageInstallationLock(root, lockTarget, lock, undo.createdDirectories);
    undo.temporaryFiles.push(lockTemporary);
    const kept = Object.entries(expected).filter(([path]) => !blocking.includes(path));
    await verifyExpectedTargets(root, Object.fromEntries(kept), expectedExecutable);
    await applyStagedReplacements(staged, undo);
    await applyRemovals(
      root,
      [...removals].filter((path) => isThere(path) && !blocking.includes(path)),
      undo,
    );
    await publishLock(lockTemporary, lockTarget);
  } catch (error) {
    transactionFailure(error, await undoTransaction(root, undo));
  }
  await removeEmptySkillDirectories(root, [...removals]);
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
      mergeExpected(expected, reviewed);
      mergeExpected(expectedExecutable, executable);
      await verifyExpectedTargets(root, reviewed, executable, Object.keys(expected));
      for (const path of Object.keys(reviewed)) removals.add(path);
    },
    async writeLock(path, lock, publishLock) {
      if (committed) throw new Error('Installation transaction is already committed.');
      committed = true;
      return commitFileTransaction(root, path, lock, expected, expectedExecutable, replacements, removals, publishLock);
    },
  };
}

async function withInstallationOperationLock(root, operation, apply) {
  return withOperationLock(await managedPath(root, OPERATION_LOCK), operation, apply);
}

async function applyLifecycle(request, operation, ports, withTransaction) {
  const review = await reviewCatalogResourceLifecycle({ ...request, operation }, ports);
  return withInstallationOperationLock(request.root, operation, () =>
    withTransaction(request.root, () => applyReviewedCatalogResourceLifecycle(review, ports)),
  );
}

export function createStandaloneInstallations({
  source,
  publishLock = publishInstallationLock,
  installedInventory = createInstalledInventoryReader(),
} = {}) {
  const baseFiles = createInstallationFiles();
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
        return readInstallationLock(root);
      },
      ownedSkillFiles,
      async writeLock(root, lock) {
        if (transaction) return transaction.writeLock(LOCK_PATH, lock, publishLock);
        return writeInstallationLock(root, await managedPath(root, LOCK_PATH), lock, publishLock);
      },
    },
  };
  const applyReview = (review) =>
    withInstallationOperationLock(review.request.root, review.operation, () =>
      withTransaction(review.request.root, () => applyReviewedCatalogResourceLifecycle(review, ports)),
    );
  const reviewUnmanaged = async ({ root, scope, kind, id, paths }) => {
    const checkedPaths = await assertFreshUnmanagedRemoval({ scope, root, kind, id, paths }, installedInventory);
    const snapshots = [];
    for (const path of checkedPaths) snapshots.push(await snapshotRemovalTarget(root, path, kind));
    return snapshots;
  };
  const removeUnmanaged = async (review) => {
    const { request } = review ?? {};
    const { root, scope, kind, id, paths } = request ?? {};
    const targetPaths = await reviewedRemovalTargets(review);
    return withInstallationOperationLock(root, 'remove-unmanaged', async () => {
      const currentPaths = await assertFreshUnmanagedRemoval({ scope, root, kind, id, paths }, installedInventory);
      if (JSON.stringify([...targetPaths].sort()) !== JSON.stringify(currentPaths)) {
        throw new Error('Unmanaged artifact review targets changed; review the action again.');
      }
      const reviewedByPath = new Map(review.targets.map(({ path, fingerprint }) => [path, fingerprint]));
      const currentTargets = [];
      for (const path of currentPaths) currentTargets.push(await snapshotRemovalTarget(root, path, kind));
      for (const target of currentTargets) {
        if (reviewedByPath.get(target.path) !== target.fingerprint) {
          throw new Error(`Unmanaged artifact target changed since review: ${target.path}`);
        }
      }
      for (const path of currentPaths) {
        await rm(await managedPath(root, path), { recursive: kind === 'skill' });
      }
      return { removed: currentPaths };
    });
  };
  return {
    review(request) {
      return reviewCatalogResourceLifecycle(request, ports);
    },
    applyReview,
    reviewUnmanaged,
    removeUnmanaged,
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

// The other `paths` of the operation tell which of two names has the file, when the disk does not tell them apart.
async function verifyExpectedTargets(root, expected, expectedExecutable, paths = Object.keys(expected)) {
  for (const path of Object.keys(expected)) {
    if ((await currentFingerprint(root, path, paths)) !== expected[path])
      throw localConflict(`Installation target changed since review: ${path}`);
    if (expectedExecutable[path] === undefined) continue;
    if ((await currentExecutable(root, path, paths)) !== expectedExecutable[path])
      throw localConflict(`Installation permissions changed since review: ${path}`);
  }
}

async function writeReplacementEntries(root, entries) {
  for (const [relativePath, replacement] of entries) {
    const target = await managedPath(root, relativePath);
    const { contents, executable } = replacementPayload(replacement);
    await createSafeParents(root, target);
    await writeFile(target, contents);
    await chmod(target, executable ? 0o755 : 0o644);
  }
}

async function fingerprintsOf(root, entries) {
  return Object.fromEntries(
    await Promise.all(
      entries.map(async ([path]) => [path, fingerprint(await readFile(await managedPath(root, path)))]),
    ),
  );
}

// The directories inside a skill, deepest first, down to the one of the skill.
function skillDirectories(path) {
  const parts = path.split('/');
  if (parts[1] !== 'skills') return [];
  return parts.slice(3).map((_part, index) => parts.slice(0, parts.length - 1 - index).join('/'));
}

async function removeEmptySkillDirectories(root, paths) {
  const directories = [...new Set(paths.flatMap(skillDirectories))];
  // One that cannot be removed only stays: the operation does not depend on it.
  for (const directory of directories.sort((left, right) => right.length - left.length))
    await captureFailure(directory, async () => rmdir(await managedPath(root, directory)));
}

async function removeVerifiedTargets(root, expected) {
  for (const relativePath of Object.keys(expected)) {
    await rm(await managedPath(root, relativePath), { force: true });
  }
  await removeEmptySkillDirectories(root, Object.keys(expected));
}

export function createInstallationFiles() {
  return {
    digest: (contents) => createHash('sha256').update(contents).digest('hex'),
    findSharedPlace,
    // For a file that is there: the disk can find it under both names.
    isSameFile: async (root, left, right) => (await diskPath(root, left)) === (await diskPath(root, right)),
    async fingerprint(root, paths) {
      return Object.fromEntries(
        await Promise.all(
          paths.map(async (relativePath) => [relativePath, await currentFingerprint(root, relativePath, paths)]),
        ),
      );
    },
    async executable(root, paths) {
      if (process.platform === 'win32') return {};
      return Object.fromEntries(
        await Promise.all(
          paths.map(async (relativePath) => [relativePath, await currentExecutable(root, relativePath, paths)]),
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
