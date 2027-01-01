import assert from 'node:assert/strict';
import test from 'node:test';

import { githubMarketplaceRepository, groupNativeMarketplaces, marketplaceSourceId } from '../index.js';

test('recognized registrations and catalog declarations share a row with every origin and registration status', () => {
  const groups = groupNativeMarketplaces({
    registrations: [{ client: 'claude', registrationId: 'reg-1', recognizedId: 'vendor:tools', name: 'Tools' }],
    discovered: [
      { catalog: 'team', recognizedId: 'vendor:tools', name: 'Tools' },
      { catalog: 'public', recognizedId: 'vendor:tools', name: 'Tools' },
      { catalog: 'team', name: 'Unrecognized' },
      { catalog: 'public', name: 'Unrecognized' },
    ],
  });

  assert.equal(groups.length, 3);
  assert.deepEqual(groups[0], {
    id: 'recognized:vendor:tools',
    recognizedId: 'vendor:tools',
    name: 'Tools',
    registrations: [{ client: 'claude', registrationId: 'reg-1' }],
    catalogOrigins: ['team', 'public'],
    registrationStatus: 'registered',
  });
  assert.deepEqual(
    groups.slice(1).map(({ registrationStatus, catalogOrigins }) => ({ registrationStatus, catalogOrigins })),
    [
      { registrationStatus: 'unregistered', catalogOrigins: ['team'] },
      { registrationStatus: 'unregistered', catalogOrigins: ['public'] },
    ],
  );
});

test('a GitHub marketplace is recognized in every form a client reports, and nothing else is', () => {
  for (const source of [
    'acme/Tools',
    'github/acme/Tools',
    'GitHub: acme/Tools',
    'URL: https://github.com/acme/Tools.git',
    'https://github.com/acme/Tools.git',
    'git@github.com:acme/Tools.git',
    'ssh://git@github.com/acme/Tools',
  ]) {
    assert.equal(githubMarketplaceRepository(source), 'acme/Tools', source);
    assert.equal(marketplaceSourceId(source), 'github:acme/tools', source);
  }
  assert.equal(githubMarketplaceRepository('github/awesome-copilot'), 'github/awesome-copilot');
  for (const source of [
    undefined,
    '',
    'acme',
    'acme/..',
    'acme/marketplace.json',
    'https://example.com/acme/tools',
    'https://github.com/acme/tools?ref=main',
    'https://github.com.evil.test/acme/tools',
    'acme/tools # main',
    'Local: acme/tools',
    '/opt/tools',
  ])
    assert.equal(githubMarketplaceRepository(source), undefined, source);
  assert.equal(marketplaceSourceId('Local: /opt/tools'), marketplaceSourceId('/opt/tools'));
  assert.equal(marketplaceSourceId('GitHub: acme/tools # v1'), marketplaceSourceId('acme/tools # v1'));
  assert.notEqual(marketplaceSourceId('acme/tools # v1'), marketplaceSourceId('acme/tools'));
  assert.equal(marketplaceSourceId('acme/tools # v1 # v2'), undefined);
  assert.equal(marketplaceSourceId('Local: acme/tools'), undefined);
});

test('a built-in marketplace has its own row unless a catalog declares its source', () => {
  const registrations = [
    { client: 'claude', registrationId: 'core', recognizedId: 'github:acme/core', name: 'core' },
    { client: 'copilot', registrationId: 'core', recognizedId: 'github:acme/core', name: 'core', builtIn: true },
  ];
  assert.equal(groupNativeMarketplaces({ registrations }).length, 2);
  const discovered = [{ catalog: 'team', recognizedId: 'github:acme/core', name: 'core' }];
  assert.equal(groupNativeMarketplaces({ registrations, discovered }).length, 1);
});
