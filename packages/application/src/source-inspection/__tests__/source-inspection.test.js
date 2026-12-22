import assert from 'node:assert/strict';
import test from 'node:test';

import { inspectSource, listSourceRevisions, previewPluginOffer } from '../index.js';

test('inspection pins standalone resources and requests bounded first-parent history without client access', async () => {
  const calls = [];
  const sourceInspection = {
    async inspect(resource, ref) {
      calls.push(['inspect', resource.id, ref]);
      return { files: [{ path: resource.entry, contents: 'pinned' }], audit: { complete: true, findings: [] } };
    },
    async list(resource, limit) {
      calls.push(['list', resource.id, limit]);
      return [{ ref: resource.ref, message: 'pinned commit' }];
    },
  };
  const resource = { id: 'skill', kind: 'skill', ref: 'a1', entry: 'SKILL.md' };
  assert.deepEqual(await inspectSource(resource, { sourceInspection }), {
    resource,
    ref: 'a1',
    files: [{ path: 'SKILL.md', contents: 'pinned' }],
    audit: { complete: true, findings: [] },
  });
  assert.deepEqual(await listSourceRevisions(resource, { sourceInspection }), [
    { ref: 'a1', message: 'pinned commit' },
  ]);
  assert.deepEqual(calls, [
    ['inspect', 'skill', 'a1'],
    ['list', 'skill', 256],
  ]);
});

test('native marketplace offer preview rejects unpinned and unsupported declarations without client selection', async () => {
  let calls = 0;
  const sourceInspection = {
    async inspect(resource, ref) {
      calls += 1;
      return {
        files: [{ path: resource.packagePath, contents: 'package' }],
        audit: { complete: true, findings: [] },
        ref,
      };
    },
  };
  const offer = {
    id: 'plugin@client',
    kind: 'plugin',
    url: 'https://github.com/acme/plugins.git',
    gitSubdir: 'review',
    ref: 'a'.repeat(40),
  };
  const preview = await previewPluginOffer(offer, { sourceInspection });
  assert.equal(preview.audit.complete, true);
  assert.equal(calls, 1);
  const rejected = await previewPluginOffer({ ...offer, ref: 'main' }, { sourceInspection });
  assert.equal(rejected.audit.findings[0].code, 'unverifiable-source');
  assert.equal(calls, 1);
  const rootOffer = { id: 'root@client', kind: 'plugin', url: 'https://github.com/acme/repo.git', ref: 'b'.repeat(40) };
  assert.equal((await previewPluginOffer(rootOffer, { sourceInspection })).audit.complete, true);
  assert.equal(calls, 2);
});
