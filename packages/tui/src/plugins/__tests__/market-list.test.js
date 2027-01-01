import assert from 'node:assert/strict';
import test from 'node:test';

import { arrangeMarketplaces, groupMarketplaces, missingClients, removableRegistrations } from '../market-list.js';
import { listingIssues } from '../offer-list.js';

const market = (client, source, extra) => ({ client, registrationId: 'team', name: 'team', source, ...extra });
const catalogs = [
  { recognizedId: 'github:acme/team', name: 'team', source: 'acme/team', catalog: 'Tools' },
  { recognizedId: 'github:acme/team', name: 'team', source: 'acme/team', catalog: 'More' },
];

test('one source is one row for all its clients, with the catalogs that name it', () => {
  const registered = [
    market('claude', 'acme/team'),
    market('copilot', 'GitHub: acme/team'),
    market('omp', 'https://github.com/acme/team'),
  ];
  const [row, ...others] = groupMarketplaces(registered, catalogs);
  assert.deepEqual(others, []);
  assert.equal(row.registrations.length, 3);
  assert.deepEqual([row.source, row.catalogs, missingClients(row)], ['acme/team', ['Tools', 'More'], []]);

  const [unregistered] = groupMarketplaces([], catalogs);
  assert.deepEqual([unregistered.target, unregistered.registrations], ['https://github.com/acme/team', []]);
  assert.deepEqual(missingClients(unregistered), ['claude', 'copilot', 'omp']);
});

test('only a source that another client can register is offered to it', () => {
  const missing = (source, extra) => missingClients(groupMarketplaces([market('claude', source, extra)], [])[0]);
  assert.deepEqual(missing('acme/team'), ['copilot', 'omp']);
  assert.deepEqual(missing('/work/team'), ['copilot', 'omp']);
  assert.deepEqual(missing('acme/team # v1'), []);
  assert.deepEqual(missing('acme/team', { builtIn: true }), []);
  const [ssh] = groupMarketplaces([market('claude', 'git@github.com:acme/team.git')], []);
  assert.equal(ssh.target, 'git@github.com:acme/team.git');
});

test('a built-in marketplace keeps its row, and cannot be removed', () => {
  const registered = [market('claude', 'acme/team'), market('copilot', 'acme/team', { builtIn: true })];
  assert.equal(groupMarketplaces(registered, []).length, 2);
  const [shared, ...others] = groupMarketplaces(registered, catalogs);
  assert.deepEqual(others, []);
  assert.deepEqual(
    removableRegistrations(shared).map(({ client }) => client),
    ['claude'],
  );
});

test('a marketplace is found by its source, its catalog and its client, and ordered by its clients', () => {
  const rows = groupMarketplaces(
    [market('omp', 'acme/zeta', { name: 'zeta' }), market('claude', 'acme/yak', { name: 'yak' })],
    catalogs,
  );
  const names = (query, sort = 'marketplace') => arrangeMarketplaces(rows, { query, sort }).map(({ name }) => name);
  assert.deepEqual(names(''), ['team', 'yak', 'zeta']);
  assert.deepEqual(names('', 'clients'), ['team', 'yak', 'zeta']);
  assert.deepEqual([names('acme/ya'), names('tools'), names('oh my')], [['yak'], ['team'], ['zeta']]);
});

test('an issue is one line', () => {
  const inventory = { clients: [{ client: 'omp', issues: ['Marketplaces unavailable: bad cache\nsecond line'] }] };
  const unavailable = [{ client: 'omp', name: 'team', error: new Error('bad manifest\nin team') }];
  assert.deepEqual(listingIssues({ inventory, unavailable }), [
    'Oh My Pi: Marketplaces unavailable: bad cache second line',
    'Oh My Pi · team: bad manifest in team',
  ]);
});
