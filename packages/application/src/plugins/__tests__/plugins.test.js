import assert from 'node:assert/strict';
import test from 'node:test';

import * as pluginUseCases from '../index.js';
import {
  discoverNativeMarketplaces,
  registerNativeMarketplace,
  refreshNativeMarketplace,
  removeNativeMarketplace,
} from '../index.js';

test('native marketplace discovery reports empty and unavailable client inventories separately', async () => {
  const clients = {
    claude: {
      async listMarketplaces() {
        return [];
      },
    },
    offline: {
      async listMarketplaces() {
        throw new Error('offline');
      },
    },
  };
  const result = await discoverNativeMarketplaces(['claude', 'offline'], { marketplaceClients: clients });
  assert.deepEqual(result.empty, ['claude']);
  assert.deepEqual(
    result.unavailable.map(({ client, error }) => [client, error.message]),
    [['offline', 'offline']],
  );
});

test('Map-backed native marketplace clients return their registrations without marking inventory empty', async () => {
  const result = await discoverNativeMarketplaces(['claude'], {
    marketplaceClients: new Map([
      [
        'claude',
        {
          async listMarketplaces() {
            return [{ registrationId: 'reg-c', name: 'Team' }];
          },
        },
      ],
    ]),
  });
  assert.deepEqual(result, {
    registrations: [{ client: 'claude', registrationId: 'reg-c', name: 'Team' }],
    unavailable: [],
    empty: [],
  });
});

test('native marketplace offer browsing delegates to one exact client and registration', async () => {
  const calls = [];
  const offers = [{ market: { client: 'copilot', name: 'team' }, plugin: { id: 'Review@team' } }];
  const marketplaceClients = new Map([
    [
      'copilot',
      {
        async browseOffers(name) {
          calls.push(name);
          return offers;
        },
      },
    ],
  ]);

  const result = await pluginUseCases.browseNativeMarketplaceOffers('copilot', 'team', { marketplaceClients });
  assert.equal(result, offers);
  assert.deepEqual(calls, ['team']);
});
test('native marketplace browse separates per-registration offers, empty results, and failures', async () => {
  const offer = { market: { client: 'claude', name: 'Team' }, plugin: { id: 'Review@Team' } };
  const registrations = [
    { client: 'claude', registrationId: 'claude-team', name: 'Team' },
    { client: 'copilot', registrationId: 'copilot-empty', name: 'Empty' },
    { client: 'offline', registrationId: 'offline', name: 'Offline' },
  ];
  const result = await pluginUseCases.browseRegisteredMarketplaceOffers?.(registrations, {
    marketplaceClients: new Map([
      [
        'claude',
        {
          async browseOffers(name) {
            assert.equal(name, 'Team');
            return [offer];
          },
        },
      ],
      [
        'copilot',
        {
          async browseOffers(name) {
            assert.equal(name, 'Empty');
            return [];
          },
        },
      ],
      [
        'offline',
        {
          async browseOffers() {
            throw new Error('offline');
          },
        },
      ],
    ]),
  });
  assert.deepEqual(result, {
    offers: [offer],
    empty: [{ client: 'copilot', registrationId: 'copilot-empty', name: 'Empty' }],
    unavailable: [{ client: 'offline', registrationId: 'offline', name: 'Offline', error: new Error('offline') }],
  });
});

test('registration returns independent outcomes for each selected client', async () => {
  const calls = [];
  const marketplaceClients = {
    async register(source) {
      calls.push(source.id);
      if (this.client === 'offline') throw new Error('write failed');
      return { registrationId: `${this.client}-registration` };
    },
  };
  const clients = Object.fromEntries(
    ['claude', 'offline', 'copilot'].map((client) => [
      client,
      {
        register: async (source) => {
          marketplaceClients.client = client;
          return marketplaceClients.register(source);
        },
      },
    ]),
  );
  const result = await registerNativeMarketplace({ id: 'vendor:tools' }, ['claude', 'offline', 'copilot'], {
    marketplaceClients: clients,
  });
  assert.deepEqual(
    result.map(({ client, ok }) => [client, ok]),
    [
      ['claude', true],
      ['offline', false],
      ['copilot', true],
    ],
  );
  assert.deepEqual(calls, ['vendor:tools', 'vendor:tools', 'vendor:tools']);
  assert.equal(result[2].registration.registrationId, 'copilot-registration');
});

test('refresh and remove address a single exact client registration', async () => {
  const calls = [];
  const marketplaceClients = {
    claude: {
      async refresh(registrationId) {
        calls.push(['refresh', 'claude', registrationId]);
        return 'updated';
      },
      async remove(registrationId) {
        calls.push(['remove', 'claude', registrationId]);
        return 'removed';
      },
    },
  };
  assert.equal(await refreshNativeMarketplace('claude', 'reg-17', { marketplaceClients }), 'updated');
  assert.equal(await removeNativeMarketplace('claude', 'reg-17', { marketplaceClients }), 'removed');
  assert.deepEqual(calls, [
    ['refresh', 'claude', 'reg-17'],
    ['remove', 'claude', 'reg-17'],
  ]);
});
