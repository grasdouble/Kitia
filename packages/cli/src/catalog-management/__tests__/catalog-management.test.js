import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { addCatalogFromPreset, importCatalogConfiguration } from '@grasdouble/kitia-application/catalog-management';

import { createCommandContext } from '../../command-line/context.js';

test('a refused preset or import leaves the CLI registry file unchanged', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-cli-registry-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const file = join(root, 'catalogSources.json');
  const source = { name: 'Mine', repository: 'https://github.com/anthropics/skills', mode: 'basic', entries: [] };
  await writeFile(file, JSON.stringify({ catalog_version: 1, sources: [source] }));
  const ctx = createCommandContext({ cwd: root, home: root, configDir: root });
  const before = await readFile(file, 'utf8');

  await assert.rejects(addCatalogFromPreset('anthropics', ctx), /already registered/);
  const sources = [
    { name: 'Valid', repository: 'https://github.com/acme/valid' },
    { name: 'Invalid', repository: 'notaurl' },
  ];
  await assert.rejects(importCatalogConfiguration({ catalog_version: 1, sources }, ctx), /HTTPS GitHub URL/);
  assert.equal(await readFile(file, 'utf8'), before);
});
