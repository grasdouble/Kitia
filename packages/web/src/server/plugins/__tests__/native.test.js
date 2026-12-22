import assert from 'node:assert/strict';
import test from 'node:test';

import { createNativePluginRoute } from '../native.js';

const digest = 'd'.repeat(64);
const approval = { digest, command: 'claude plugin install review@team' };

function routeFor(marketplaceClients, extra = {}) {
  return createNativePluginRoute({ marketplaceClients, ...extra });
}

test('native plugin HTTP handler exposes scoped inventory and grouped workspace catalog packages', async () => {
  const marketplaceClients = {
    claude: {
      async listPlugins() {
        return [{ client: 'claude', id: 'review@team', marketplace: 'team', scope: 'project', installed: true }];
      },
      async listMarketplaces() {
        return [];
      },
    },
  };
  const route = routeFor(marketplaceClients, {
    workspace: {
      catalogIndex: {
        async read() {
          return {
            resources: [
              {
                kind: 'plugin',
                id: 'review@claude',
                name: 'Review',
                client: 'claude',
                catalog: 'team',
                repository: 'https://github.com/acme/plugins',
                ref: 'a'.repeat(40),
                packagePath: 'plugins/review',
              },
              {
                kind: 'plugin',
                id: 'review@copilot',
                name: 'Review',
                client: 'copilot',
                catalog: 'team',
                repository: 'https://github.com/acme/plugins',
                ref: 'a'.repeat(40),
                packagePath: 'plugins/review',
              },
            ],
            unavailable: [],
            empty: [],
          };
        },
      },
    },
  });
  const inventory = await route(new Request('http://kitia.local/api/plugins/native'));
  assert.equal(inventory.status, 200);
  assert.equal((await inventory.json()).plugins[0].scope, 'project');
  const catalog = await route(new Request('http://kitia.local/api/plugins/native/catalog'));
  const result = await catalog.json();
  assert.equal(result.pluginGroups.length, 1);
  assert.deepEqual(
    result.pluginGroups[0].offers.map(({ client, sourceRepository, sourceRef }) => [
      client,
      sourceRepository,
      sourceRef,
    ]),
    [
      ['claude', 'https://github.com/acme/plugins', 'a'.repeat(40)],
      ['copilot', 'https://github.com/acme/plugins', 'a'.repeat(40)],
    ],
  );
});

test('native plugin HTTP mutations require consent and return exact approval challenges before retry', async () => {
  const calls = [];
  const route = routeFor({
    claude: {
      async installPlugin(...args) {
        calls.push(args);
        return args.at(-1) === digest ? { ok: true, message: 'installed' } : { ok: false, approval };
      },
    },
  });
  const withoutConsent = await route(
    new Request('http://kitia.local/api/plugins/native', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ operation: 'install', client: 'claude', id: 'review@team', scope: 'user' }),
    }),
  );
  assert.equal(withoutConsent.status, 400);
  assert.deepEqual(calls, []);

  const request = { operation: 'install', client: 'claude', id: 'review@team', scope: 'user', consent: true };
  const challenge = await route(
    new Request('http://kitia.local/api/plugins/native', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    }),
  );
  assert.equal(challenge.status, 409);
  assert.deepEqual(await challenge.json(), { approvalRequired: approval });
  assert.deepEqual(calls, [['review@team', 'user', undefined]]);

  const completed = await route(
    new Request('http://kitia.local/api/plugins/native', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...request, approval }),
    }),
  );
  assert.deepEqual(await completed.json(), { result: { ok: true, message: 'installed' } });
  assert.deepEqual(calls, [
    ['review@team', 'user', undefined],
    ['review@team', 'user', undefined],
    ['review@team', 'user', undefined, digest],
  ]);
});

test('catalog package lifecycle prepares selected offers from the workspace before explicit application', async () => {
  const calls = [];
  const resource = {
    kind: 'plugin',
    id: 'review@claude',
    name: 'Review',
    client: 'claude',
    catalog: 'team',
    repository: 'https://github.com/acme/plugins',
    ref: 'e'.repeat(40),
    packagePath: 'plugins/review',
  };
  const route = routeFor(
    {
      claude: {
        async installPlugin(...args) {
          calls.push(args);
          return 'installed';
        },
      },
    },
    {
      workspace: {
        catalogIndex: {
          async read() {
            return { resources: [resource], unavailable: [], empty: [] };
          },
        },
      },
      sourceInspection: {
        async inspect(offer, ref) {
          assert.equal(offer.id, resource.id);
          assert.equal(ref, resource.ref);
          return { audit: { complete: true, findings: [] } };
        },
      },
    },
  );
  const response = await route(
    new Request('http://kitia.local/api/plugins/native', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'catalog',
        operation: 'install',
        consent: true,
        group: { id: resource.id, name: 'Review', offers: [resource] },
        targets: [{ client: 'claude', id: resource.id, scope: 'user' }],
      }),
    }),
  );
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.result[0].ok, true);
  assert.deepEqual(calls, [[resource.id, 'user', resource.repository]]);
});
