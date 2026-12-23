import assert from 'node:assert/strict';
import test from 'node:test';

import { renderToStaticMarkup } from 'react-dom/server';

import {
  createNativePluginActions,
  loadNativePluginInventory,
  mutateNativePluginCommand,
  renderNativePluginPage,
} from '../native.js';

test('Web native plugin actions load inventory and require the exact native approval before retry', async () => {
  const requests = [];
  const digest = 'b'.repeat(64);
  const approval = { digest, command: 'claude plugin install review@team' };
  const fetcher = async (_url, options) => {
    requests.push(JSON.parse(options.body));
    return requests.length === 1
      ? Response.json({ approvalRequired: approval }, { status: 409 })
      : Response.json({ result: { ok: true, message: 'installed' } });
  };
  const prompts = [];
  const result = await mutateNativePluginCommand(
    { operation: 'install', client: 'claude', id: 'review@team', scope: 'user' },
    {
      fetcher,
      async confirm(prompt) {
        prompts.push(prompt);
        return true;
      },
    },
  );

  assert.deepEqual(result, { result: { ok: true, message: 'installed' } });
  assert.deepEqual(requests, [
    { operation: 'install', client: 'claude', id: 'review@team', scope: 'user', consent: true },
    { operation: 'install', client: 'claude', id: 'review@team', scope: 'user', consent: true, approval },
  ]);
  assert.deepEqual(prompts, [
    { operation: 'install', client: 'claude', id: 'review@team', scope: 'user' },
    { operation: 'install', client: 'claude', id: 'review@team', scope: 'user', approval, exactApproval: true },
  ]);
});

test('Web native plugin action factory reads inventory through its injected fetcher', async () => {
  const fetcher = async (url) => {
    assert.equal(url, '/api/plugins/native');
    return Response.json({ plugins: [{ id: 'review@team', client: 'claude', scope: 'user' }] });
  };
  assert.deepEqual(await loadNativePluginInventory(fetcher), {
    plugins: [{ id: 'review@team', client: 'claude', scope: 'user' }],
  });
  assert.equal(typeof createNativePluginActions({ fetcher }).mutate, 'function');
});

test('Web native plugin page renders scoped inventory and grouped package target selectors', () => {
  const html = renderToStaticMarkup(
    renderNativePluginPage({
      plugins: [{ client: 'claude', id: 'review@team', scope: 'project', operations: ['update', 'disable'] }],
      clients: ['claude', 'copilot'],
      group: {
        name: 'Review',
        offers: [
          { id: 'review@claude', name: 'Review', client: 'claude' },
          { id: 'review@copilot', name: 'Review', client: 'copilot' },
        ],
      },
      targets: [
        { id: 'review@claude', client: 'claude', scope: 'user' },
        { id: 'review@copilot', client: 'copilot', scope: 'project' },
      ],
      onAction() {},
      inspect() {},
      onInstall() {},
    }),
  );
  assert.match(html, /Claude · project/);
  assert.match(html, /update/);
  assert.match(html, /disable/);
  assert.match(html, /Review · package targets/);
  assert.match(html, /claude scope/);
  assert.match(html, /Install selected targets/);
});

test('Web native plugin mutation stops when either consent prompt is declined', async () => {
  let requests = 0;
  const fetcher = async () => {
    requests += 1;
    return Response.json(
      { approvalRequired: { digest: 'c'.repeat(64), command: 'claude plugin update review@team' } },
      { status: 409 },
    );
  };
  const confirmations = [];
  const result = await mutateNativePluginCommand(
    { operation: 'update', client: 'claude', id: 'review@team', scope: 'user' },
    {
      fetcher,
      async confirm(prompt) {
        confirmations.push(prompt);
        return confirmations.length === 1;
      },
    },
  );

  assert.deepEqual(result, { cancelled: true });
  assert.equal(requests, 1);
  assert.equal(confirmations.length, 2);
});
