import assert from 'node:assert/strict';
import test from 'node:test';

import { createSourceInspectionRoute } from '../index.js';

test('inspection route serves pinned preview, history and native offer audit without lifecycle operations', async () => {
  const calls = [];
  const route = createSourceInspectionRoute({
    resourceLookup: {
      async get(id) {
        return id === 'skill' ? { id, kind: 'skill', ref: 'a1' } : null;
      },
    },
    offerLookup: {
      async get(id) {
        return { id, kind: 'plugin', packagePath: 'plugins/review', ref: 'a1' };
      },
    },
    sourceInspection: {
      async inspect(resource, ref) {
        calls.push(['inspect', resource.id, ref]);
        return { files: [{ path: 'SKILL.md', contents: 'source' }], audit: { complete: true, findings: [] } };
      },
      async list(resource, limit) {
        calls.push(['list', resource.id, limit]);
        return [{ ref: 'a1', message: 'initial' }];
      },
    },
  });
  const preview = await route(new Request('http://localhost/api/source-inspection?id=skill&ref=b2'));
  assert.equal((await preview.json()).ref, 'b2');
  const history = await route(new Request('http://localhost/api/source-inspection?id=skill&view=history'));
  assert.equal((await history.json())[0].ref, 'a1');
  const offer = await route(new Request('http://localhost/api/source-inspection/plugin-offer?id=plugin'));
  assert.equal((await offer.json()).audit.complete, true);
  assert.deepEqual(calls, [
    ['inspect', 'skill', 'b2'],
    ['list', 'skill', 256],
    ['inspect', 'plugin', 'a1'],
  ]);
});
