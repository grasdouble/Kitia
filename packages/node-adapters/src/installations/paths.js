import { lstat, realpath, stat } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';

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
  if (!(await stat(target)).isDirectory()) throw new Error(`Unsafe installation path: ${path}`);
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
