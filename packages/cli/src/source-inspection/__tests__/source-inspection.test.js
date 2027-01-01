import assert from 'node:assert/strict';
import test from 'node:test';

import { runSourceInspectionCommand } from '../../source-inspection/index.js';

test('CLI source inspection uses indexed catalog source and returns preview with revision history', async () => {
  const calls = [];
  const sourceInspection = {
    async inspect(resource, ref) {
      calls.push(['inspect', resource.id, ref]);
      return { files: [{ path: resource.entry, contents: 'source' }], audit: { complete: true, findings: [] } };
    },
    async list(resource, limit) {
      calls.push(['list', resource.id, limit]);
      return [{ ref: resource.ref, message: 'initial' }];
    },
  };
  const resource = { id: 'skill', kind: 'skill', ref: 'a1', path: 'skills/review', entry: 'SKILL.md' };
  const result = await runSourceInspectionCommand(resource, { sourceInspection });
  assert.equal(result.files[0].contents, 'source');
  assert.deepEqual(result.revisions, [{ ref: 'a1', message: 'initial' }]);
  assert.deepEqual(calls, [
    ['inspect', 'skill', 'a1'],
    ['list', 'skill', 256],
  ]);
  const nativeOffer = {
    id: 'native',
    kind: 'plugin',
    url: 'https://github.com/acme/plugins.git',
    gitSubdir: 'review',
    ref: 'a'.repeat(40),
  };
  const rejected = await runSourceInspectionCommand(nativeOffer, { sourceInspection });
  assert.equal(rejected.audit.findings[0].code, 'unverifiable-source');
  assert.deepEqual(calls, [
    ['inspect', 'skill', 'a1'],
    ['list', 'skill', 256],
  ]);
});
