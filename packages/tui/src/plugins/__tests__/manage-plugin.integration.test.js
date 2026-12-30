import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

import {
  click,
  down,
  enter,
  escape,
  lastFrame,
  openDashboard,
  right,
  send,
  sendWhileRunning,
  tab,
  up,
  waitFor,
  wheel,
} from '../../__tests__/dashboard-harness.js';
import { nativeClients } from '../../__tests__/native-client.js';

const pageDown = '\x1b[6~';

async function openInstalled(t, state, plugins = ['tool@acme', 'other@acme']) {
  const native = await nativeClients(t, { claude: { markets: ['acme'], plugins }, ...state });
  const io = await openDashboard(t, 160, 50, { env: native.env });
  await send(io, 'm');
  await waitFor(io, plugins.length ? /› +tool@acme \[claude\]/ : /No matching resources\./);
  return { ...native, io };
}

// Opens the review of the action that many places after Update.
async function review(io, action) {
  await send(io, enter);
  await waitFor(io, /MANAGE PLUGIN/);
  await send(io, enter);
  for (let step = 0; step < action; step += 1) await send(io, down);
  await send(io, enter);
  await click(io, 'REVIEW');
}

test('Enter opens the actions of an installed plugin, and its review starts on Cancel', async (t) => {
  const { io, changes } = await openInstalled(t);
  await send(io, enter);
  await waitFor(io, /MANAGE PLUGIN/);
  assert.match(lastFrame(io), /Claude Code · user/);
  await send(io, enter);
  assert.match(lastFrame(io), /✓ Update/);
  for (const name of [/│ +Disable +│/, /│ +Uninstall +│/]) assert.match(lastFrame(io), name);
  // Escape closes the open list only.
  await send(io, escape);
  assert.match(lastFrame(io), /MANAGE PLUGIN/);
  assert.doesNotMatch(lastFrame(io), /✓ Update/);
  await send(io, tab);
  await send(io, enter);
  await waitFor(io, /CONFIRM UPDATE/);
  await send(io, enter);
  assert.match(lastFrame(io), /MANAGE PLUGIN/);
  assert.deepEqual(await changes(), []);

  await click(io, 'REVIEW');
  await waitFor(io, /│ CANCEL │ │ UPDATE │/);
  await send(io, right);
  await send(io, enter);
  await waitFor(io, /PLUGIN ACTION COMPLETE/);
  assert.deepEqual(await changes(), ['claude plugin update tool@acme --scope user --json']);
  await send(io, escape);
  assert.match(lastFrame(io), /› +tool@acme \[claude\]/);
  assert.doesNotMatch(lastFrame(io), /PLUGIN ACTION|MANAGE PLUGIN/);
});

test('uninstalling a Claude plugin warns about its saved data', async (t) => {
  const { io, changes } = await openInstalled(t);
  await review(io, 3);
  await waitFor(io, /CONFIRM UNINSTALL/);
  assert.match(lastFrame(io), /Native uninstall can delete saved plugin data\./);
  await send(io, 'n');
  assert.deepEqual(await changes(), []);
});

test('a long command is read to its end before it can be approved', async (t) => {
  const steps = Array.from({ length: 60 }, (_, index) => `npx step-${index + 1} --with-a-rather-long-argument=value`);
  const approval = { command: steps.join(' && '), sha256: 'bf'.repeat(32) };
  const { io, changes } = await openInstalled(t, { approval });
  await review(io, 0);
  await waitFor(io, /CONFIRM UPDATE/);
  await send(io, 'y');
  await waitFor(io, /NATIVE APPROVAL REQUIRED/);
  assert.match(lastFrame(io), /Page 1\/\d/);
  assert.match(lastFrame(io), /PGUP \/ PGDN PAGE · ESC BACK/);
  assert.doesNotMatch(lastFrame(io), /APPROVE │/);
  await send(io, 'y');
  // The page behind takes no key and no click.
  await send(io, 'i');
  await click(io, 'Catalog 0');
  assert.match(lastFrame(io), /Page 1\/\d/);
  assert.equal((await changes()).length, 1);
  const pages = Number(/Page 1\/(\d)/.exec(lastFrame(io))[1]);
  for (let page = 1; page < pages; page += 1) await send(io, page % 2 ? pageDown : down);
  assert.match(lastFrame(io), /step-60/);
  assert.match(lastFrame(io), /│ CANCEL │ │ APPROVE │/);
  await send(io, up);
  assert.doesNotMatch(lastFrame(io), /APPROVE │/);
  await send(io, down);
  await send(io, 'y');
  await waitFor(io, /PLUGIN ACTION COMPLETE/);
  assert.match((await changes()).at(-1), new RegExp(`--accept-command ${approval.sha256}$`));
});

test('an update keeps the screen until it ends, and then tells why it failed', async (t) => {
  const command = 'plugin update';
  const { io, changes, release, started } = await openInstalled(t, { hold: command, fail: command });
  await review(io, 0);
  await waitFor(io, /CONFIRM UPDATE/);
  await send(io, 'y');
  await started(io, 'plugin update tool@acme');
  const keys = [escape, 'q', '1', '2', 'i', 'm', 'a', 'g', 'r', 'f', '?', down, pageDown, tab, enter, escape];
  await sendWhileRunning(io, keys);
  await click(io, 'Catalog 0');
  assert.match(lastFrame(io), /Applying native plugin action\.\.\./);
  assert.equal((await changes()).length, 1);
  await release();
  await waitFor(io, /PLUGIN ACTION FAILED/);
  assert.match(lastFrame(io), /policy denied/);
  await send(io, enter);
  assert.match(lastFrame(io), /› +tool@acme/);
});

test('Ctrl+C leaves the dashboard while a native command is running', async (t) => {
  const { io, started } = await openInstalled(t, { hold: 'plugin update' });
  await review(io, 0);
  await waitFor(io, /CONFIRM UPDATE/);
  await send(io, 'y');
  await started(io, 'plugin update tool@acme');
  io.stdin.write('\x03');
  assert.equal(await Promise.race([io.completion, delay(2_000, 'still open')]), 0);
});

test('Enter manages the plugin from the scope or a resting search, but not from the order', async (t) => {
  const { io } = await openInstalled(t);
  // The tab bar, the scope, the search, then the order.
  for (const [stops, opens] of [
    [1, true],
    [2, true],
    [3, true],
    [4, false],
  ]) {
    for (let stop = 0; stop < stops; stop += 1) await send(io, tab);
    await send(io, enter);
    assert.equal(/MANAGE PLUGIN/.test(lastFrame(io)), opens, `after ${stops} Tab`);
    // The control that opened the dialog stays marked behind it.
    if (stops === 1) assert.match(lastFrame(io), /› Marketplace/);
    if (opens) await send(io, escape);
    await send(io, escape);
  }
});

test('the search and the order are shared with the installed resources, and D hides the details', async (t) => {
  const { io } = await openInstalled(t);
  await send(io, 'f');
  for (const character of 'other') await send(io, character);
  await send(io, enter);
  assert.match(lastFrame(io), /› +other@acme/);
  assert.doesNotMatch(lastFrame(io), /tool@acme/);
  await send(io, 'i');
  await waitFor(io, /INSTALLED RESOURCES/);
  assert.match(lastFrame(io), /│ other +│/);
  await send(io, 'm');
  await waitFor(io, /› +other@acme/);
  await send(io, 'd');
  assert.doesNotMatch(lastFrame(io), /DETAILS/);
  assert.match(lastFrame(io), /│ Manage plugin │/);
});

test('the installed plugins wrap with the arrows and stop at both ends with the wheel', async (t) => {
  const { io } = await openInstalled(t, {}, ['tool@acme', 'other@acme', 'last@acme']);
  const selected = () => /› +(\w+)@acme/.exec(lastFrame(io))[1];
  await send(io, up);
  assert.equal(selected(), 'last');
  await wheel(io, 65, 'RESOURCE');
  assert.equal(selected(), 'last');
  await send(io, down);
  assert.equal(selected(), 'tool');
  await wheel(io, 64, 'RESOURCE');
  assert.equal(selected(), 'tool');
  await wheel(io, 65, 'RESOURCE');
  assert.equal(selected(), 'other');
});

test('an inventory that a client cannot give says that it is incomplete', async (t) => {
  const { io } = await openInstalled(t, { fail: 'plugin list' }, []);
  await waitFor(io, /Native plugin inventory is incomplete\. Open Marketplace \(M\) for details\./);
});

test('the rows tell the activation, the details the rest, and the search reads both', async (t) => {
  const { io } = await openInstalled(t, { copilot: { markets: ['acme'], plugins: ['tool@acme'] } });
  const words = () => lastFrame(io).replace(/[ │]+/g, ' ');
  assert.match(lastFrame(io), /› +tool@acme \[claude\] +plugin +Enabled/);
  assert.doesNotMatch(lastFrame(io), /no installed marketplace plugins|Installed native plugins/);
  assert.match(lastFrame(io), /CLIENT[\s\S]*Claude Code[\s\S]*SCOPE[\s\S]*user/);
  await send(io, pageDown);
  assert.match(lastFrame(io), /VERSION[\s\S]*1\.0/);
  assert.match(lastFrame(io), /│ acme +│/);
  await send(io, 'f');
  assert.doesNotMatch(lastFrame(io), /Manage Marketplace · R refresh/);
  for (const character of 'copilot') await send(io, character);
  assert.match(words(), /› tool@acme \[copilot\]/);
  assert.doesNotMatch(lastFrame(io), /tool@acme \[claude\]/);
  assert.match(words(), /profile/);
});
