import assert from 'node:assert/strict';
import test from 'node:test';

import { filterCatalogResources, groupPluginOffers } from '../index.js';

test('catalog discovery filters each standalone artifact kind and native plugin offers', () => {
  const resources = [
    {
      id: 'review',
      kind: 'skill',
      catalog: 'team',
      name: 'Code review',
      licenseStatus: 'approved',
      licenseSpdx: 'MIT OR Apache-2.0',
    },
    { id: 'reviewer', kind: 'agent', catalog: 'team', name: 'Review agent', licenseStatus: 'unknown' },
    {
      id: 'review-policy',
      kind: 'instruction',
      catalog: 'team',
      name: 'Review policy',
      licenseStatus: 'approved',
      licenseSpdx: 'GPL-3.0-only',
    },
    { id: 'review-tools@claude', kind: 'plugin', catalog: 'team', name: 'Review tools', client: 'claude' },
    { id: 'review-tools@copilot', kind: 'plugin', catalog: 'team', name: 'Review tools', client: 'copilot' },
  ];

  for (const kind of ['skill', 'agent', 'instruction', 'plugin']) {
    assert.deepEqual(
      filterCatalogResources(resources, { kind }).map(({ kind: actual }) => actual),
      [kind, ...(kind === 'plugin' ? ['plugin'] : [])],
    );
  }
  assert.deepEqual(
    filterCatalogResources(resources, { query: 'POLICY' }).map(({ id }) => id),
    ['review-policy'],
  );
  assert.deepEqual(
    filterCatalogResources(resources, { license: 'Apache-2.0' }).map(({ id }) => id),
    ['review'],
  );
});

test('a license filter matches one license of an expression, a custom reference, or the whole expression', () => {
  const reference = 'DocumentRef-upstream:LicenseRef-custom';
  const expression = `${reference} WITH GCC-exception-2.0`;
  const resources = [
    { id: 'custom', kind: 'skill', licenseStatus: expression, licenseSpdx: expression },
    { id: 'choice', kind: 'agent', licenseStatus: 'MIT OR Apache-2.0', licenseSpdx: 'MIT OR Apache-2.0' },
    { id: 'unknown', kind: 'instruction', licenseStatus: 'not-declared' },
  ];
  for (const [license, id] of [
    [reference, 'custom'],
    [expression, 'custom'],
    [' MIT ', 'choice'],
    ['MIT OR Apache-2.0', 'choice'],
    ['not-declared', 'unknown'],
  ]) {
    assert.deepEqual(
      filterCatalogResources(resources, { license }).map((resource) => resource.id),
      [id],
      license,
    );
  }
});

test('catalog discovery filters tags and status independently and together', () => {
  const resources = [
    { id: 'release-skill', kind: 'skill', tags: ['release'], status: 'stable' },
    { id: 'release-agent', kind: 'agent', tags: ['release'], status: 'experimental' },
    { id: 'policy-instruction', kind: 'instruction', tags: ['release', 'policy'], status: 'stable' },
  ];

  assert.deepEqual(
    filterCatalogResources(resources, { tag: 'release' }).map(({ id }) => id),
    ['release-skill', 'release-agent', 'policy-instruction'],
  );
  assert.deepEqual(
    filterCatalogResources(resources, { status: 'stable' }).map(({ id }) => id),
    ['release-skill', 'policy-instruction'],
  );
  assert.deepEqual(
    filterCatalogResources(resources, { tag: 'release', status: 'stable' }).map(({ id }) => id),
    ['release-skill', 'policy-instruction'],
  );
  assert.deepEqual(
    filterCatalogResources(resources, { status: 'experimental' }).map(({ id }) => id),
    ['release-agent'],
  );
});

test('dashboard plugin discovery groups only offers with verified identical indexed packages', () => {
  const offers = [
    {
      id: 'review@claude',
      name: 'Review',
      client: 'claude',
      catalog: 'team',
      packagePath: 'plugins/review',
      ref: 'a1',
    },
    {
      id: 'review@copilot',
      name: 'Review',
      client: 'copilot',
      catalog: 'team',
      packagePath: 'plugins/review',
      ref: 'a1',
    },
    { id: 'review@omp', name: 'Review', client: 'omp', catalog: 'team', packagePath: 'plugins/review', ref: 'b2' },
    { id: 'unknown@claude', name: 'Unknown', client: 'claude', catalog: 'team', packagePath: null, ref: 'a1' },
  ];

  const groups = groupPluginOffers(offers);
  assert.equal(groups.length, 3);
  assert.deepEqual(
    groups[0].offers.map(({ client }) => client),
    ['claude', 'copilot'],
  );
  assert.deepEqual(
    groups[1].offers.map(({ client }) => client),
    ['omp'],
  );
  assert.deepEqual(
    groups[2].offers.map(({ client }) => client),
    ['claude'],
  );
});
