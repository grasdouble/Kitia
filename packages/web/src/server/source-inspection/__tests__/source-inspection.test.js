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
test('installed inspection route resolves project or user roots and returns local audit results', async () => {
  const calls = [];
  const route = createSourceInspectionRoute({
    resourceLookup: {
      async get() {
        return null;
      },
    },
    offerLookup: {
      async get() {
        return null;
      },
    },
    installedResourceLookup: {
      async get(id, scope) {
        calls.push(['lookup', id, scope]);
        return id === 'review' ? { id, kind: 'skill', path: 'skills/review', entry: 'SKILL.md' } : null;
      },
    },
    resolveRoot: (scope) => `/roots/${scope}`,
    sourceInspection: {
      async inspectInstalled(resource, { root, scope }) {
        calls.push(['inspect', resource.id, root, scope]);
        return {
          files: [{ path: 'skills/review/SKILL.md', contents: '# Local copy' }],
          audit: { complete: true, findings: [] },
        };
      },
    },
  });
  const result = await route(new Request('http://localhost/api/source-inspection/installed?id=review&scope=project'));
  assert.equal(result.status, 200);
  assert.equal((await result.json()).files[0].contents, '# Local copy');
  assert.deepEqual(calls, [
    ['lookup', 'review', 'project'],
    ['inspect', 'review', '/roots/project', 'project'],
  ]);
});
