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
