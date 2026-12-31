import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as turn } from 'node:timers/promises';

import { createElement as h } from 'react';

import {
  down,
  enter,
  escape,
  lastFrame,
  press,
  send,
  sendUntil,
  type,
  waitFor,
} from '../../__tests__/dashboard-harness.js';
import { openPage } from '../../__tests__/page-host.js';
import { ContributePlugin } from '../contribute.js';

const pageDown = '\x1b[6~';
const claude = { client: 'claude', name: 'team-tools', registrationId: 'team-tools' };
const omp = { client: 'omp', name: 'team-tools', registrationId: 'team-tools' };
const file = (path, change, extra) => ({ path, change, size: 12, digest: 'c'.repeat(64), ...extra });
const review = {
  base: 'a'.repeat(40),
  baseBranch: 'main',
  repository: 'https://github.com/acme/team-tools',
  pushRepository: 'https://github.com/me/team-tools',
  plannedFork: true,
  visibility: 'public',
  repositoryPath: 'plugins/fresh',
  files: [
    file('.claude-plugin/marketplace.json', 'modify', { text: '{}\n' }),
    file('plugins/fresh/plugin.json', 'add', { text: '{"name":"fresh"}\n', executable: true }),
    file('plugins/fresh/logo.png', 'delete', { text: null }),
  ],
};

function openFlow(t, { registrations = [claude], submission, files = review.files } = {}) {
  const io = { requests: [], submissions: [], closed: 0 };
  const actions = {
    async review(request) {
      io.requests.push(request);
      const pluginName = 'fresh';
      const proposed = { ...review, files };
      return { review: proposed, request: { ...request, pluginName }, title: 'Add fresh', body: 'A new plugin.' };
    },
    describe: async () => ({
      patches: new Map([['plugins/fresh/plugin.json', `@@ -0,0 +1,40 @@\n+{"name":"fresh"}${'\n+x'.repeat(40)}`]]),
      excluded: [],
    }),
    async submit(...args) {
      io.submissions.push(args);
      return submission ?? { submitted: true, pullRequest: { url: 'https://github.com/acme/team-tools/pull/7' } };
    },
  };
  const page = () => h(ContributePlugin, { registrations, actions, onClose: () => (io.closed += 1) });
  return Object.assign(io, openPage(t, page));
}

async function reachReview(io, show = () => send(io, enter)) {
  await send(io, enter);
  await waitFor(io, /Editable plugin directory \(not installed cache\)/);
  await type(io, '../fresh');
  await send(io, enter);
  await waitFor(io, /New repository package path/);
  await type(io, 'plugins/fresh');
  await show();
  await waitFor(io, /REVIEW MARKETPLACE CONTRIBUTION/);
}

test('a plugin is proposed step by step, and sent only from the end of its review', async (t) => {
  const io = openFlow(t, { registrations: [claude, omp] });
  await waitFor(io, /› Claude Code · team-tools/);
  await send(io, enter);
  await waitFor(io, /› Propose a new plugin/);
  await reachReview(io);
  assert.deepEqual(io.requests, [
    {
      kind: 'plugin',
      mode: 'add',
      client: 'claude',
      marketplace: 'team-tools',
      sourceDirectory: '../fresh',
      destination: 'plugins/fresh',
    },
  ]);
  let read = lastFrame(io);
  assert.doesNotMatch(read, /CREATE PULL REQUEST/);
  await send(io, 'y');
  assert.deepEqual(io.submissions, []);
  for (let page = 0; page < 4; page += 1) {
    await send(io, pageDown);
    read += lastFrame(io);
  }
  for (const text of [
    'Published resource: acme/team-tools:fresh',
    'Push repository: me/team-tools (public; create a',
    'MODIFY Manifest: .claude-plugin/marketplace.json',
    'ADD Package: plugin.json -> plugins/fresh/plugin.json',
    '+{"name":"fresh"}',
    'DELETE Marketplace: plugins/fresh/logo.png',
    'PR title: Add fresh',
  ])
    assert.ok(read.includes(text), `${text}\n${read}`);
  assert.match(lastFrame(io), /CREATE PULL REQUEST/);
  await send(io, 'y');
  await waitFor(io, /CONTRIBUTION SUBMITTED/);
  assert.match(lastFrame(io), /team-tools\/pull\/7/);
  assert.equal(io.submissions.length, 1);
  assert.equal(io.submissions[0][1], true);
});

test('an update names the plugin of the marketplace, and cancelling its review sends nothing', async (t) => {
  const io = openFlow(t);
  await send(io, down);
  await send(io, enter);
  await waitFor(io, /Editable plugin directory/);
  await type(io, 'edit');
  await send(io, enter);
  await waitFor(io, /Existing marketplace plugin name/);
  await type(io, 'review');
  await send(io, enter);
  await waitFor(io, /REVIEW MARKETPLACE CONTRIBUTION/);
  assert.deepEqual([io.requests[0].mode, io.requests[0].pluginName], ['update', 'review']);
  await press(io, pageDown, 4);
  await send(io, escape);
  assert.deepEqual([io.closed, io.submissions], [1, []]);
});

test('a source that changed after its review is told, and is not a success', async (t) => {
  const io = openFlow(t, { submission: { submitted: false, reason: 'stale-review' } });
  await reachReview(io);
  await press(io, pageDown, 4);
  await send(io, 'y');
  await waitFor(io, /The plugin source or marketplace changed/);
  assert.doesNotMatch(lastFrame(io), /CONTRIBUTION SUBMITTED/);
});

test('Y held before the review is drawn sends nothing', async (t) => {
  const io = openFlow(t, { files: review.files.slice(0, 1) });
  await send(io, enter);
  await reachReview(io, () => {
    io.stdin.write(enter);
    return sendUntil(io, 'y', /CREATE PULL REQUEST/, { pause: turn });
  });
  assert.deepEqual(io.submissions, []);
  await send(io, 'y');
  assert.equal(io.submissions.length, 1);
});
