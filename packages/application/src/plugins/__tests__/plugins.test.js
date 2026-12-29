import assert from 'node:assert/strict';
import test from 'node:test';

import * as pluginUseCases from '../index.js';
import {
  discoverNativeMarketplaces,
  registerNativeMarketplace,
  refreshNativeMarketplace,
  removeNativeMarketplace,
  installCatalogPlugins,
  updateCatalogPlugins,
  removeCatalogPlugins,
} from '../index.js';

const listing = (...names) => ({
  listMarketplaces: async () => names.map((name) => ({ registrationId: name, name, source: 'acme/plugins' })),
});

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
test('the marketplace listing keeps the offers it could read when another registration fails', async () => {
  const offer = { market: { client: 'claude', name: 'Team' }, plugin: { id: 'Review@Team' } };
  const client = (name, browseOffers) => ({
    listMarketplaces: async () => [{ registrationId: name, name }],
    listPlugins: async () => [],
    browseOffers,
  });
  const result = await pluginUseCases.readNativeMarketplaceListing({
    marketplaceClients: new Map([
      ['claude', client('Team', async () => [offer])],
      ['copilot', client('Empty', async () => [])],
      [
        'omp',
        client('Offline', async () => {
          throw new Error('offline');
        }),
      ],
    ]),
  });
  assert.deepEqual(
    result.offers.map(({ market, plugin }) => [market.name, plugin.id]),
    [['Team', 'Review@Team']],
  );
  assert.deepEqual(
    result.unavailable.map(({ client, name, error }) => [client, name, error.message]),
    [['omp', 'Offline', 'offline']],
  );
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
      ...listing('reg-17'),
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
test('catalog plugin lifecycle requires a current review and separate consent without gating on audit findings', async () => {
  const resource = {
    catalog: 'trusted',
    kind: 'plugin',
    id: 'review@team',
    client: 'claude',
    sourceRepository: 'https://github.com/acme/plugins',
    sourceRef: 'a'.repeat(40),
    path: 'plugins/review',
    entry: 'plugin.json',
  };
  const review = { resource, ref: resource.sourceRef, audit: { complete: false, findings: ['unverified file'] } };
  const calls = [];
  const marketplaceClients = {
    claude: {
      ...listing('team'),
      async installPlugin(id, scope) {
        calls.push(['install', id, scope]);
        return 'installed';
      },
      async updatePlugin(id, scope) {
        calls.push(['update', id, scope]);
        return 'updated';
      },
      async removePlugin(id, scope) {
        calls.push(['remove', id, scope]);
        return 'removed';
      },
    },
  };
  const target = [{ client: 'claude', scope: 'user' }];
  await assert.rejects(
    installCatalogPlugins([{ resource, review, targets: target }], { marketplaceClients }),
    /consent/,
  );
  const installed = await installCatalogPlugins([{ resource, review, targets: target }], {
    marketplaceClients,
    consent: true,
  });
  const updated = await updateCatalogPlugins([{ resource, review, targets: target }], {
    marketplaceClients,
    consent: true,
  });
  const removed = await removeCatalogPlugins([{ resource, review, targets: target }], {
    marketplaceClients,
    consent: true,
  });
  assert.deepEqual([installed[0].result, updated[0].result, removed[0].result], ['installed', 'updated', 'removed']);
  assert.deepEqual(calls, [
    ['install', 'review@team', 'user'],
    ['update', 'review@team', 'user'],
    ['remove', 'review@team', 'user'],
  ]);
});

test('catalog plugin lifecycle rejects stale or conflicting reviews before native operations', async () => {
  const resource = {
    catalog: 'trusted',
    kind: 'plugin',
    id: 'review@team',
    client: 'copilot',
    sourceRepository: 'https://github.com/acme/plugins',
    sourceRef: 'a'.repeat(40),
    path: 'plugins/review',
    entry: 'plugin.json',
  };
  const clients = {
    copilot: {
      async installPlugin() {
        assert.fail('native operation must not run');
      },
    },
  };
  const target = [{ client: 'copilot', scope: 'user' }];
  const currentReview = { resource, ref: 'b'.repeat(40), audit: { complete: true } };
  const refused = async (review) => {
    const [outcome] = await installCatalogPlugins([{ resource, review, targets: target }], {
      marketplaceClients: clients,
      consent: true,
    });
    assert.equal(outcome.ok, false);
    return outcome.error.message;
  };
  assert.match(await refused(currentReview), /stale/);
  const conflict = {
    resource: { ...resource, path: 'plugins/other' },
    ref: resource.sourceRef,
    audit: { complete: true },
  };
  assert.match(await refused(conflict), /conflicts/);
});

test('catalog plugin lifecycle reports per-target failures without stopping later targets', async () => {
  const resource = {
    catalog: 'trusted',
    kind: 'plugin',
    id: 'review@team',
    client: 'omp',
    sourceRepository: 'https://github.com/acme/plugins',
    sourceRef: 'a'.repeat(40),
    path: 'plugins/review',
    entry: 'plugin.json',
  };
  const review = { resource, ref: resource.sourceRef, audit: { complete: true } };
  const calls = [];
  const marketplaceClients = {
    omp: {
      ...listing('team'),
      async installPlugin(id, scope) {
        calls.push([id, scope]);
        if (scope === 'project') throw new Error('native policy denied');
        return 'installed';
      },
    },
  };
  const targets = [
    { client: 'omp', scope: 'project' },
    { client: 'omp', scope: 'user' },
    { client: 'claude', scope: 'user' },
  ];
  const result = await installCatalogPlugins([{ resource, review, targets }], { marketplaceClients, consent: true });
  assert.deepEqual(
    result.map(({ ok }) => ok),
    [false, true, false],
  );
  assert.match(result[0].error.message, /native policy denied/);
  assert.match(result[2].error.message, /does not match/);
  assert.deepEqual(calls, [
    ['review@team', 'project'],
    ['review@team', 'user'],
  ]);
});
test('catalog plugin batch reports native failures independently across supported clients', async () => {
  const repository = 'https://github.com/acme/plugins';
  const baseResource = {
    catalog: 'trusted',
    kind: 'plugin',
    sourceRepository: repository,
    sourceRef: 'a'.repeat(40),
    path: 'plugins/review',
    entry: 'plugin.json',
  };
  const selections = ['claude', 'copilot'].map((client) => {
    const resource = { ...baseResource, id: `review@${client}`, client };
    return { resource, review: { resource, ref: resource.sourceRef }, targets: [{ client, scope: 'user' }] };
  });
  const calls = [];
  const marketplaceClients = {
    claude: {
      ...listing('claude'),
      async installPlugin(id, scope) {
        calls.push(['claude', id, scope]);
        throw new Error('approval denied');
      },
    },
    copilot: {
      ...listing('copilot'),
      async installPlugin(id, scope) {
        calls.push(['copilot', id, scope]);
        return 'installed';
      },
    },
  };
  const outcomes = await installCatalogPlugins(selections, { marketplaceClients, consent: true });

  assert.deepEqual(
    outcomes.map(({ client, ok }) => [client, ok]),
    [
      ['claude', false],
      ['copilot', true],
    ],
  );
  assert.match(outcomes[0].error.message, /approval denied/);
  assert.deepEqual(calls, [
    ['claude', 'review@claude', 'user'],
    ['copilot', 'review@copilot', 'user'],
  ]);
});
test('Copilot Project update calls the client-wide native operation without claiming a scoped update', async () => {
  const resource = {
    catalog: 'trusted',
    kind: 'plugin',
    id: 'review@team',
    client: 'copilot',
    sourceRepository: 'https://github.com/acme/plugins',
    sourceRef: 'a'.repeat(40),
    path: 'plugins/review',
    entry: 'plugin.json',
  };
  const calls = [];
  const marketplaceClients = {
    copilot: {
      async updatePlugin(...args) {
        calls.push(args);
        return 'updated';
      },
    },
  };
  const review = { resource, ref: resource.sourceRef, audit: { complete: false } };
  const targets = [{ client: 'copilot', scope: 'project' }];
  const result = await updateCatalogPlugins([{ resource, review, targets }], { marketplaceClients, consent: true });

  assert.deepEqual(
    result.map(({ effectiveScope, ok }) => [effectiveScope, ok]),
    [['client-wide', true]],
  );
  assert.deepEqual(calls, [['review@team', undefined, resource.sourceRepository]]);
});

test('registrations and offers carry one source identity, whatever form each client reports', async () => {
  const sources = { claude: 'acme/tools', copilot: 'GitHub: acme/tools', omp: 'https://github.com/Acme/tools' };
  const marketplaceClients = Object.fromEntries(
    Object.entries(sources).map(([client, source]) => [
      client,
      {
        listMarketplaces: async () => [{ registrationId: 'tools', name: 'tools', source }],
        listPlugins: async () => [],
        browseOffers: async () => [{ market: { client, name: 'tools', source }, plugin: { client, id: 'a@tools' } }],
      },
    ]),
  );
  const { registrations } = await discoverNativeMarketplaces(Object.keys(sources), { marketplaceClients });
  const ids = (entries) => entries.map(({ recognizedId }) => recognizedId);
  assert.deepEqual(ids(registrations), Array(3).fill('github:acme/tools'));
  const { offers } = await pluginUseCases.readNativeMarketplaceListing({ marketplaceClients });
  assert.deepEqual(ids(offers.map(({ market }) => market)), Array(3).fill('github:acme/tools'));
});

test('the listing has the installed plugins that are no longer offered, once per client', async () => {
  const market = { registrationId: 'tools', name: 'tools', source: 'acme/tools' };
  const installed = (id, extra) => ({ client: 'claude', id, marketplace: 'tools', installed: true, ...extra });
  const claude = {
    listMarketplaces: async () => [market],
    browseOffers: async () => [
      { market: { ...market, client: 'claude' }, plugin: { client: 'claude', id: 'offered@tools', installed: false } },
    ],
    listPlugins: async () => [
      installed('offered@tools'),
      installed('retired@tools', { scope: 'user' }),
      installed('retired@tools', { scope: 'project' }),
      installed('other@elsewhere', { marketplace: 'elsewhere' }),
      installed('inline', { marketplace: 'inline' }),
    ],
  };
  const { offers } = await pluginUseCases.readNativeMarketplaceListing({ marketplaceClients: { claude } });
  assert.deepEqual(
    offers.map(({ plugin, market: { name } }) => [plugin.id, plugin.installed, name]),
    [
      ['offered@tools', false, 'tools'],
      ['retired@tools', true, 'tools'],
    ],
  );
});

test('a reported registration is added to another client as reported, without the label only its client knows', async () => {
  const registered = async (source) => {
    const sources = [];
    const marketplaceClients = { claude: { register: async (added) => sources.push(added.source ?? added) } };
    await registerNativeMarketplace(source, ['claude'], { marketplaceClients });
    return sources[0];
  };
  const reported = {
    'GitHub: acme/tools': 'https://github.com/acme/tools',
    'URL: git@github.com:acme/tools.git': 'git@github.com:acme/tools.git',
    'git@github.com:acme/tools.git': 'git@github.com:acme/tools.git',
    'ssh://git@github.com/acme/tools': 'ssh://git@github.com/acme/tools',
    'acme/tools': 'acme/tools',
  };
  for (const [source, expected] of Object.entries(reported)) {
    assert.equal(await registered({ name: 'tools', source }), expected, source);
  }
  assert.equal(await registered('./marketplace'), './marketplace');
});
