import assert from 'node:assert/strict';
import test from 'node:test';

import { installedClients, installedScope, offerState } from '../installed.js';

const offer = (client) => ({ client, id: 'flow@team', marketplace: 'team', repository: 'Fixture/team-tools' });
const inventory = {
  plugins: [
    { client: 'claude', id: 'flow@team', installed: true, scope: 'user', enabled: true, version: '1.2.0' },
    { client: 'omp', id: 'flow@team', installed: true },
    { client: 'copilot', id: 'flow@team', installed: true, status: 'Project declaration', scope: 'project' },
  ],
  marketplaces: [
    { client: 'claude', name: 'team', source: 'https://github.com/fixture/team-tools.git' },
    { client: 'omp', name: 'team', source: 'someone/else' },
  ],
  clients: [
    { client: 'claude', issues: ['Marketplaces unavailable: timeout'] },
    { client: 'omp', issues: [] },
    { client: 'copilot', issues: [] },
  ],
  copilotProjectPlugins: ['flow@team'],
};

test('the state of a plugin names its scope, or why it is not known', () => {
  const text = (client, from) => offerState(offer(client), from).text;
  assert.equal(text('claude', inventory), 'Installed (user, enabled, 1.2.0)');
  assert.equal(text('omp', inventory), 'Native marketplace points to a different source');
  assert.equal(text('copilot', inventory), 'Not installed · Declared in project settings');
  assert.equal(text('claude', undefined), 'Checking native inventory…');
  assert.equal(text('claude', null), 'Inventory unavailable');
  const unread = { ...inventory, clients: [{ client: 'claude', issues: ['Installed plugins unavailable: ENOENT'] }] };
  assert.equal(text('claude', unread), 'Inventory unavailable');
});

test('a plugin counts the clients that have it, and marks those that cannot tell', () => {
  const count = (clients, from = inventory) => installedClients({ offers: clients.map(offer) }, from);
  assert.equal(count(['claude', 'copilot']), '1/2');
  assert.equal(count(['claude', 'copilot', 'omp']), '1/3 ?');
  assert.equal(count(['omp']), '?');
  assert.equal(count(['claude'], null), '?');
});

test('a resource is installed in the scopes whose inventory holds it', () => {
  const resource = { key: 'k', catalog: 'Fixture', kind: 'skill', id: 'review' };
  const copy = { managed: true, catalog: 'Fixture', kind: 'skill', id: 'review' };
  assert.equal(installedScope(resource, { scope: 'project', current: [copy], other: [{ sourceKey: 'k' }] }), 'both');
  assert.equal(installedScope(resource, { scope: 'project', current: [copy], other: [] }), 'project');
  assert.equal(installedScope(resource, { scope: 'project', current: [], other: [copy] }), 'user');
  assert.equal(installedScope(resource, { scope: 'user', current: [{ ...copy, managed: false }] }), undefined);
});
