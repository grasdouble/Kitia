import { parse } from 'yaml';

import { readInstalledEntryHeader } from '../source-inspection/local-files.js';

const frontmatter = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)^---[ \t]*\r?$/m;

async function descriptionForPath(root, path) {
  try {
    const text = await readInstalledEntryHeader(root, path);
    const match = frontmatter.exec(text);
    if (match?.index !== 0) return undefined;
    const description = parse(match[1])?.description;
    return typeof description === 'string' ? description.trim() || undefined : undefined;
  } catch {
    // Optional presentation metadata must not hide an installed resource.
    return undefined;
  }
}

export async function readLocalDescription(root, paths) {
  for (const path of paths) {
    const description = await descriptionForPath(root, path);
    if (description) return description;
  }
}
