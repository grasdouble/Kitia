import { readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { posix, resolve } from 'node:path';

import { isClientInternalDirectory } from '@grasdouble/kitia-domain/inventory';

import { createInstallationResourceInspector } from '../diagnostics/index.js';
import { diskPath, managedPath, statOrMissing } from '../installations/paths.js';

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

// Only the type of what a link leads to is read: nothing behind it is.
async function isDirectoryOrLinkToOne(target, entry) {
  if (!entry.isSymbolicLink()) return entry.isDirectory();
  const info = await stat(resolve(target, entry.name)).catch(() => null);
  return Boolean(info?.isDirectory());
}

async function isClientInternalEntry(target, directory, entry) {
  return isClientInternalDirectory(posix.join(directory, entry.name)) && isDirectoryOrLinkToOne(target, entry);
}

async function directoryEntries(root, directory, linkedDirectory) {
  const target = await managedPath(root, directory, { linkedDirectory });
  if (!(await statOrMissing(target))) return [];
  const entries = await readdir(target, { withFileTypes: true });
  const internal = await Promise.all(entries.map((entry) => isClientInternalEntry(target, directory, entry)));
  return entries.filter((_entry, index) => !internal[index]);
}

async function isRegularFile(root, path) {
  const target = await managedPath(root, path);
  return Boolean((await statOrMissing(target))?.isFile());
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
  if (await isRegularFile(root, skillPath)) return [skillPath];
  const entries = await directoryEntries(root, directory, false);
  return (await Promise.all(entries.map((entry) => collectSkillChild(root, directory, entry)))).flat();
}

// A file in the directory of every skill is not a skill.
async function collectSkills(root, directory) {
  const entries = await directoryEntries(root, directory, true);
  return (await Promise.all(entries.map((entry) => collectSkillChild(root, directory, entry)))).flat();
}

async function collectMarkdownChild(root, directory, entry) {
  const path = posix.join(directory, entry.name);
  if (entry.isSymbolicLink()) throw new Error(`Unsafe inventory path: ${resolve(root, path)}`);
  if (entry.isDirectory()) return collectMarkdownFiles(root, path);
  return entry.isFile() && entry.name.endsWith('.md') ? [path] : [];
}

async function collectMarkdownFiles(root, directory) {
  const entries = await directoryEntries(root, directory, true);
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
    ? collectSkills(root, location.directory)
    : collectMarkdownFiles(root, location.directory);
}

// Two paths can be the same file when a client directory is a link to another one, or when the disk ignores the case.
async function realPaths(root, resources) {
  const paths = resources.flatMap((resource) => resource.paths);
  return new Set(await Promise.all(paths.map((path) => diskPath(root, path))));
}

async function artifactRecord(root, location, path) {
  const id = artifactId(location, path);
  return id ? { kind: location.kind, id, path, realPath: await diskPath(root, path) } : null;
}

// A file that is reached by two paths is listed once.
function withoutKnownFiles(records, knownPaths) {
  const known = new Set(knownPaths);
  return records.filter((record) => {
    if (!record || known.has(record.realPath)) return false;
    known.add(record.realPath);
    return true;
  });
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
    artifactLocations[scope].map(async (location) => {
      const paths = await artifactPaths(root, location);
      return Promise.all(paths.map((path) => artifactRecord(root, location, path)));
    }),
  );
  return groupUnmanagedArtifacts(withoutKnownFiles(records.flat(), managedPaths));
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
      return [...managed, ...(await unmanagedArtifacts(target, await realPaths(target, managed), scope))];
    },
  };
}
