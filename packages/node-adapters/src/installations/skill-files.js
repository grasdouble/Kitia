import { posix } from 'node:path';

import { ignoredSkillFiles } from '../contributions/skill-paths.js';
import { managedPath } from './paths.js';

const entryName = 'SKILL.md';

/** The directories of a skill under the root, each with the recorded files it holds. */
function copiesOf(id, files) {
  const copies = new Map();
  for (const path of Object.keys(files)) {
    const marker = `/skills/${id}/`;
    const end = path.indexOf(marker) + marker.length;
    const directory = path.slice(0, end - 1);
    copies.set(directory, [...(copies.get(directory) ?? []), path.slice(end)]);
  }
  return copies;
}

const isHidden = (path) => path.split('/').some((part) => part.startsWith('.'));

async function excludedFiles(root, directory, paths) {
  const visible = paths.filter((path) => !isHidden(path));
  // The entry alone needs no rules.
  if (visible.every((path) => path === entryName)) return new Set(paths.filter(isHidden));
  const ignored = await ignoredSkillFiles(await managedPath(root, directory), visible);
  return new Set(paths.filter((path) => path !== entryName && (isHidden(path) || ignored.has(path))));
}

/**
 * The files of a record that an installation wrote. Older versions of Kitia recorded every file they found next to a
 * skill, also the user's own: in a copy they did not verify, hidden and ignored ones are not the skill's.
 */
export async function ownedSkillFiles(root, id, { files, verified_skill_copies: verified = [] }) {
  if (!Object.keys(files).some((path) => path.includes(`/skills/${id}/`))) return files;
  const owned = { ...files };
  for (const [directory, paths] of copiesOf(id, files)) {
    if (verified.includes(posix.join(directory, entryName))) continue;
    for (const path of await excludedFiles(root, directory, paths)) delete owned[`${directory}/${path}`];
  }
  return owned;
}
