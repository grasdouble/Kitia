import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { parseSkillTree } from '../catalogs/skill-tree.js';
import {
  readInstallState,
  recordSourceInstallation,
  sourceCatalogName,
  sourceSkillRecord,
  verifiedInstalledSkillTree,
} from '../inventory/inventory.js';
import { LOCK_PATH, type FileFingerprint } from '../inventory/model.js';
import { CatalogError } from '../resources/model.js';
import { fileFingerprint, installedFingerprint, sameFingerprint, targetPath } from './files.js';
import type { GhSkillResult, SourceSkillResource } from './gh-skill.js';

const GIT_ID = /^[a-f0-9]{40}$/i;

function readTree(result: number | GhSkillResult, expectedTree: string | undefined) {
  if (typeof result === 'number' || result.status !== 0) return;
  let value: unknown;
  try {
    value = JSON.parse(result.stdout?.toString() ?? '');
  } catch {
    return;
  }
  return parseSkillTree(value, expectedTree);
}

function sameFileState(expected: fs.Stats, current: fs.Stats): boolean {
  return (
    expected.ino === current.ino &&
    expected.dev === current.dev &&
    expected.mode === current.mode &&
    expected.nlink === current.nlink &&
    expected.size === current.size &&
    expected.ctimeMs === current.ctimeMs &&
    expected.mtimeMs === current.mtimeMs
  );
}

function openFile(target: string, file: string) {
  return fs.openSync(
    targetPath(target, file),
    fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK,
  );
}

function restoreMode(target: string, file: string, expected: fs.Stats, executable: boolean) {
  const fd = openFile(target, file);
  try {
    const current = fs.fstatSync(fd);
    if (current.nlink !== 1 || !sameFileState(expected, current))
      throw new CatalogError(`Refusing to change permissions on a linked or replaced skill file: ${file}`);
    const permissions = current.mode & 0o777;
    fs.fchmodSync(fd, executable ? permissions | ((permissions & 0o444) >> 2) : permissions & ~0o111);
    return fs.fstatSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

export function* finalizeSourceSkill(
  resource: SourceSkillResource,
  target: string,
  skillPath: string,
  followsUpstream: boolean,
  reconcile = false,
): Generator<string[], void, number | GhSkillResult> {
  target = fs.realpathSync(target);
  const inventory = installedFingerprint(target, LOCK_PATH);
  const record = sourceSkillRecord(
    readInstallState(target, { inspectInstalledPaths: false }),
    sourceCatalogName(resource),
    resource.id,
  );
  if (reconcile && record?.verified_skill_copies?.includes(skillPath)) return;

  const invalidTree = () =>
    new CatalogError(
      `Could not verify the installed Git tree for ${resource.id} at ${skillPath}. Its inventory was not updated. Check GitHub access, back up any edits, and reinstall the skill.`,
      'GH_SKILL_TREE_FAILED',
    );
  const stale = (file: string, reason: string) =>
    new CatalogError(
      `Skill ${reason}: ${file}. Its inventory was not updated. Back up any edits and reinstall the skill.`,
      'STALE_SOURCE',
    );
  const entryStat = fs.lstatSync(targetPath(target, skillPath), { throwIfNoEntry: false });
  if (!entryStat) throw stale(skillPath, 'entry file is missing');
  const installedTree = verifiedInstalledSkillTree(resource, target, skillPath, followsUpstream);
  const repository = resource.source_repository.split('/');
  const recordedTree = record?.installed_skill_trees?.[skillPath];
  if (
    repository.length !== 2 ||
    repository.some((part) => !/^(?!\.{1,2}$)[\w.-]+$/.test(part)) ||
    (!followsUpstream && !GIT_ID.test(resource.source_ref)) ||
    (reconcile &&
      (followsUpstream
        ? (recordedTree ?? record?.checked_catalog_trees?.[skillPath]) !== installedTree
        : recordedTree
          ? Boolean(installedTree && installedTree !== recordedTree)
          : record?.source_ref?.toLowerCase() !== resource.source_ref.toLowerCase()))
  ) {
    throw invalidTree();
  }
  const directory = path.posix.dirname(skillPath);
  const treeish = followsUpstream ? installedTree! : `${resource.source_ref}:${resource.source_path}`;
  let result: number | GhSkillResult;
  try {
    result = yield [
      'api',
      '--hostname',
      'github.com',
      `repos/${resource.source_repository}/git/trees/${encodeURIComponent(treeish)}?recursive=1`,
    ];
  } catch {
    throw invalidTree();
  }
  const tree = readTree(result, installedTree ?? (reconcile ? recordedTree : undefined));
  if (!tree) throw invalidTree();
  const payload = new Map<string, FileFingerprint>();
  const stats = new Map<string, fs.Stats>();
  const repairs: string[] = [];
  for (const [relative, source] of tree.files) {
    const file = `${directory}/${relative}`;
    let fd;
    try {
      fd = openFile(target, file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw stale(file, 'file is missing');
      throw error;
    }
    try {
      const stat = fs.fstatSync(fd);
      if (!stat.isFile()) throw new CatalogError(`Installed source skill is not a regular file: ${file}`);
      if (file === skillPath && !sameFileState(entryStat, stat)) throw stale(file, 'changed during verification');
      const content = fs.readFileSync(fd);
      // gh injects provenance into SKILL.md, so its installed bytes differ from the original blob.
      if (
        file !== skillPath &&
        createHash('sha1').update(`blob ${content.length}\0`).update(content).digest('hex') !== source.sha
      )
        throw stale(file, 'file differs from its source');
      const executable = Boolean(stat.mode & 0o111);
      const fingerprint = fileFingerprint(
        content,
        process.platform === 'win32' ? executable : source.mode === '100755',
      );
      if (
        reconcile &&
        ((file === skillPath && !sameFingerprint(fingerprint, record?.files[skillPath] ?? null)) ||
          fingerprint.executable !== executable)
      )
        throw stale(file, 'file differs from its recorded installation or source mode');
      if (fingerprint.executable !== executable) repairs.push(file);
      stats.set(file, stat);
      payload.set(file, fingerprint);
    } finally {
      fs.closeSync(fd);
    }
  }
  for (const file of repairs)
    stats.set(file, restoreMode(target, file, stats.get(file)!, payload.get(file)!.executable));
  for (const [file, stat] of stats) {
    const current = fs.lstatSync(targetPath(target, file), { throwIfNoEntry: false });
    if (!current || !sameFileState(stat, current)) throw stale(file, 'changed during verification');
  }
  recordSourceInstallation(resource, target, skillPath, payload, {
    followsUpstream,
    installedTree: tree.sha,
    inventory,
    reconcile,
  });
}
