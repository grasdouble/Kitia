import { lstat, readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { posix, resolve } from 'node:path';

import { createInstallationResourceInspector } from '../diagnostics/index.js';

export function resolveInventoryRoot(scope, { cwd = process.cwd(), home = homedir() } = {}) {
  if (scope === 'project') return cwd;
  if (scope === 'user') return home;
  throw new Error(`Unsupported inventory scope: ${scope}`);
}

export function createInventoryDirectory() {
  return {
    async list(path) {
      const entries = await readdir(path, { withFileTypes: true });
      return entries.map((entry) => ({ name: entry.name, isDirectory: entry.isDirectory() }));
    },
  };
}

const artifactLocations = {
  project: [
    { kind: 'skill', directory: '.agents/skills' },
    { kind: 'skill', directory: '.github/skills' },
    { kind: 'skill', directory: '.claude/skills' },
    { kind: 'skill', directory: '.vibe/skills' },
    { kind: 'agent', directory: '.agents/agents' },
    { kind: 'agent', directory: '.github/agents' },
    { kind: 'agent', directory: '.claude/agents' },
    { kind: 'instruction', directory: '.agents/instructions' },
    { kind: 'instruction', directory: '.github/instructions' },
    { kind: 'instruction', directory: '.claude/rules' },
  ],
  user: [
    { kind: 'skill', directory: '.agents/skills' },
    { kind: 'skill', directory: '.copilot/skills' },
    { kind: 'skill', directory: '.claude/skills' },
    { kind: 'skill', directory: '.vibe/skills' },
    { kind: 'agent', directory: '.agents/agents' },
    { kind: 'agent', directory: '.copilot/agents' },
    { kind: 'agent', directory: '.claude/agents' },
  ],
};

function statOrMissing(error) {
  if (error.code === 'ENOENT') return null;
  throw error;
}

async function readStatOrMissing(path) {
  try {
    return await lstat(path);
  } catch (error) {
    return statOrMissing(error);
  }
}

async function checkedDirectoryPath(current, segment) {
  const target = resolve(current, segment);
  const entryStat = await readStatOrMissing(target);
  if (!entryStat) return null;
  if (entryStat.isSymbolicLink() || !entryStat.isDirectory()) {
    throw new Error(`Unsafe inventory path: ${target}`);
  }
  return target;
}

async function safeDirectoryEntries(root, directory) {
  let current = root;
  for (const segment of directory.split('/')) {
    current = await checkedDirectoryPath(current, segment);
    if (!current) return [];
  }
  return readdir(current, { withFileTypes: true });
}

async function safeRegularFile(root, path) {
  const target = resolve(root, path);
  const entryStat = await readStatOrMissing(target);
  if (!entryStat) return false;
  if (entryStat.isSymbolicLink()) throw new Error(`Unsafe inventory path: ${target}`);
  return entryStat.isFile();
}

function unmanagedArtifact(kind, id, paths) {
  return {
    catalog: '-',
    kind,
    id,
    status: 'unmanaged',
    managed: false,
    paths: paths.sort(),
    issues: [],
  };
}

async function collectSkillChild(root, directory, entry) {
  if (!entry.isDirectory() || entry.isSymbolicLink()) return [];
  return collectSkillFiles(root, posix.join(directory, entry.name));
}

async function collectSkillFiles(root, directory) {
  const skillPath = posix.join(directory, 'SKILL.md');
  if (await safeRegularFile(root, skillPath)) return [skillPath];
  const entries = await safeDirectoryEntries(root, directory);
  return (await Promise.all(entries.map((entry) => collectSkillChild(root, directory, entry)))).flat();
}

async function collectMarkdownChild(root, directory, entry) {
  const path = posix.join(directory, entry.name);
  if (entry.isSymbolicLink()) throw new Error(`Unsafe inventory path: ${resolve(root, path)}`);
  if (entry.isDirectory()) return collectMarkdownFiles(root, path);
  return entry.isFile() && entry.name.endsWith('.md') ? [path] : [];
}

async function collectMarkdownFiles(root, directory) {
  const entries = await safeDirectoryEntries(root, directory);
  return (await Promise.all(entries.map((entry) => collectMarkdownChild(root, directory, entry)))).flat();
}

function artifactId(location, path) {
  const remainder = path.slice(`${location.directory}/`.length);
  if (location.kind === 'skill') return remainder.replace(/\/SKILL\.md$/i, '') || null;
  if (!remainder.endsWith('.md')) return null;
  const suffix = location.kind === 'agent' ? /(?:\.agent)?\.md$/ : /(?:\.instructions)?\.md$/;
  return remainder.replace(suffix, '') || null;
}

async function artifactPaths(root, location) {
  return location.kind === 'skill'
    ? collectSkillFiles(root, location.directory)
    : collectMarkdownFiles(root, location.directory);
}

function unmanagedArtifactRecord(location, path, managedPaths) {
  if (managedPaths.has(path)) return null;
  const id = artifactId(location, path);
  return id ? { kind: location.kind, id, path } : null;
}

function groupUnmanagedArtifacts(records) {
  const artifacts = new Map();
  for (const record of records) {
    const key = `${record.kind}:${record.id}`;
    const artifact = artifacts.get(key) ?? { kind: record.kind, id: record.id, paths: [] };
    artifact.paths.push(record.path);
    artifacts.set(key, artifact);
  }
  return [...artifacts.values()].map(({ kind, id, paths }) => unmanagedArtifact(kind, id, paths));
}

async function unmanagedArtifacts(root, managedPaths, scope) {
  const records = await Promise.all(
    artifactLocations[scope].map(async (location) =>
      (await artifactPaths(root, location))
        .map((path) => unmanagedArtifactRecord(location, path, managedPaths))
        .filter(Boolean),
    ),
  );
  return groupUnmanagedArtifacts(records.flat());
}

export function createInstalledInventoryReader({
  rootForScope = (scope) => resolveInventoryRoot(scope),
  includeUnmanaged = true,
} = {}) {
  const installations = createInstallationResourceInspector({ rootForScope });
  return {
    async inspect({ scope, root } = {}) {
      const target = resolve(root ?? rootForScope(scope));
      if (!(await stat(target)).isDirectory()) throw new Error(`Target must be an existing directory: ${target}`);
      const managed = await installations.inspect({ scope, root: target });
      if (!includeUnmanaged) return managed;
      const managedPaths = new Set(managed.flatMap(({ paths }) => paths));
      return [...managed, ...(await unmanagedArtifacts(target, managedPaths, scope))];
    },
  };
}
