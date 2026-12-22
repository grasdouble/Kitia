import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { createCollectionAdapter } from '../index.js';

test('collection export reads the catalog index through the configured index path', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-collection-index-'));
  const indexPath = join(root, 'custom-cache', 'team-index.json');
  const index = { source_ref: 'a'.repeat(40), resources: [] };
  try {
    await mkdir(join(root, 'custom-cache'), { recursive: true });
    await writeFile(indexPath, JSON.stringify(index));
    const adapter = createCollectionAdapter({
      catalogDefinitionsFile: join(root, 'catalogs.json'),
      indexDirectory: join(root, 'default-cache'),
      indexFileFor: () => indexPath,
    });
    assert.deepEqual(await adapter.catalogIndex.read('team'), index);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
