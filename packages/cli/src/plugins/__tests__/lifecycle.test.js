import assert from 'node:assert/strict';
import test from 'node:test';

import { runNativePluginLifecycleCommand } from '../lifecycle.js';

const resource = {
  catalog: 'trusted',
  kind: 'plugin',
  id: 'review@copilot',
  client: 'copilot',
  sourceRepository: 'https://github.com/acme/plugins',
  sourceRef: 'a'.repeat(40),
  path: 'plugins/review',
  entry: 'plugin.json',
};
const selections = [
  { resource, review: { resource, ref: resource.sourceRef }, targets: [{ client: 'copilot', scope: 'user' }] },
];

test('CLI native lifecycle obtains consent before the shared application operation', async () => {
  const calls = [];
  const result = await runNativePluginLifecycleCommand(
    { operation: 'install', selections },
    {
      marketplaceClients: {
        copilot: {
          listMarketplaces: async () => [{ name: 'copilot', source: 'acme/plugins' }],
          async installPlugin(id, scope) {
            calls.push(['install', id, scope]);
            return 'installed';
          },
        },
      },
      async confirm(review) {
        calls.push(['confirm', review.operation]);
        return true;
      },
    },
  );

  assert.deepEqual(
    result.map(({ client, ok }) => [client, ok]),
    [['copilot', true]],
  );
  assert.deepEqual(calls, [
    ['confirm', 'install'],
    ['install', 'review@copilot', 'user'],
  ]);
});

test('CLI native lifecycle cancellation never invokes the native client', async () => {
  let invoked = false;
  const result = await runNativePluginLifecycleCommand(
    { operation: 'install', selections },
    {
      marketplaceClients: {
        copilot: {
          async installPlugin() {
            invoked = true;
          },
        },
      },
      async confirm() {
        return false;
      },
    },
  );

  assert.deepEqual(result, { cancelled: true });
  assert.equal(invoked, false);
});
