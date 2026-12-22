import assert from 'node:assert/strict';
import test from 'node:test';

import { discoverCatalogResources, inspectCatalogResource, listCatalogResourceRevisions } from '../index.js';

test('catalog discovery returns filtered resources and preserves unavailable sources separately from empty indexes', async () => {
  const resources = [
    { id: 'skill-a', kind: 'skill', catalog: 'healthy', name: 'Alpha' },
    { id: 'agent-a', kind: 'agent', catalog: 'healthy', name: 'Agent' },
    { id: 'instruction-a', kind: 'instruction', catalog: 'healthy', name: 'Policy' },
    { id: 'plugin-a@market', kind: 'plugin', catalog: 'healthy', name: 'Plugin', client: 'claude' },
  ];
  const catalogIndex = {
    async read() {
      return { resources, unavailable: [{ catalog: 'offline', reason: 'network' }], empty: ['empty'] };
    },
  };

  for (const kind of ['skill', 'agent', 'instruction', 'plugin']) {
    const result = await discoverCatalogResources({ kind }, { catalogIndex });
    assert.deepEqual(
      result.resources.map(({ kind: actual }) => actual),
      [kind],
    );
    assert.deepEqual(result.unavailable, [{ catalog: 'offline', reason: 'network' }]);
    assert.deepEqual(result.empty, ['empty']);
  }
});

test('indexed previews and histories keep all resource kinds pinned and never select a native client', async () => {
  const calls = [];
  const resourceSource = {
    async inspect(resource, ref) {
      calls.push([resource.kind, ref]);
      return { files: [{ path: resource.entry, contents: 'pinned source' }], audit: { complete: true, findings: [] } };
    },
  };
  const resourceHistory = {
    async list(resource, limit) {
      calls.push([resource.kind, limit]);
      return [{ ref: 'a1', versions: ['1.0.0'] }];
    },
  };

  for (const [kind, entry] of [
    ['skill', 'SKILL.md'],
    ['agent', 'agent.md'],
    ['instruction', 'instruction.md'],
    ['plugin', 'plugin.json'],
  ]) {
    const resource = { id: kind, kind, entry, catalog: 'team', ref: 'a1' };
    const inspected = await inspectCatalogResource(resource, { resourceSource });
    const revisions = await listCatalogResourceRevisions(resource, { resourceHistory });
    assert.equal(inspected.files[0].contents, 'pinned source');
    assert.deepEqual(revisions, [{ ref: 'a1', versions: ['1.0.0'] }]);
  }
  assert.deepEqual(calls, [
    ['skill', 'a1'],
    ['skill', 256],
    ['agent', 'a1'],
    ['agent', 256],
    ['instruction', 'a1'],
    ['instruction', 256],
    ['plugin', 'a1'],
    ['plugin', 256],
  ]);
});
