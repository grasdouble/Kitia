import assert from 'node:assert/strict';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

import { render } from 'ink';
import { createElement as h } from 'react';

import {
  click,
  down,
  enter,
  escape,
  lastFrame,
  openDashboard,
  press,
  right,
  send,
  sendWhileRunning,
  tab,
  type,
  up,
  waitFor,
  wheel,
} from '../../__tests__/dashboard-harness.js';
import { nativeClients } from '../../__tests__/native-client.js';
import { quiet } from '../../__tests__/quiet.js';
import { Frame } from '../../dashboard/primitives.js';
import { PreviewOffer } from '../offer-actions.js';

const offers = ['tool@acme', 'alpha@acme', 'other@beta'];
const clients = {
  claude: { markets: ['acme', 'beta'], offers },
  copilot: { markets: ['acme'], offers: ['tool@acme'] },
};

async function openOffers(t, state) {
  const native = await nativeClients(t, { ...clients, git: {}, ...state });
  const io = await openDashboard(t, 160, 50, { env: native.env });
  await send(io, 'm');
  await waitFor(io, /Refresh inventory/);
  await send(io, 'a');
  await waitFor(io, /› tool +Claude\/Copilot/);
  return { ...native, io };
}

test('a plugin of several clients asks for the client, the scope, then the confirmation', async (t) => {
  const { io, changes } = await openOffers(t);
  assert.match(lastFrame(io), /MARKETPLACE OFFERS +3 results/);
  await send(io, enter);
  await waitFor(io, /Choose a client and its registration:/);
  assert.match(lastFrame(io), /› Claude Code · acme/);
  await send(io, down);
  await send(io, enter);
  await waitFor(io, /Choose install scope:/);
  assert.match(lastFrame(io), /› User/);
  // Copilot has two scopes, and the list wraps.
  await send(io, down);
  assert.match(lastFrame(io), /› Project/);
  assert.match(lastFrame(io), /Project writes a repository declaration/);
  await send(io, down);
  await send(io, enter);
  await waitFor(io, /CONFIRM INSTALL/);
  assert.match(lastFrame(io), /Client: GitHub Copilot CLI/);
  assert.match(lastFrame(io), /←\/→ choose · Y \/ Esc/);
  await send(io, enter);
  // Cancelling closes the whole installation.
  assert.doesNotMatch(lastFrame(io), /CONFIRM INSTALL|INSTALL OPTIONS|INSTALL PLUGIN/);
  assert.deepEqual(await changes(), []);

  await send(io, enter);
  await send(io, enter);
  await send(io, enter);
  await waitFor(io, /CONFIRM INSTALL/);
  // A key that turns pages goes back to Cancel, even on the only page.
  for (const key of [right, down, ' ']) await send(io, key);
  assert.doesNotMatch(lastFrame(io), /CONFIRM INSTALL/);
  assert.deepEqual(await changes(), []);

  await send(io, enter);
  await send(io, enter);
  await send(io, enter);
  await waitFor(io, /CONFIRM INSTALL/);
  await send(io, right);
  await send(io, enter);
  await waitFor(io, /MARKETPLACE ACTION COMPLETE/);
  assert.deepEqual(await changes(), ['claude plugin install tool@acme --scope user --json']);
});

test('an installation keeps its place until it ends, and its approval is not lost', async (t) => {
  const approval = { command: 'node configure.js', sha256: 'bf'.repeat(32) };
  const { io, changes, release, started } = await openOffers(t, { approval, hold: 'plugin install' });
  await send(io, down);
  // Only one client offers it: no client to choose.
  await send(io, enter);
  await waitFor(io, /Choose install scope:/);
  await send(io, enter);
  await waitFor(io, /CONFIRM INSTALL/);
  await send(io, 'y');
  await started(io, 'plugin install alpha@acme');
  await sendWhileRunning(io, [escape, 'q', 'i', 'm', 'r', 'p', '/', tab, enter, escape]);
  await click(io, 'Catalog 0');
  assert.match(lastFrame(io), /Applying native operation…/);
  await release();
  await waitFor(io, /APPROVE NATIVE COMMAND/);
  await send(io, 'y');
  await waitFor(io, /MARKETPLACE ACTION COMPLETE/);
  assert.match((await changes()).at(-1), new RegExp(`--accept-command ${approval.sha256}$`));
  assert.equal((await changes()).length, 2);
});

test('the offers are filtered by client and marketplace, and sorted', async (t) => {
  const { io } = await openOffers(t);
  await click(io, 'All marketplaces');
  await waitFor(io, /│ +beta +│/);
  await send(io, down);
  await send(io, down);
  await send(io, enter);
  await waitFor(io, /MARKETPLACE OFFERS +1 results/);
  await waitFor(io, /› other/);
  // Escape goes back to the installed plugins, and the filters are forgotten.
  await send(io, escape);
  await waitFor(io, /Refresh inventory/);
  await send(io, 'a');
  await waitFor(io, /MARKETPLACE OFFERS +3 results/);
  await click(io, 'All clients');
  await send(io, down);
  await send(io, down);
  await send(io, enter);
  await waitFor(io, /MARKETPLACE OFFERS +1 results/);
  await waitFor(io, /› tool +Copilot/);
  await send(io, '/');
  await type(io, 'nothing');
  await waitFor(io, /MARKETPLACE OFFERS +0 results/);
  // Escape only leaves the search.
  await send(io, escape);
  await waitFor(io, /│ nothing +│/);
});

test('the offers stop at both ends with the arrows, and follow the wheel', async (t) => {
  const { io } = await openOffers(t);
  const selected = () => lastFrame(io).match(/› (tool|alpha|other)/)?.[1];
  await press(io, up, 4);
  const first = selected();
  await wheel(io, 65, 'MARKETPLACE OFFERS');
  const second = selected();
  await press(io, down, 4);
  const last = selected();
  assert.equal(new Set([first, second, last]).size, 3);
  await wheel(io, 64, 'MARKETPLACE OFFERS');
  assert.equal(selected(), second);
  // An open filter keeps the wheel from the list.
  await click(io, 'All clients');
  await wheel(io, 64, 'MARKETPLACE OFFERS');
  assert.equal(selected(), second);
});

test('the issues of the clients open in a dialog', async (t) => {
  const { io } = await openOffers(t);
  await click(io, 'Client / marketplace issues');
  await waitFor(io, /NATIVE CLIENT AND MARKETPLACE ISSUES/);
  assert.match(lastFrame(io), /Oh My Pi/);
  await send(io, enter);
  assert.doesNotMatch(lastFrame(io), /NATIVE CLIENT AND/);
});

test('without any client, the list is empty and every client is reported', async (t) => {
  const native = await nativeClients(t, { git: {} });
  const io = await openDashboard(t, 160, 50, { env: native.env });
  await send(io, 'm');
  await waitFor(io, /Refresh inventory/);
  await send(io, 'a');
  // The marketplaces and the plugins of the three clients.
  await waitFor(io, /Client \/ marketplace issues \(6\)/);
  assert.match(lastFrame(io), /MARKETPLACE OFFERS +0 results/);
});

test('a source that cannot be read is told, and changes nothing', async (t) => {
  const { io, changes } = await openOffers(t);
  await send(io, 'p');
  await waitFor(io, /MARKETPLACE ACTION FAILED/);
  assert.match(lastFrame(io), /Cannot fetch the registered GitHub marketplace source/);
  await send(io, escape);
  assert.match(lastFrame(io), /› tool/);
  assert.deepEqual(await changes(), []);
});

test('the offers have no guide, and Enter on their tab goes back', async (t) => {
  const { io } = await openOffers(t);
  await send(io, '?');
  assert.match(lastFrame(io), /MARKETPLACE OFFERS/);
  assert.doesNotMatch(lastFrame(io), /1\/3/);
  await send(io, tab);
  assert.match(lastFrame(io), /› Marketplace/);
  await send(io, enter);
  await waitFor(io, /Refresh inventory/);
  await send(io, 'g');
  await waitFor(io, /MANAGE MARKETPLACES/);
  await send(io, '?');
  assert.match(lastFrame(io), /MANAGE MARKETPLACES/);
  assert.doesNotMatch(lastFrame(io), /1\/3|\? guide/);
});

test('a plugin taken from several packages asks which one to audit', async (t) => {
  const stdin = Object.assign(new PassThrough(), { isTTY: true, setRawMode: () => {} });
  const chunks = [];
  const sink = (keep) =>
    new Writable({
      write(chunk, _encoding, callback) {
        if (keep) chunks.push(chunk.toString());
        callback();
      },
    });
  const stdout = Object.assign(sink(true), { columns: 160, rows: 50, isTTY: true });
  const offer = (client, path) => ({
    path,
    manifest: 'marketplace.json',
    market: { client, name: 'acme' },
    plugin: { client, id: 'tool@acme' },
  });
  const [claude, copilot] = [offer('claude', 'plugins/a'), offer('copilot', 'plugins/b')];
  const issues = [{ market: { client: 'omp', name: 'acme' }, message: 'no manifest' }];
  const asked = [];
  const inspectOffers = async (offers, pin) => {
    asked.push([offers.length, pin]);
    if (!pin)
      return { issues, variants: [claude, copilot].map((entry, index) => ({ offers: [entry], pin: `pin${index}` })) };
    return {
      inspection: { root: 'https://github.com/acme/b' },
      offer: { ...copilot, repository: 'acme/b' },
      issues: [],
    };
  };
  const opened = [];
  const group = {
    offers: [claude, copilot].map((entry) => ({ ...entry, plugin: { ...entry.plugin, source: './tool' } })),
  };
  const instance = render(
    h(
      Frame,
      {},
      h(PreviewOffer, { group, inspectOffers, onInspected: (...report) => opened.push(report), onClose() {} }),
    ),
    { stdin, stdout, stderr: sink(false), interactive: true, patchConsole: false, exitOnCtrlC: false },
  );
  t.after(() => instance.unmount());
  const until = async (ready) => {
    const deadline = performance.now() + 10_000;
    while (!ready() && performance.now() < deadline) await delay(10);
    assert.ok(ready(), chunks.at(-1));
  };
  await until(() => chunks.some((chunk) => chunk.includes('Choose a verified package source:')));
  await quiet();
  stdin.write(down);
  await quiet();
  stdin.write(enter);
  await until(() => opened.length);
  assert.deepEqual(asked.at(-1), [1, 'pin1']);
  const [resource, inspection] = opened[0];
  assert.deepEqual(resource, { kind: 'plugin', catalog: 'acme', id: 'tool@acme' });
  assert.deepEqual(inspection.notices, [
    'Package source: https://github.com/acme/b',
    'Only committed package files were inspected, not marketplace configuration or remote services.',
    'Not previewed — Oh My Pi · acme: no manifest',
  ]);
});
