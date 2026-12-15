import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { installedSkillFiles, recordSourceInstallation, verifiedInstalledSkillTree } from '../inventory/inventory.js';
import { isJsonObject } from '../resources/json.js';
import { CatalogError } from '../resources/model.js';
import { targetPath } from './files.js';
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
  if (
    !isJsonObject(value) ||
    typeof value.sha !== 'string' ||
    !GIT_ID.test(value.sha) ||
    (expectedTree && expectedTree !== value.sha.toLowerCase()) ||
    value.truncated !== false ||
    !Array.isArray(value.tree)
  )
    return;

  const files = new Map<string, { executable: boolean; sha: string }>();
  for (const entry of value.tree) {
    if (!isJsonObject(entry)) return;
    if (entry.type !== 'blob' || (entry.mode !== '100755' && entry.mode !== '100644')) continue;
    if (
      typeof entry.path !== 'string' ||
      typeof entry.sha !== 'string' ||
      !GIT_ID.test(entry.sha) ||
      files.has(entry.path)
    )
      return;
    files.set(entry.path, { executable: entry.mode === '100755', sha: entry.sha.toLowerCase() });
  }
  if (files.has('SKILL.md')) return files;
}

function sameFileState(expected: fs.Stats | undefined, current: fs.Stats): boolean {
  return (
    !!expected &&
    expected.ino === current.ino &&
    expected.dev === current.dev &&
    expected.mode === current.mode &&
    expected.size === current.size &&
    expected.ctimeMs === current.ctimeMs &&
    expected.mtimeMs === current.mtimeMs
  );
}

function restoreMode(target: string, file: string, stat: fs.Stats, executable: boolean, blob: string | undefined) {
  if (Boolean(stat.mode & 0o111) === executable) return;
  const fd = fs.openSync(
    targetPath(target, file),
    fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK,
  );
  try {
    const current = fs.fstatSync(fd);
    if (!current.isFile() || current.nlink !== 1 || !sameFileState(stat, current))
      throw new CatalogError(`Refusing to change permissions on a linked or replaced skill file: ${file}`);
    if (blob) {
      const content = fs.readFileSync(fd);
      const actual = createHash('sha1').update(`blob ${content.length}\0`).update(content).digest('hex');
      if (actual !== blob)
        throw new CatalogError(`Refusing to change permissions on a skill file that differs from its source: ${file}`);
    }
    const permissions = current.mode & 0o777;
    fs.fchmodSync(fd, executable ? permissions | ((permissions & 0o444) >> 2) : permissions & ~0o111);
  } finally {
    fs.closeSync(fd);
  }
}

export function* finalizeSourceSkill(
  resource: SourceSkillResource,
  target: string,
  skillPath: string,
  followsUpstream: boolean,
): Generator<string[], void, number | GhSkillResult> {
  if (process.platform === 'win32') {
    recordSourceInstallation(resource, target, skillPath, { followsUpstream });
    return;
  }
  const installedTree = verifiedInstalledSkillTree(resource, target, skillPath, followsUpstream);
  const invalidTree = () =>
    new CatalogError(
      `Could not verify the installed Git tree for ${resource.id} at ${skillPath}. Its inventory was not updated. Check GitHub access and reinstall the skill before editing it.`,
      'GH_SKILL_TREE_FAILED',
    );
  const repository = resource.source_repository.split('/');
  if (
    repository.length !== 2 ||
    repository.some((part) => !/^(?!\.{1,2}$)[\w.-]+$/.test(part)) ||
    (!followsUpstream && !GIT_ID.test(resource.source_ref))
  ) {
    throw invalidTree();
  }
  const directory = path.posix.dirname(skillPath);
  // Do not fingerprint edits made while waiting for GitHub as part of the installed baseline.
  const previous = installedSkillFiles(target, directory);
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
  const modes = readTree(result, installedTree);
  if (!modes) throw invalidTree();
  const prefix = `${directory}/`;
  recordSourceInstallation(resource, target, skillPath, {
    followsUpstream,
    beforeFingerprint(files, currentTree) {
      let changed = installedTree !== currentTree || previous.size !== files.size;
      for (const [file, stat] of files) {
        if (changed) break;
        changed = !sameFileState(previous.get(file), stat);
      }
      if (changed) {
        throw new CatalogError(
          `Skill changed while verifying its Git tree: ${skillPath}. Review it before retrying.`,
          'STALE_SOURCE',
        );
      }
      for (const [file, stat] of files) {
        const source = modes.get(file.slice(prefix.length));
        // gh injects provenance into SKILL.md, so its installed bytes differ from the original blob.
        if (source) restoreMode(target, file, stat, source.executable, file === skillPath ? undefined : source.sha);
      }
    },
  });
}
