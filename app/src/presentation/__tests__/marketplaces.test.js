'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

test('recognized source aliases share registrations without merging pins, built-ins or custom manifests', async () => {
  const { groupMarketplaces, missingMarketplaceClients } = await import('../marketplaces.ts');
  const claude = { client: 'claude', name: 'team', source: 'Example/Tools' };
  const copilot = { client: 'copilot', name: 'team-tools', source: 'URL: https://github.com/example/tools' };
  const omp = { client: 'omp', name: 'team', source: 'https://github.com/example/tools.git' };
  const pinned = { ...claude, source: 'example/tools # stable' };
  const custom = { ...claude, unsupportedContributionSource: true };
  const builtin = { ...copilot, builtIn: true };
  const localClaude = { ...claude, source: '/fixtures/marketplace', unsupportedContributionSource: true };
  const localCopilot = { ...copilot, source: 'Local: /fixtures/marketplace' };
  const [github, pin, alternateManifest, defaultMarket, local] = groupMarketplaces([
    claude,
    pinned,
    custom,
    builtin,
    localClaude,
    copilot,
    localCopilot,
    omp,
  ]);
  assert.deepEqual(github.registrations, [claude, copilot, omp]);
  assert.equal(github.registrationTarget, 'https://github.com/example/tools');
  assert.deepEqual(missingMarketplaceClients(github), []);
  for (const [group, entry] of [
    [pin, pinned],
    [alternateManifest, custom],
    [defaultMarket, builtin],
  ]) {
    assert.deepEqual(group.registrations, [entry]);
    assert.deepEqual(missingMarketplaceClients(group), []);
  }
  assert.deepEqual(local.registrations, [localClaude, localCopilot]);
  assert.equal(local.registrationTarget, '/fixtures/marketplace');
  assert.deepEqual(missingMarketplaceClients(local), ['omp']);
});

test('installed marketplace clients remain grouped with offers from other clients', async () => {
  const { includeInstalledMarketplaceOffers, groupMarketplaceOffers } = await import('../marketplaces.ts');
  const claude = {
    client: 'claude',
    id: 'example-all@ai-kit-test',
    marketplace: 'ai-kit-test',
    installed: true,
    enabled: true,
    operations: ['enable', 'disable'],
  };
  const market = { name: 'ai-kit-test', source: 'https://github.com/grasdouble/AI-Kit-Test' };
  const markets = [
    { ...market, client: 'claude' },
    { ...market, client: 'copilot' },
  ];
  const available = [
    {
      market: markets[1],
      plugin: {
        client: 'copilot',
        id: 'example-all@ai-kit-test',
        marketplace: 'ai-kit-test',
        installed: false,
        operations: ['install'],
      },
    },
  ];
  const offers = includeInstalledMarketplaceOffers(markets, available, [claude]);
  const [group] = groupMarketplaceOffers(offers);
  assert.deepEqual(
    group.offers.map(({ market: source, plugin }) => [source.client, plugin.installed]),
    [
      ['copilot', false],
      ['claude', true],
    ],
  );
  assert.equal(includeInstalledMarketplaceOffers(markets, offers, [claude]).length, 2);
  assert.equal(includeInstalledMarketplaceOffers(markets, [], [{ ...claude, marketplace: 'builtin' }]).length, 0);
});

test('marketplace names shown for a shared plugin are unique while offers remain per client', async () => {
  const { groupMarketplaceOffers, groupOffersByMarketplaceName, marketplaceOfferMarketplaceNames } =
    await import('../marketplaces.ts');
  const offers = [
    {
      market: { client: 'claude', name: 'ai-kit-test', source: 'example/tools' },
      plugin: { id: 'example' },
    },
    {
      market: { client: 'copilot', name: 'ai-kit-test', source: 'example/tools' },
      plugin: { id: 'example' },
    },
    {
      market: { client: 'omp', name: 'second-market', source: 'example/tools' },
      plugin: { id: 'example' },
    },
  ];
  const [sharedPlugin] = groupMarketplaceOffers(offers);
  assert.equal(sharedPlugin.offers.length, 3);
  const marketplaceGroups = groupOffersByMarketplaceName(sharedPlugin.offers);
  assert.deepEqual([...marketplaceGroups.keys()], ['ai-kit-test', 'second-market']);
  assert.deepEqual(
    marketplaceGroups.get('ai-kit-test').map(({ market }) => market.client),
    ['claude', 'copilot'],
  );
  assert.deepEqual(marketplaceOfferMarketplaceNames(sharedPlugin.offers), ['ai-kit-test', 'second-market']);
});

test('discovered aliases and known default registrations share one source without conflating different sources', async () => {
  const { groupMarketplaces, missingMarketplaceClients } = await import('../marketplaces.ts');
  const builtin = { client: 'claude', name: 'official', source: 'Example/Tools', builtIn: true };
  const detected = [
    { name: 'tools', repository: 'https://github.com/example/tools.git', catalog: 'tools-catalog' },
    { name: 'alias', repository: 'example/TOOLS', catalog: 'second-catalog' },
    { name: 'tools', repository: 'example/other', catalog: 'other-catalog' },
  ];
  const [registered, fresh] = groupMarketplaces([builtin], detected);
  assert.deepEqual(registered.catalogs, ['tools-catalog', 'second-catalog']);
  assert.deepEqual(registered.registrations, [builtin]);
  assert.deepEqual(missingMarketplaceClients(registered), ['copilot', 'omp']);
  assert.deepEqual(fresh.catalogs, ['other-catalog']);
  assert.deepEqual(fresh.registrations, []);
  assert.equal(fresh.registrationTarget, 'https://github.com/example/other');
  const [unregistered] = groupMarketplaces([], detected);
  assert.equal(unregistered.key, registered.key);
});
