import { isJsonObject } from '../resources/json.js';

export type SkillTreeBlob = { sha: string; mode: '100644' | '100755' };

export function parseSkillTree(value: unknown, expectedTree?: string) {
  const gitId = /^[a-f0-9]{40}$/i;
  if (
    !isJsonObject(value) ||
    typeof value.sha !== 'string' ||
    !gitId.test(value.sha) ||
    (expectedTree && expectedTree !== value.sha.toLowerCase()) ||
    value.truncated !== false ||
    !Array.isArray(value.tree)
  )
    return;

  const files = new Map<string, SkillTreeBlob>();
  for (const entry of value.tree) {
    if (!isJsonObject(entry)) return;
    if (entry.type !== 'blob' || (entry.mode !== '100755' && entry.mode !== '100644')) continue;
    if (
      typeof entry.path !== 'string' ||
      typeof entry.sha !== 'string' ||
      !gitId.test(entry.sha) ||
      files.has(entry.path)
    )
      return;
    if (
      /[\\:\x00-\x1f\x7f-\x9f]/.test(entry.path) ||
      entry.path.split('/').some((part) => !part || part === '.' || part === '..' || part.toLowerCase() === '.git')
    )
      continue;
    files.set(entry.path, { mode: entry.mode, sha: entry.sha.toLowerCase() });
  }
  if (files.has('SKILL.md')) return { sha: value.sha.toLowerCase(), files };
}
