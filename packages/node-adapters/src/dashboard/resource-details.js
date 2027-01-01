import { readFrontmatter } from '../catalogs/frontmatter.js';
import { readInstalledEntryHeader } from '../source-inspection/local-files.js';

async function descriptionForPath(root, path) {
  try {
    const text = await readInstalledEntryHeader(root, path);
    const description = readFrontmatter(text.replace(/^\uFEFF/, ''), path).get('description');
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
