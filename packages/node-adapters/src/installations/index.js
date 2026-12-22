import { createHash, randomUUID } from 'node:crypto';
import { chmod, lstat, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';

import {
  applyReviewedCatalogResourceLifecycle,
  installCatalogResource,
  reviewCatalogResourceLifecycle,
  uninstallCatalogResource,
  updateCatalogResource,
} from '@grasdouble/kitia-application/installations';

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

async function createDirectory(path) {
  try {
    await mkdir(path);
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
async function createSafeParents(root, target) {
  const rootPath = await realpath(root);
  let parent = rootPath;
  for (const segment of relative(rootPath, dirname(target)).split(sep).filter(Boolean)) {
    parent = resolve(parent, segment);
    await createDirectory(parent);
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

async function writeInstallationLock(root, path, lock) {
  await createSafeParents(root, path);
  const stat = await readStat(path);
  if (stat && (!stat.isFile() || stat.isSymbolicLink())) throw new Error('Unsafe installation lock file.');
  const temporary = `${path}.${randomUUID()}.tmp`;
  await writeFile(temporary, `${JSON.stringify(lock, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  await rename(temporary, path);
}

export function createStandaloneInstallations({ source } = {}) {
  const files = createInstallationFiles();
  const lockPath = '.agents/kitia-lock.json';
  const ports = {
    source,
    files: {
      ...files,
      async readLock(root) {
        return readInstallationLock(await targetPath(root, lockPath));
      },
      async writeLock(root, lock) {
        await writeInstallationLock(root, await targetPath(root, lockPath), lock);
      },
    },
  };
  return {
    review(request) {
      return reviewCatalogResourceLifecycle(request, ports);
    },
    applyReview(review) {
      return applyReviewedCatalogResourceLifecycle(review, ports);
    },
    install(request) {
      return installCatalogResource(request, ports);
    },
    update(request) {
      return updateCatalogResource(request, ports);
    },
    uninstall(request) {
      return uninstallCatalogResource(request, ports);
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
