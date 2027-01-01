import { lstat, realpath, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';

import { possiblySharedPaths } from '@grasdouble/kitia-domain/installations';

function notFound(error) {
  if (error.code === 'ENOENT') return null;
  throw error;
}

/** For a place of the disk: nothing is there either when it is below a file. */
export const missing = (error) => (error.code === 'ENOTDIR' ? null : notFound(error));

export const statOrMissing = (path) => lstat(path).catch(notFound);

function isWithin(root, path) {
  const fromRoot = relative(root, path);
  return fromRoot !== '..' && !fromRoot.startsWith(`..${sep}`) && !isAbsolute(fromRoot);
}

/** The names of a path of the root. Refuses one that could lead elsewhere, on any system. */
export function pathParts(path) {
  const parts = typeof path === 'string' && !/[\\:\0]/.test(path) ? path.split('/') : [];
  if (!parts.length || parts.some((part) => !part || part === '.' || part === '..')) {
    throw new Error(`Unsafe installation path: ${path}`);
  }
  return parts;
}

// A client can have its whole directory linked elsewhere under the root, as dotfiles managers do. The directory of a
// skill cannot be a link: it could be the one of another skill.
function assertFollowedLink({ path, parts, index, linkedDirectory }) {
  const isLast = index === parts.length - 1;
  const isInSkill = parts[1] === 'skills' && index >= 2;
  if (isInSkill || (isLast && !linkedDirectory)) throw new Error(`Refusing to follow a symbolic link: ${path}`);
}

async function linkedTarget(root, current, path) {
  const target = await realpath(current).catch(() => null);
  if (!target) throw new Error(`Cannot resolve a symbolic link: ${path}`);
  if (!isWithin(root, target)) throw new Error(`Unsafe installation path, a symbolic link leaves the root: ${path}`);
  // Git runs the files of some of its directories.
  if (
    relative(root, target)
      .split(sep)
      .some((part) => /^\.git$/i.test(part))
  )
    throw new Error(`Unsafe installation path, a symbolic link leads into a Git directory: ${path}`);
  return target;
}

async function existingPart(root, current, info, step) {
  const { path, parts, index } = step;
  if (info.isSymbolicLink()) assertFollowedLink(step);
  const target = info.isSymbolicLink() ? await linkedTarget(root, current, path) : current;
  if (target === current && index === parts.length - 1) return target;
  if (!(await stat(target)).isDirectory()) {
    const below = parts.slice(index + 1);
    throw Object.assign(new Error(`Unsafe installation path: ${path}`), { file: target, below });
  }
  return target;
}

/**
 * Where a path of the root really is. Links to directories inside the root are followed; one that leaves it is refused.
 * `linkedDirectory` also accepts a link as the last part.
 */
export async function managedPath(root, path, { linkedDirectory = false } = {}) {
  const base = await realpath(root);
  const parts = pathParts(path);
  let current = base;
  for (const [index, part] of parts.entries()) {
    current = join(current, part);
    const info = await statOrMissing(current);
    if (!info) return join(current, ...parts.slice(index + 1));
    current = await existingPart(base, current, info, { path, parts, index, linkedDirectory });
  }
  return current;
}

// Where a path would be if the file that is in the place of one of its directories was not there.
function belowFile(error) {
  if (error.file) return join(error.file, ...error.below);
  throw error;
}

/**
 * The place of a path as the disk names it, also for a file that is missing: two paths can only differ by their case or
 * by the Unicode form of a name, and still be the same file.
 */
export async function diskPath(root, path) {
  const target = await managedPath(root, path, { linkedDirectory: true }).catch(belowFile);
  const missingParts = [];
  for (let current = target; ; current = dirname(current)) {
    const existing = await realpath(current).catch(missing);
    if (existing) return join(existing, ...missingParts);
    missingParts.unshift(basename(current));
  }
}

const holds = (directory, path) => path.startsWith(`${directory}${sep}`);

/** Whether two places cannot both hold a file: they are the same one, or one is a directory of the other. */
export const excludeEachOther = (left, right) => left === right || holds(left, right) || holds(right, left);

async function someOther(root, path, paths, matches) {
  for (const other of paths) if (other !== path && matches(await diskPath(root, other).catch(() => ''))) return true;
  return false;
}

// Whether a file counts as another of the paths: the one that has its name or, when none has it, the first that finds it.
async function hasOtherName(root, target, path, paths) {
  const existing = await realpath(target);
  if (existing === target) return false;
  for (const other of paths)
    if (other !== path && (await managedPath(root, other).catch(() => null)) === existing) return true;
  const [first] = possiblySharedPaths(paths).filter((other) => possiblySharedPaths([path, other]).length);
  return first !== undefined && first !== path && (await diskPath(root, first).catch(() => null)) === existing;
}

/**
 * Where a file is, or null when there is none. The other `paths` of the operation do not count as it: a file in the place
 * of its directory, files in a directory of its name, or the same file under a name that the disk does not tell apart.
 */
export async function existingFile(root, path, paths = []) {
  const isOther = (matches) => someOther(root, path, paths, matches);
  const target = await managedPath(root, path).catch(async (error) => {
    const file = error.file && (await realpath(error.file));
    if (file && (await isOther((place) => place === file))) return null;
    throw error;
  });
  const info = target && (await statOrMissing(target));
  if (!info) return null;
  if (info.isDirectory()) {
    const directory = await realpath(target);
    if (await isOther((place) => holds(directory, place))) return null;
  }
  if (!info.isFile()) throw new Error(`Unsafe installation target: ${path}`);
  return (await hasOtherName(root, target, path, paths)) ? null : { target, info };
}
