import assert from 'node:assert/strict';
import test from 'node:test';

import { inspectSource, listSourceRevisions, previewPluginOffer } from '../index.js';
import * as sourceInspectionUseCases from '../index.js';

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

test('standalone CLI history requests older commits without increasing the native package history limit', async () => {
  const history = Array.from({ length: 510 }, (_, index) => ({
    sha: `revision-${index}`,
    subject: `revision ${index}`,
  }));
  const sourceInspection = {
    listStandalone: async (_, limit) => history.slice(0, limit),
    listPluginRevisions: async (_, limit) => history.slice(0, limit),
  };
  const standalone = await sourceInspectionUseCases.listStandaloneSourceVersions(
    { kind: 'skill' },
    { sourceInspection },
  );
  const native = await sourceInspectionUseCases.listPluginSourceRevisions({ kind: 'plugin' }, { sourceInspection });
  assert.equal(standalone.at(-1).subject, 'revision 499');
  assert.equal(native.at(-1).subject, 'revision 255');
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

test('native marketplace preview keeps the exact client and offer identity while delegating verification', async () => {
  const market = { client: 'claude', registrationId: 'claude-team', name: 'team', source: 'acme/market' };
  const plugin = { client: 'claude', id: 'review@team', marketplace: 'team', installed: false };
  const offer = { market, plugin };
  const ref = 'a'.repeat(40);
  const sourceInspection = {
    async inspectMarketplaceOffer(selected) {
      assert.equal(selected, offer);
      return {
        offer: { market, plugin },
        ref,
        files: [{ path: 'plugins/review/plugin.json', contents: '{"name":"review"}' }],
        audit: { complete: true, findings: [] },
        issues: [],
      };
    },
  };

  const preview = await previewPluginOffer(offer, { sourceInspection });

  assert.equal(preview.offer.client, 'claude');
  assert.equal(preview.offer.id, 'review@team');
  assert.equal(preview.market.registrationId, 'claude-team');
  assert.equal(preview.ref, ref);
  assert.equal(preview.audit.complete, true);
  assert.equal(preview.files[0].path, 'plugins/review/plugin.json');
});

test('native marketplace preview without a provenance port is explicitly unverifiable', async () => {
  const offer = {
    market: { client: 'copilot', registrationId: 'copilot-team', name: 'team', source: 'acme/market' },
    plugin: { client: 'copilot', id: 'review@team', marketplace: 'team', installed: false },
  };

  const preview = await previewPluginOffer(offer, { sourceInspection: { inspect() {} } });

  assert.equal(preview.audit.complete, false);
  assert.equal(preview.audit.findings[0].code, 'unverifiable-source');
  assert.equal(preview.offer.id, offer.plugin.id);
});

test('installed inspection applies artifact and scope rules before reading the local copy', async () => {
  const calls = [];
  const resource = { id: 'review', kind: 'skill', path: 'skills/review', entry: 'SKILL.md' };
  const ports = {
    sourceInspection: {
      async inspectInstalled(target, request) {
        calls.push([target.id, request.scope, request.root]);
        return {
          files: [{ path: 'skills/review/SKILL.md', contents: '# Local copy' }],
          audit: { complete: true, findings: [] },
        };
      },
    },
  };
  const result = await sourceInspectionUseCases.inspectInstalledResource(resource, {
    scope: 'user',
    root: '/home/user',
    ...ports,
  });
  assert.equal(result.scope, 'user');
  assert.equal(result.files[0].contents, '# Local copy');
  await sourceInspectionUseCases.inspectInstalledResource(
    { ...resource, kind: 'agent' },
    { scope: 'project', root: '/workspace', ...ports },
  );
  await sourceInspectionUseCases.inspectInstalledResource(
    { ...resource, kind: 'instruction' },
    { scope: 'project', root: '/workspace', ...ports },
  );
  await assert.rejects(
    sourceInspectionUseCases.inspectInstalledResource(
      { ...resource, kind: 'instruction' },
      { scope: 'user', root: '/home/user', ...ports },
    ),
    /Unsupported installed inspection scope/,
  );
  await assert.rejects(
    sourceInspectionUseCases.inspectInstalledResource(
      { ...resource, kind: 'plugin' },
      { scope: 'project', root: '/workspace', ...ports },
    ),
    /Unsupported installed inspection kind/,
  );
  assert.deepEqual(calls, [
    ['review', 'user', '/home/user'],
    ['review', 'project', '/workspace'],
    ['review', 'project', '/workspace'],
  ]);
});
