import assert from 'node:assert/strict';
import test from 'node:test';

import * as pluginCommands from '../../plugins/index.js';
import {
  listNativeMarketplaces,
  registerNativeMarketplaceCommand,
  refreshNativeMarketplaceCommand,
  removeNativeMarketplaceCommand,
} from '../../plugins/index.js';

test('CLI marketplace listing distinguishes unavailable and empty clients and preserves individual registrations', async () => {
  const marketplaceClients = {
    claude: {
      async listMarketplaces() {
        return [{ registrationId: 'c1', name: 'Team' }];
      },
    },
    copilot: {
      async listMarketplaces() {
        return [];
      },
    },
    omp: {
      async listMarketplaces() {
        throw new Error('offline');
      },
    },
  };
  assert.deepEqual(await listNativeMarketplaces(['claude', 'copilot', 'omp'], { marketplaceClients }), {
    registrations: [{ client: 'claude', registrationId: 'c1', name: 'Team' }],
    empty: ['copilot'],
    unavailable: [{ client: 'omp', error: new Error('offline') }],
  });
});

test('CLI native marketplace offer browsing returns one offer per client result', async () => {
  const offer = { market: { client: 'claude', name: 'Team' }, plugin: { id: 'Review@Team' } };
  const result = await pluginCommands.browseNativeMarketplaceOffersCommand?.('claude', 'Team', {
    marketplaceClients: {
      claude: {
        async browseOffers(name) {
          assert.equal(name, 'Team');
          return [offer];
        },
      },
    },
  });
  assert.deepEqual(result, [offer]);
});

test('CLI optionally groups discovered catalog sources without changing native registrations', async () => {
  const listed = await listNativeMarketplaces(
    ['claude'],
    {
      marketplaceClients: {
        claude: {
          async listMarketplaces() {
            return [{ registrationId: 'native-1', name: 'Installed source' }];
          },
        },
      },
      async discoverSources() {
        return [
          { recognizedId: 'vendor:tools', name: 'Tools', catalog: 'team' },
          { recognizedId: 'vendor:tools', name: 'Tools', catalog: 'public' },
          { name: 'Unrecognized', catalog: 'team' },
        ];
      },
    },
    { includeDiscovered: true },
  );
  assert.deepEqual(
    listed.registrations.map(({ registrationId }) => registrationId),
    ['native-1'],
  );
  assert.deepEqual(
    listed.discoveredGroups.map(({ name, catalogOrigins, registrationStatus }) => ({
      name,
      catalogOrigins,
      registrationStatus,
    })),
    [
      { name: 'Tools', catalogOrigins: ['team', 'public'], registrationStatus: 'unregistered' },
      { name: 'Unrecognized', catalogOrigins: ['team'], registrationStatus: 'unregistered' },
    ],
  );
});

test('CLI omits discovered source groups unless includeDiscovered is enabled', async () => {
  const listed = await listNativeMarketplaces(['claude'], {
    marketplaceClients: {
      claude: {
        async listMarketplaces() {
          return [];
        },
      },
    },
    async discoverSources() {
      return [{ name: 'Hidden', catalog: 'team' }];
    },
  });
  assert.equal(Object.hasOwn(listed, 'discoveredGroups'), false);
});
test('CLI registration reports partial outcomes and refresh/remove target an exact client', async () => {
  const calls = [];
  const marketplaceClients = Object.fromEntries(
    ['claude', 'copilot', 'omp'].map((client) => [
      client,
      {
        async register(source) {
          calls.push(['register', client, source.id]);
          if (client === 'copilot') throw new Error('denied');
          return { registrationId: `${client}-1` };
        },
        async refresh(id) {
          calls.push(['refresh', client, id]);
          return 'refreshed';
        },
        async remove(id) {
          calls.push(['remove', client, id]);
          return 'removed';
        },
      },
    ]),
  );
  const results = await registerNativeMarketplaceCommand({ id: 'vendor:one' }, ['claude', 'copilot', 'omp'], {
    marketplaceClients,
  });
  assert.deepEqual(
    results.map(({ client, ok }) => [client, ok]),
    [
      ['claude', true],
      ['copilot', false],
      ['omp', true],
    ],
  );
  assert.equal(await refreshNativeMarketplaceCommand('copilot', 'copilot-1', { marketplaceClients }), 'refreshed');
  assert.equal(await removeNativeMarketplaceCommand('claude', 'claude-1', { marketplaceClients }), 'removed');
  assert.deepEqual(calls.slice(-2), [
    ['refresh', 'copilot', 'copilot-1'],
    ['remove', 'claude', 'claude-1'],
  ]);
});
