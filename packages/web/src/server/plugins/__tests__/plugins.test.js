import assert from 'node:assert/strict';
import test from 'node:test';

import { createNativeMarketplaceRoute } from '../index.js';

test('Web marketplace route distinguishes client states and returns catalog-discovered unregistered sources', async () => {
  const marketplaceClients = {
    claude: {
      async listMarketplaces() {
        return [{ registrationId: 'reg-c', recognizedId: 'vendor:tools', name: 'Tools' }];
      },
    },
    copilot: {
      async listMarketplaces() {
        return [];
      },
    },
    omp: {
      async listMarketplaces() {
        throw Error('offline');
      },
    },
  };
  const route = createNativeMarketplaceRoute({
    marketplaceClients,
    clients: ['claude', 'copilot', 'omp'],
    async discoverSources() {
      return [{ recognizedId: 'vendor:new', name: 'New', catalog: 'team' }];
    },
  });
  const result = await route(new Request('http://kitia.local/api/plugins/marketplaces'));
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), {
    registrations: [{ client: 'claude', registrationId: 'reg-c', recognizedId: 'vendor:tools', name: 'Tools' }],
    empty: ['copilot'],
    unavailable: [{ client: 'omp', error: 'offline' }],
    discovered: [{ recognizedId: 'vendor:new', name: 'New', catalog: 'team' }],
  });
});

test('Web marketplace mutations keep partial registration outcomes and exact-client refresh/remove', async () => {
  const calls = [];
  const marketplaceClients = Object.fromEntries(
    ['claude', 'copilot', 'omp'].map((client) => [
      client,
      {
        async register(source) {
          calls.push(['register', client, source.id]);
          if (client === 'copilot') throw Error('denied');
          return { registrationId: `${client}-1` };
        },
        async refresh(id) {
          calls.push(['refresh', client, id]);
          return 'refreshed';
        },
        listMarketplaces: async () => [{ registrationId: 'core', name: 'core', builtIn: true }],
        async remove(id) {
          calls.push(['remove', client, id]);
          return 'removed';
        },
      },
    ]),
  );
  const route = createNativeMarketplaceRoute({
    marketplaceClients,
    clients: ['claude', 'copilot', 'omp'],
    async discoverSources() {
      return [];
    },
  });
  const register = await route(
    new Request('http://kitia.local/api/plugins/marketplaces', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ consent: true, source: { id: 'vendor:one' }, clients: ['claude', 'copilot', 'omp'] }),
    }),
  );
  const outcomes = await register.json();
  assert.deepEqual(
    outcomes.map(({ ok }) => ok),
    [true, false, true],
  );
  assert.equal(outcomes[1].error, 'denied');
  const refresh = await route(
    new Request('http://kitia.local/api/plugins/marketplaces', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ consent: true, client: 'omp', registrationId: 'omp-1' }),
    }),
  );
  const remove = await route(
    new Request('http://kitia.local/api/plugins/marketplaces', {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ consent: true, client: 'claude', registrationId: 'claude-1' }),
    }),
  );
  assert.equal(await refresh.json(), 'refreshed');
  assert.equal(await remove.json(), 'removed');
  assert.deepEqual(calls.slice(-2), [
    ['refresh', 'omp', 'omp-1'],
    ['remove', 'claude', 'claude-1'],
  ]);
  const builtIn = await route(
    new Request('http://kitia.local/api/plugins/marketplaces', {
      method: 'DELETE',
      body: JSON.stringify({ consent: true, client: 'copilot', registrationId: 'core' }),
    }),
  );
  assert.deepEqual(await builtIn.json(), { error: 'The built-in marketplace core cannot be removed.' });
  assert.deepEqual(calls.at(-1), ['remove', 'claude', 'claude-1']);
});

test('Web marketplace Browse requests offers for each registered native client without lifecycle operations', async () => {
  const calls = [];
  const registration = { client: 'claude', registrationId: 'claude-team', recognizedId: 'vendor:one', name: 'Team' };
  const offer = { market: { client: 'claude', name: 'Team' }, plugin: { id: 'Review@Team' } };
  const route = createNativeMarketplaceRoute({
    marketplaceClients: new Map([
      [
        'claude',
        {
          listPlugins: async () => [],
          async browseOffers(name) {
            calls.push(name);
            return [offer];
          },
        },
      ],
      [
        'copilot',
        {
          listPlugins: async () => [],
          async browseOffers() {
            throw new Error('offline');
          },
        },
      ],
    ]),
    clients: [],
    async discoverSources() {
      return [];
    },
  });
  const registrations = encodeURIComponent(
    JSON.stringify([registration, { client: 'copilot', registrationId: 'copilot-1', name: 'Offline' }]),
  );
  const result = await route(
    new Request(
      `http://kitia.local/api/plugins/marketplaces/offers?source=vendor%3Aone&registrations=${registrations}`,
    ),
  );
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), {
    offers: [offer],
    empty: [],
    unavailable: [{ client: 'copilot', registrationId: 'copilot-1', name: 'Offline', error: 'offline' }],
  });
  assert.deepEqual(calls, ['Team']);
});
