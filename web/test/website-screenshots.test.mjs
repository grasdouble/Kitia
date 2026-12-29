import assert from 'node:assert/strict';
import { readdir, stat } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';

const assets = fileURLToPath(new URL('../assets/', import.meta.url));

test('the screenshots have the size that the pages give them, and stay light', async () => {
  const files = (await readdir(assets)).sort();
  assert.deepEqual(files, ['local-web.webp', 'terminal-add.webp', 'terminal-inventory.webp']);
  for (const file of files) {
    const { format, width, height } = await sharp(assets + file).metadata();
    assert.deepEqual([file, format, width, height], [file, 'webp', 1200, 940]);
    assert.ok((await stat(assets + file)).size < 100_000, file);
  }
});
