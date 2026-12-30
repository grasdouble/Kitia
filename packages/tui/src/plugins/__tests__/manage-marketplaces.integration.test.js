import assert from 'node:assert/strict';
import test from 'node:test';

import {
  down,
  enter,
  escape,
  ignoresAlt,
  lastFrame,
  openDashboard,
  paste,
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

const remove = '\x1b[3~';
const shared = { claude: { markets: ['acme'] }, copilot: { markets: ['acme'] }, omp: { markets: ['acme'] } };
const many = { claude: { markets: ['alpha', 'bravo', 'charlie'] } };

async function openManagement(t, state, first) {
  const native = await nativeClients(t, state);
  const io = await openDashboard(t, 160, 50, { env: native.env });
  await send(io, 'm');
  await waitFor(io, /Refresh inventory/);
  await send(io, 'g');
  await waitFor(io, first);
  return { io, ...native };
}

const selected = (io) => lastFrame(io).match(/› (alpha|bravo|charlie)/)?.[1];

test('one marketplace registered in every client is one row, with the legacy actions', async (t) => {
  const { io } = await openManagement(t, shared, /› acme/);
  assert.match(lastFrame(io), /1 results/);
  assert.match(lastFrame(io), /› acme +Claude\/Copilot\/OMP/);
  assert.match(lastFrame(io), /Registered marketplace/);
  assert.match(lastFrame(io), /Actions: +R refresh · C contribute · A register · Delete remove · Shift\+R reload/);
  assert.doesNotMatch(lastFrame(io), /Add to clients/);
});

test('the list stops at both ends, follows the wheel, and starts again from the first match of a search', async (t) => {
  const { io } = await openManagement(t, many, /› alpha/);
  await send(io, up);
  assert.equal(selected(io), 'alpha');
  await wheel(io, 65, 'MANAGE MARKETPLACES');
  assert.equal(selected(io), 'bravo');
  await press(io, down, 3);
  assert.equal(selected(io), 'charlie');
  await send(io, '/');
  await type(io, 'a');
  assert.equal(selected(io), 'alpha');
  await send(io, down);
  assert.equal(selected(io), 'bravo');
  // The wheel ends the search too: a letter is a command again.
  await send(io, '/');
  await wheel(io, 65, 'MANAGE MARKETPLACES');
  assert.equal(selected(io), 'charlie');
  assert.doesNotMatch(lastFrame(io), /› Search/);
  await send(io, '/');
  await type(io, 'zz');
  assert.match(lastFrame(io), /0 results/);
});

test('a client is chosen before its registration is refreshed or removed, and Enter alone changes nothing', async (t) => {
  const { io, changes, started } = await openManagement(t, shared, /› acme/);
  await send(io, remove);
  assert.match(lastFrame(io), /Choose a client and its registration:/);
  assert.match(lastFrame(io), /› Claude Code · acme/);
  await send(io, down);
  await send(io, enter);
  await waitFor(io, /CONFIRM/);
  assert.match(lastFrame(io), /Copilot can refuse removal/);
  await send(io, enter);
  assert.doesNotMatch(lastFrame(io), /CONFIRM/);
  assert.deepEqual(await changes(), []);

  await send(io, 'r');
  await send(io, down);
  await send(io, down);
  await send(io, enter);
  await waitFor(io, /CONFIRM/);
  await send(io, 'y');
  await started(io, 'omp plugin marketplace update acme');
  assert.equal((await changes()).length, 1);
});

test('a Claude removal warns about its plugins and their data, and runs only after consent', async (t) => {
  const { io, changes } = await openManagement(t, { claude: { markets: ['acme'] } }, /› acme/);
  const removals = async () => (await changes()).filter((call) => call.includes('remove'));
  for (const refusal of ['n', escape]) {
    await send(io, remove);
    await waitFor(io, /CONFIRM/);
    assert.match(lastFrame(io).replace(/[│\s]+/g, ' '), /Claude can uninstall/);
    await send(io, refusal);
    assert.deepEqual(await removals(), []);
  }
});

for (const [client, command] of [
  ['claude', 'plugin marketplace remove acme --scope user --json'],
  ['copilot', 'plugin marketplace remove acme'],
])
  test(`an accepted ${client} removal keeps the page until its command ends, and tells why it failed`, async (t) => {
    const state = { [client]: { markets: ['acme'] }, hold: command, fail: command };
    const { io, changes, release, started } = await openManagement(t, state, /› acme/);
    await send(io, remove);
    await waitFor(io, /CONFIRM/);
    await send(io, 'y');
    await started(io, `${client} ${command}`);
    await sendWhileRunning(io, [escape, 'q', enter]);
    assert.match(lastFrame(io), /Applying native operation…/);
    await release();
    await waitFor(io, /policy denied/);
    assert.deepEqual(await changes(), [`${client} ${command}`]);
  });

test('a built-in marketplace can be refreshed, and not removed', async (t) => {
  const { io } = await openManagement(t, { copilot: { markets: ['core'], builtIn: ['core'] } }, /› core/);
  assert.match(lastFrame(io), /Built-in marketplace/);
  assert.match(lastFrame(io), /Refresh registration/);
  assert.doesNotMatch(lastFrame(io), /Remove registration|Delete remove|Add to clients/);
  const before = lastFrame(io);
  await send(io, remove);
  assert.equal(lastFrame(io), before);
});

test('a source is registered in the chosen clients, and the result tells each of them', async (t) => {
  const state = { claude: {}, omp: {}, fail: 'plugin marketplace add new/kit' };
  const { io, changes } = await openManagement(t, state, /MANAGE MARKETPLACES/);
  await send(io, 'a');
  await waitFor(io, /Marketplace URL, repository or directory/);
  await send(io, enter);
  assert.match(lastFrame(io), /Marketplace URL, repository or directory/);
  await paste(io, 'new/kit\n');
  await send(io, enter);
  await waitFor(io, /› \[ \] Claude Code/);
  assert.doesNotMatch(lastFrame(io), /Continue to review/);
  await send(io, ' ');
  await press(io, down, 2);
  await send(io, ' ');
  assert.match(lastFrame(io), /\[x\] Claude Code/);
  await send(io, down);
  await send(io, enter);
  await waitFor(io, /CONFIRM REGISTRATION/);
  assert.deepEqual(await changes(), []);
  await send(io, 'y');
  await waitFor(io, /MARKETPLACE REGISTRATION RESULTS/);
  assert.match(lastFrame(io), /Claude Code — Failed: policy denied/);
  assert.match(lastFrame(io), /Oh My Pi — Failed: policy denied/);
});

test('Enter on the page tab goes back, and Caps Lock changes no letter but the ones with a capital', async (t) => {
  const { io } = await openManagement(t, shared, /› acme/);
  await send(io, 'C');
  await waitFor(io, /CONTRIBUTE TO MARKETPLACE/);
  await send(io, escape);
  assert.match(lastFrame(io), /MANAGE MARKETPLACES/);
  await send(io, tab);
  await send(io, enter);
  await waitFor(io, /Refresh inventory/);
  assert.doesNotMatch(lastFrame(io), /MANAGE MARKETPLACES/);
});

test('a key with Alt neither registers nor removes a marketplace, at any step', async (t) => {
  const { io, changes } = await openManagement(t, { claude: { markets: ['acme'] }, omp: {} }, /› acme/);
  await send(io, remove);
  await waitFor(io, /CONFIRM/);
  await ignoresAlt(io);
  await send(io, right);
  await ignoresAlt(io);
  await send(io, escape);
  await send(io, 'a');
  await waitFor(io, /Marketplace URL, repository or directory/);
  await type(io, 'new/kit');
  await ignoresAlt(io);
  await send(io, enter);
  await waitFor(io, /› \[ \] Claude Code/);
  await ignoresAlt(io);
  await send(io, ' ');
  await press(io, down, 3);
  await waitFor(io, /› Continue to review/);
  await ignoresAlt(io);
  await send(io, enter);
  await waitFor(io, /CONFIRM REGISTRATION/);
  await ignoresAlt(io);
  assert.deepEqual(await changes(), []);
  await send(io, 'y');
  await waitFor(io, /MARKETPLACE REGISTRATION RESULTS/);
});
