import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, mkdtemp, open, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const DEFAULT_EXCLUDES = 'node_modules/\n.DS_Store\n__pycache__/\n';
export const SKILL_LIMITS = { fileLimit: 2 * 1024 * 1024, entryLimit: 512 };

function isSkillIgnoreFile(path) {
  const parts = path.split('/');
  return parts.pop() === '.gitignore' && !parts.some(isHidden);
}

function isHidden(name) {
  return name.startsWith('.');
}

function safeParts(path) {
  const parts = path.split('/');
  if (/[\\:\x00-\x1f\x7f]/.test(path) || parts.some((part) => !part || part === '.' || part === '..')) {
    throw new Error(`Unsafe skill path: ${JSON.stringify(path)}`);
  }
  return parts;
}

function statIfPresent(path, options) {
  return lstat(path, options).catch(allowMissingPath);
}

function allowMissingPath(error) {
  if (error.code !== 'ENOENT') throw error;
}

async function trackedFile(root, path) {
  const parts = safeParts(path);
  const leaf = parts.pop();
  let parent = root;
  for (const part of parts) {
    parent = join(parent, part);
    const info = await statIfPresent(parent);
    if (!info) return;
    requireDirectory(info, path);
  }
  const info = await statIfPresent(join(parent, leaf));
  if (info && !info.isFile()) throw new Error(`Managed skill entry is not a regular file: ${path}`);
  return info;
}

function requireDirectory(info, path) {
  if (!info.isDirectory()) throw new Error(`Unsafe parent in managed skill: ${path}`);
}

// The stats are read with `bigint`: the number of a file does not always fit a JavaScript number, and it tells whether
// the file is the same.
async function copyRules(source, destination, observed, limit) {
  const handle = await open(source, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat({ bigint: true });
    if (!stat.isFile() || stat.dev !== observed.dev || stat.ino !== observed.ino || stat.size > limit) {
      throw new Error(`Cannot safely read skill ignore rules: ${source}`);
    }
    const size = Number(stat.size);
    const bytes = Buffer.allocUnsafe(size);
    const { bytesRead } = await handle.read(bytes, { length: size });
    const after = await handle.stat({ bigint: true });
    if (bytesRead !== size || after.mtimeNs !== stat.mtimeNs || after.ctimeNs !== stat.ctimeNs) {
      throw new Error(`Skill ignore rules changed during review: ${source}`);
    }
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, bytes);
  } finally {
    await handle.close();
  }
}

function isolatedGitOptions(scratch, env = process.env) {
  const inherited = Object.fromEntries(Object.entries(env).filter(([key]) => !/^git_/i.test(key)));
  return {
    cwd: scratch,
    env: { ...inherited, GIT_CONFIG_GLOBAL: join(scratch, 'empty.gitconfig'), GIT_CONFIG_NOSYSTEM: '1' },
    timeout: 10_000,
  };
}

function ignoredPaths(paths, excludes, options) {
  if (!paths.length) return Promise.resolve(new Set());
  return new Promise((resolve, reject) => {
    const child = execFile(
      'git',
      ['-c', `core.excludesFile=${excludes}`, 'check-ignore', '--no-index', '-z', '--stdin'],
      options,
      (error, stdout) => {
        if (error && error.code !== 1) reject(error);
        else resolve(new Set(stdout.split('\0').filter(Boolean)));
      },
    );
    child.stdin.on('error', () => {}); // The process error is reported by execFile.
    child.stdin.end(`${paths.join('\0')}\0`);
  });
}

async function loadRules(state, directory) {
  const path = posix.join(directory, '.gitignore');
  if (state.loaded.has(path)) return;
  state.loaded.add(path);
  const source = join(state.root, path);
  const info = await statIfPresent(source, { bigint: true });
  if (info?.isFile()) await copyRules(source, join(state.scratch, path), info, state.fileLimit);
}

async function skillCandidates(state, directory) {
  await loadRules(state, directory);
  const entries = await readdir(join(state.root, directory), { withFileTypes: true });
  const candidates = [];
  for (const entry of entries) {
    if (isHidden(entry.name) && !(entry.name === '.gitignore' && entry.isFile())) continue;
    const path = posix.join(directory, entry.name);
    safeParts(path);
    // Check the directory itself; a trailing slash would also match a rule for its children.
    if (entry.isDirectory()) await mkdir(join(state.scratch, path), { recursive: true });
    candidates.push({ entry, path });
  }
  return candidates;
}

async function walkAdditions(state, directory) {
  const candidates = await skillCandidates(state, directory);
  const ignored = await ignoredPaths(
    candidates.map(({ path }) => path),
    state.excludes,
    state.options,
  );
  for (const { entry, path } of candidates) {
    if (ignored.has(path)) {
      state.automatic?.push(path);
      continue;
    }
    if (++state.count > state.entryLimit) throw new Error(`Managed skill exceeds ${state.entryLimit} entries`);
    await visitAddition(state, path, entry);
  }
}

async function visitAddition(state, path, entry) {
  if (entry.isDirectory()) await walkAdditions(state, path);
  else if (entry.isFile()) await addVisibleFile(state, path);
}

async function addVisibleFile({ root, files }, path) {
  if (files.has(path)) return;
  const info = await trackedFile(root, path);
  if (!info) throw new Error(`Local skill file changed during review: ${path}`);
  files.set(path, info.size);
}

async function loadAncestorRules(state, path) {
  for (let parent = posix.dirname(path); parent !== '.'; parent = posix.dirname(parent)) {
    await loadRules(state, parent);
  }
}

async function keepHistoricalAbsences(state, paths) {
  const rules = paths.filter(isSkillIgnoreFile);
  for (const path of rules) {
    // trackedFile already checked the ancestors, including parents skipped by addition defaults.
    await mkdir(join(state.scratch, posix.dirname(path)), { recursive: true });
    await loadAncestorRules(state, path);
  }
  // Historical deletions use only the skill's rules, not the defaults for new additions.
  const ignored = await ignoredPaths(rules, state.emptyExcludes, state.options);
  for (const path of paths) {
    if (!isSkillIgnoreFile(path) || ignored.has(path)) state.files.set(path, null);
  }
}

async function trackedPaths(root, baseline, historical) {
  const files = new Map();
  const missingHistorical = [];
  for (const path of Object.keys(baseline)) {
    const info = await trackedFile(root, path);
    if (info) files.set(path, info.size);
    if (!info && historical?.has(path)) missingHistorical.push(path);
  }
  return { files, missingHistorical };
}

// The paths to propose with their size. The ones that the rules leave out are added to `automatic`.
export async function scanManagedSkill(root, baseline, historical, env, automatic) {
  const { fileLimit, entryLimit } = SKILL_LIMITS;
  const scratch = await mkdtemp(join(tmpdir(), 'kitia-skill-ignore-'));
  try {
    const options = isolatedGitOptions(scratch, env);
    await exec('git', ['init', '--quiet', '--template='], options);
    const excludes = join(scratch, '.git', 'kitia-excludes');
    await writeFile(excludes, DEFAULT_EXCLUDES);
    const { files, missingHistorical } = await trackedPaths(root, baseline, historical);
    const state = {
      root,
      scratch,
      options,
      excludes,
      emptyExcludes: join(scratch, '.git', 'empty-excludes'),
      fileLimit,
      entryLimit,
      count: 0,
      automatic,
      files,
      loaded: new Set(),
    };
    await walkAdditions(state, '');
    await keepHistoricalAbsences(state, missingHistorical);
    return files;
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

async function withIgnoreRules(root, find) {
  const scratch = await mkdtemp(join(tmpdir(), 'kitia-skill-ignore-'));
  try {
    const options = isolatedGitOptions(scratch);
    await exec('git', ['init', '--quiet', '--template='], options);
    return await find({ root, scratch, options, fileLimit: SKILL_LIMITS.fileLimit, loaded: new Set() });
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

/** Which of these files of a skill its own ignore rules leave out. */
export async function ignoredSkillFiles(root, paths) {
  const directories = new Set(paths.flatMap(ancestorDirectories));
  const rules = [...directories].map((directory) => statIfPresent(join(root, directory, '.gitignore')));
  if (!(await Promise.all(rules)).some((info) => info?.isFile())) return new Set();
  return withIgnoreRules(root, async (state) => {
    for (const directory of directories) await loadRules(state, directory);
    return ignoredPaths(paths, join(state.scratch, '.git', 'empty-excludes'), state.options);
  });
}

function ancestorDirectories(path) {
  const directories = [''];
  for (let parent = posix.dirname(path); parent !== '.'; parent = posix.dirname(parent)) directories.push(parent);
  return directories;
}

async function skillFileDigest(root, path, restoreEntry) {
  const bytes = await readFile(join(root, path));
  const normalized = path === 'SKILL.md' && restoreEntry ? restoreEntry(bytes) : bytes;
  return createHash('sha256').update(normalized).digest('hex');
}

export async function managedSkillHasChanges(root, { baseline, historical }, restoreEntry, env) {
  const paths = await scanManagedSkill(root, baseline, historical, env);
  if (paths.size !== Object.keys(baseline).length) return true;
  for (const [path, size] of paths) {
    if (!Object.hasOwn(baseline, path) || size > SKILL_LIMITS.fileLimit) return true;
    if (size === null) continue;
    if ((await skillFileDigest(root, path, restoreEntry)) !== baseline[path].digest) return true;
  }
  return false;
}
