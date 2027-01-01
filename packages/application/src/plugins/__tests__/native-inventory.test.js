import assert from 'node:assert/strict';
import test from 'node:test';

import { mutateNativePlugin, readNativePluginInventory } from '../index.js';

test('native inventory keeps healthy client records while reporting failed client reads', async () => {
  const marketplaceClients = {
    claude: {
      async listPlugins() {
        return [
          { client: 'claude', id: 'review@team', marketplace: 'team', installed: true },
          { client: 'claude', id: 'inline', marketplace: 'inline', installed: true },
        ];
      },
      async listMarketplaces() {
        return [{ registrationId: 'team', name: 'team', source: 'acme/team' }];
      },
    },
    copilot: {
      async listPlugins() {
        throw new Error('plugin command unavailable');
      },
      async listMarketplaces() {
        return [];
      },
      async listProjectPluginDeclarations() {
        return ['review@team'];
      },
    },
    omp: {
      async listPlugins() {
        return [{ client: 'omp', id: 'review@team', marketplace: 'team', installed: true }];
      },
      async listMarketplaces() {
        throw new Error('marketplace command unavailable');
      },
    },
  };

  const report = await readNativePluginInventory(marketplaceClients);

  assert.deepEqual(
    report.plugins.map(({ client, id }) => [client, id]),
    [
      ['claude', 'review@team'],
      ['copilot', 'review@team'],
      ['omp', 'review@team'],
    ],
  );
  assert.deepEqual(report.clients, [
    { client: 'claude', issues: [] },
    { client: 'copilot', issues: ['Installed plugins unavailable: plugin command unavailable'] },
    { client: 'omp', issues: ['Marketplaces unavailable: marketplace command unavailable'] },
  ]);
  assert.deepEqual(report.copilotProjectPlugins, ['review@team']);
});

test('native inventory exposes Copilot marketplace plugins at their declared scope', async () => {
  const report = await readNativePluginInventory({
    copilot: {
      async listPlugins() {
        return [{ client: 'copilot', id: 'formatter@team', marketplace: 'team', installed: true }];
      },
      async listMarketplaces() {
        return [];
      },
      async listProjectPluginDeclarations() {
        return ['review@team'];
      },
    },
  });

  assert.deepEqual(
    report.plugins.map(({ id, scope }) => [id, scope]),
    [
      ['formatter@team', 'user'],
      ['review@team', 'project'],
    ],
  );
});

test('native mutation rejects unsupported clients and scopes before consent or native calls', async () => {
  let invoked = false;
  const dependencies = {
    marketplaceClients: {
      claude: {
        async installPlugin() {
          invoked = true;
        },
      },
    },
    async confirm() {
      invoked = true;
      return true;
    },
  };

  await assert.rejects(
    mutateNativePlugin({ operation: 'install', client: 'unknown', id: 'review@team', scope: 'user' }, dependencies),
    /Unsupported native plugin operation or client/,
  );
  await assert.rejects(
    mutateNativePlugin({ operation: 'install', client: 'claude', id: 'review@team', scope: 'managed' }, dependencies),
    /Unsupported claude plugin scope/,
  );
  await assert.rejects(
    mutateNativePlugin({ operation: 'install', client: 'claude', id: '-review', scope: 'user' }, dependencies),
    /Plugin ID must be/,
  );
  assert.equal(invoked, false);
});

test('native mutation refuses to run when no confirmation port is available', async () => {
  await assert.rejects(
    mutateNativePlugin(
      { operation: 'install', client: 'claude', id: 'review@team', scope: 'user' },
      {
        marketplaceClients: {
          claude: {
            async installPlugin() {
              assert.fail('must not mutate');
            },
          },
        },
      },
    ),
    /Explicit plugin lifecycle consent is required/,
  );
});

test('native plugin cancellation never invokes the selected adapter', async () => {
  let invoked = false;
  const result = await mutateNativePlugin(
    { operation: 'uninstall', client: 'copilot', id: 'review@team' },
    {
      marketplaceClients: {
        copilot: {
          async removePlugin() {
            invoked = true;
          },
        },
      },
      async confirm(prompt) {
        assert.deepEqual(prompt, { operation: 'uninstall', client: 'copilot', id: 'review@team', scope: undefined });
        return false;
      },
    },
  );

  assert.deepEqual(result, { cancelled: true });
  assert.equal(invoked, false);
});

test('Claude native approval requires a second exact-digest confirmation before retry', async () => {
  const calls = [];
  const confirmations = [];
  const digest = 'a'.repeat(64);
  const marketplaceClients = {
    claude: {
      async installPlugin(...args) {
        calls.push(args);
        if (args.length === 3) return { ok: false, approval: { digest, command: 'claude plugin install review@team' } };
        return { ok: true, message: 'installed' };
      },
    },
  };

  const result = await mutateNativePlugin(
    { operation: 'install', client: 'claude', id: 'review@team', scope: 'user', sourceRepository: 'acme/team' },
    {
      marketplaceClients,
      async confirm(prompt) {
        confirmations.push(prompt);
        return true;
      },
    },
  );

  assert.deepEqual(result, { ok: true, message: 'installed' });
  assert.deepEqual(calls, [
    ['review@team', 'user', 'acme/team'],
    ['review@team', 'user', 'acme/team', digest],
  ]);
  assert.deepEqual(
    confirmations.map(({ approval }) => approval),
    [undefined, { digest, command: 'claude plugin install review@team' }],
  );
});

test('Claude native approval cancellation and invalid native results do not retry', async () => {
  let attempts = 0;
  const marketplaceClients = {
    claude: {
      async updatePlugin() {
        attempts += 1;
        return { ok: false, approval: { digest: 'bad', command: 'claude plugin update review@team' } };
      },
    },
  };

  await assert.rejects(
    mutateNativePlugin(
      { operation: 'update', client: 'claude', id: 'review@team', scope: 'user' },
      {
        marketplaceClients,
        async confirm() {
          return true;
        },
      },
    ),
    /invalid native command approval/,
  );
  assert.equal(attempts, 1);

  const cancelled = await mutateNativePlugin(
    { operation: 'update', client: 'claude', id: 'review@team', scope: 'user' },
    {
      marketplaceClients: {
        claude: {
          async updatePlugin() {
            attempts += 1;
            return { ok: false, approval: { digest: 'b'.repeat(64), command: 'claude plugin update review@team' } };
          },
        },
      },
      async confirm(prompt) {
        return !prompt.approval;
      },
    },
  );
  assert.deepEqual(cancelled, { cancelled: true });
  assert.equal(attempts, 2);
});
