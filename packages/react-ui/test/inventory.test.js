import assert from 'node:assert/strict';
import test from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { createInventoryView, createLatestRequestIdentity, requestLatestInventory } from '../src/inventory/index.js';

test('latest inventory identity ignores stale requests and preserves scan errors', async () => {
  const identity = createLatestRequestIdentity();
  let resolveProject;
  const projectRequest = requestLatestInventory(
    'project',
    () => new Promise((resolve) => (resolveProject = resolve)),
    identity,
  );
  const userRequest = await requestLatestInventory(
    'user',
    async () => ({ scope: 'user', items: ['user-only'] }),
    identity,
  );

  resolveProject({ scope: 'project', items: ['project-only'] });
  const projectResult = await projectRequest;

  assert.equal(identity.isLatest(userRequest.request, 'user'), true);
  assert.equal(identity.isLatest(projectResult.request, 'project'), false);
  assert.deepEqual(userRequest.result.items, ['user-only']);

  const failedRequest = await requestLatestInventory(
    'user',
    async () => {
      throw new Error('root unavailable');
    },
    identity,
  );

  assert.match(failedRequest.error.message, /root unavailable/);
  identity.invalidate();
  assert.equal(identity.isLatest(failedRequest.request, 'user'), false);
});
test('shared inventory view keeps scope, filter, rescan, and filtered items in order', () => {
  const calls = [];
  const InventoryView = createInventoryView({
    Section: 'section',
    Heading: 'h1',
    Scope: ({ value }) => createElement('p', null, `Scope: ${value}`),
    Filter: ({ value }) => createElement('p', null, `Filter: ${value}`),
    Refresh: ({ onActivate }) => createElement('button', { onClick: onActivate }, 'Rescan'),
    List: 'ul',
    Item: 'li',
    State: ({ state, count }) => createElement('p', null, `${state}: ${count}`),
  });
  const output = renderToStaticMarkup(
    createElement(InventoryView, {
      scope: 'project',
      onScopeChange: () => calls.push('scope'),
      filter: 'alp',
      onFilterChange() {},
      items: ['Alpha skill', 'Beta agent'],
      onRefresh: () => calls.push('refresh'),
      state: 'ready',
    }),
  );

  assert.ok(output.indexOf('Inventory') < output.indexOf('Scope: project'));
  assert.ok(output.indexOf('Scope: project') < output.indexOf('Filter: alp'));
  assert.ok(output.indexOf('Filter: alp') < output.indexOf('Rescan'));
  assert.ok(output.indexOf('Rescan') < output.indexOf('Alpha skill'));
  assert.ok(!output.includes('Beta agent'));
  assert.match(output, /ready: 1/);
});
