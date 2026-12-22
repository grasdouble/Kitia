import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import * as adapters from '../../catalog-management/index.js';

test('one Node adapter persists definitions and delegates index refresh by source', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'kitia-catalog-management-'));
  try {
    const calls = [];
    const ports = adapters.createCatalogManagementAdapter({
      filePath: join(directory, 'config', 'sources.json'),
      async refreshIndex(definition) {
        calls.push(definition.id);
        return { added: 1, updated: 2, removed: 3 };
      },
      async readStatus(definition) {
        return { freshness: 'stale', resourceCount: definition.id === 'team' ? 4 : 0 };
      },
    });
    await ports.catalogDefinitions.add({ id: 'team', name: 'Team', url: 'https://example.test/team' });
    await ports.catalogDefinitions.edit('team', { name: 'Team Tools' });
    assert.deepEqual(await ports.catalogDefinitions.list(), [
      { id: 'team', name: 'Team Tools', url: 'https://example.test/team' },
    ]);
    assert.deepEqual(await ports.catalogIndex.refresh('team'), { added: 1, updated: 2, removed: 3 });
    assert.deepEqual(await ports.catalogIndex.status('team'), { freshness: 'stale', resourceCount: 4 });
    await ports.catalogDefinitions.remove('team');
    assert.deepEqual(await ports.catalogDefinitions.list(), []);
    assert.deepEqual(calls, ['team']);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
