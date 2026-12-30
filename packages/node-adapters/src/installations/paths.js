import { lstat, realpath, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';

function missing(error) {
  if (error.code === 'ENOENT') return null;
  throw error;
}

export const statOrMissing = (path) => lstat(path).catch(missing);

function isWithin(root, path) {
  const fromRoot = relative(root, path);
  return fromRoot !== '..' && !fromRoot.startsWith(`..${sep}`) && !isAbsolute(fromRoot);
}

function pathParts(path) {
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
  return target;
}

async function existingPart(root, current, info, step) {
  const { path, parts, index } = step;
  if (info.isSymbolicLink()) assertFollowedLink(step);
  const target = info.isSymbolicLink() ? await linkedTarget(root, current, path) : current;
  if (target === current && index === parts.length - 1) return target;
  if (!(await stat(target)).isDirectory()) {
    const file = parts.slice(0, index + 1).join('/');
    throw Object.assign(new Error(`Unsafe installation path: ${path}`), { file });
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

/**
 * The place of a path as the disk names it, also for a file that is missing: two paths can only differ by their case or
 * by the Unicode form of a name, and still be the same file.
 */
export async function diskPath(root, path) {
  const target = await managedPath(root, path, { linkedDirectory: true });
  const missingParts = [];
  for (let current = target; ; current = dirname(current)) {
    const existing = await realpath(current).catch(missing);
    if (existing) return join(existing, ...missingParts);
    missingParts.unshift(basename(current));
  }
}

const holds = (directory, path) => path.startsWith(`${directory}/`);

/** Whether one of two paths needs a directory where the other one is a file. */
export const excludeEachOther = (left, right) => holds(left, right) || holds(right, left);

// Whether a file is only there under the name of another of the paths.
async function hasOtherName(root, target, path, paths) {
  const existing = await realpath(target);
  if (existing === target) return false;
  for (const other of paths)
    if (other !== path && (await managedPath(root, other).catch(() => null)) === existing) return true;
  return false;
}

// Nothing is below a file, when it is one of the paths.
function blockedBy(error, paths) {
  if (paths.includes(error.file)) return null;
  throw error;
}

/**
 * Where a file is, or null when there is none. The other `paths` of the operation do not count as it: a file in the place
 * of its directory, files in a directory of its name, or the same file under a name that the disk does not tell apart.
 */
export async function existingFile(root, path, paths = []) {
  const target = await managedPath(root, path).catch((error) => blockedBy(error, paths));
  const info = target && (await statOrMissing(target));
  if (!info || (info.isDirectory() && paths.some((other) => holds(path, other)))) return null;
  if (!info.isFile()) throw new Error(`Unsafe installation target: ${path}`);
  return (await hasOtherName(root, target, path, paths)) ? null : { target, info };
}
