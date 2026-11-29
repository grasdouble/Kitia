import assert from 'node:assert/strict';
import { stat } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';

for (const [filename, width, height, maxBytes] of [
  ['catalog-browser-termless.webp', 1036, 788, 96_673],
  ['workspace-inventory-termless.webp', 1036, 788, 100_978],
  ['local-web-catalog.webp', 1280, 900, 100_000],
]) {
  test(`${filename} is a valid optimized website screenshot`, async () => {
    const path = fileURLToPath(new URL(`../assets/${filename}`, import.meta.url));
    const [buffer, metadata, file] = await Promise.all([sharp(path).toBuffer(), sharp(path).metadata(), stat(path)]);

    assert.equal(metadata.format, 'webp');
    assert.equal(metadata.width, width);
    assert.equal(metadata.height, height);
    assert.equal(buffer.toString('ascii', 0, 4), 'RIFF');
    assert.equal(buffer.toString('ascii', 8, 12), 'WEBP');
    assert.ok(file.size < maxBytes, `WebP should be smaller than ${maxBytes} bytes`);
  });
}
