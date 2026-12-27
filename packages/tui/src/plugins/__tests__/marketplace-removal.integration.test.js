import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

import { down, lastFrame, openDashboard, screen, send, waitFor } from '../../__tests__/dashboard-harness.js';
import { fakeClients } from '../../__tests__/fake-clients.js';

// The second framed text of every line, unwrapped: the details of the page, or the dialog drawn over it.
const shown = (io) =>
  screen(io)
    .map((line) => line.split('│')[2] ?? '')
    .join(' ')
    .replace(/\s+/g, ' ');

async function openManagement(t, state, first) {
  const PATH = await fakeClients(t, state);
  const io = await openDashboard(t, 140, 50, { env: { PATH } });
  await send(io, 'm');
  await waitFor(io, /No installed native/);
  await send(io, 'g');
  await waitFor(io, first);
  const removals = async () =>
    (await readFile(join(PATH, 'calls.log'), 'utf8')).split('\n').filter((call) => call.includes('marketplace remove'));
  // Removing shows nothing while the client runs its commands: only its log tells when it is done.
  const removal = async () => {
    const deadline = performance.now() + 3_000;
    while (!(await removals()).length && performance.now() < deadline) await delay(10);
    return removals();
  };
  return { io, removals, removal };
}

test('a built-in marketplace offers no removal, and the others of its client still do', async (t) => {
  const state = { copilot: { markets: ['core', 'team'], builtIn: ['core'] } };
  const { io, removal } = await openManagement(t, state, /› core/);
  assert.match(shown(io), /1\. Refresh Copilot 2\. \[ \] Claude/);
  assert.doesNotMatch(shown(io), /Remove Copilot/);

  await send(io, down);
  await send(io, '2');
  await waitFor(io, /Confirm marketplace action/);
  assert.match(shown(io), /Copilot can refuse removal while plugins from this marketplace are installed\./);
  await send(io, 'y');
  assert.deepEqual(await removal(), ['copilot plugin marketplace remove team']);
});

test('removing a Claude marketplace warns about its plugins and their data before consent', async (t) => {
  const { io, removals, removal } = await openManagement(t, { claude: { markets: ['acme'] } }, /› acme/);
  const warning = /If it is the last declaration, Claude can uninstall plugins and delete their saved data\./;
  await send(io, '2');
  await waitFor(io, /Confirm marketplace action/);
  assert.match(shown(io), warning);
  await send(io, 'n');
  assert.doesNotMatch(lastFrame(io), /Confirm marketplace action/);
  assert.deepEqual(await removals(), []);

  await send(io, '2');
  await waitFor(io, /Confirm marketplace action/);
  assert.match(shown(io), warning);
  assert.deepEqual(await removals(), []);
  await send(io, 'y');
  assert.match((await removal()).join('\n'), /^claude plugin marketplace remove acme\b.*$/);
});
