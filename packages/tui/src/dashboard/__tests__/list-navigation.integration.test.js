import assert from 'node:assert/strict';
import test from 'node:test';

import {
  click,
  clickAt,
  down,
  enter,
  escape,
  ids,
  lastFrame,
  locate,
  openDashboard,
  press,
  send,
  tab,
  type,
  up,
  waitFor,
  wheel,
} from '../../__tests__/dashboard-harness.js';
import { fakeClients } from '../../__tests__/fake-clients.js';

const selected = (io) => lastFrame(io).match(/› +(local-\d\d) +skill/)?.[1];

async function openInventory(t) {
  const io = await openDashboard(t, 140, 50, { userSkills: ids('local', 3), env: { PATH: await fakeClients(t, {}) } });
  await waitFor(io, /›  local-01/);
  return io;
}

test('Installed inventory arrows wrap around the rows, also while searching', async (t) => {
  const io = await openInventory(t);
  await press(io, up);
  assert.equal(selected(io), 'local-03');
  await press(io, down);
  assert.equal(selected(io), 'local-01');

  await send(io, 'f');
  await type(io, 'local');
  await press(io, up);
  assert.equal(selected(io), 'local-03');
  await press(io, down);
  assert.equal(selected(io), 'local-01');
  assert.match(lastFrame(io), /│ local▏ +│/);
});

test('Installed inventory moves one row per arrow and erases one character per Backspace received together', async (t) => {
  const io = await openInventory(t);
  await send(io, down + down);
  assert.equal(selected(io), 'local-03');

  await send(io, 'f');
  await send(io, 'local-0x');
  await send(io, '\x7f\x7f\x7f');
  assert.match(lastFrame(io), /│ local▏ +│/);
});

test('Installed inventory lists its rows as one Tab stop, after the actions of the details', async (t) => {
  const shiftTab = '\x1b[Z';
  const io = await openDashboard(t, 140, 50, { userSkills: ids('local', 40) });
  await waitFor(io, /›  local-01/);
  await press(io, down, 39);
  await press(io, up, 39);
  // Shift+Tab from no focus reaches the list, where the arrows still move the selection.
  await send(io, shiftTab);
  await press(io, down, 2);
  assert.equal(selected(io), 'local-03');
  // A click reaches the row under it, not one outside the window.
  await click(io, 'local-02');
  assert.equal(selected(io), 'local-02');
  // The stop before the list is the actions. The arrows still move the list there, and Enter belongs to the action.
  await send(io, shiftTab);
  await press(io, down);
  assert.equal(selected(io), 'local-03');
  // Before Refresh inventory comes the last action, Contribute.
  await send(io, '\x1b[D');
  await send(io, enter);
  await waitFor(io, /Choose what to publish/);
});

test('Installed inventory follows the wheel and stops at both ends', async (t) => {
  const io = await openInventory(t);
  await wheel(io, 64, 'INSTALLED RESOURCES');
  assert.equal(selected(io), 'local-01');
  await wheel(io, 65, 'INSTALLED RESOURCES');
  assert.equal(selected(io), 'local-02');
  await wheel(io, 65, 'INSTALLED RESOURCES', 3);
  assert.equal(selected(io), 'local-03');
});

test('an arrow with Shift moves the list too, and a click with a modifier is left to the terminal', async (t) => {
  const io = await openDashboard(t, 160, 50, { userSkills: ids('skill', 3) });
  await waitFor(io, /› +skill-01/);
  await send(io, '\x1b[1;2B');
  assert.match(lastFrame(io), /› +skill-02/);
  const { x, y } = locate(io, 'Hide unmanaged');
  const before = lastFrame(io);
  for (const button of [4, 8, 16]) await send(io, `\x1b[<${button};${x};${y}M\x1b[<${button};${x};${y}m`);
  assert.equal(lastFrame(io), before);
  await clickAt(io, { x, y });
  assert.notEqual(lastFrame(io), before);
});

test('Escape leaves the focus of Installed inventory where it is', async (t) => {
  const io = await openInventory(t);
  await press(io, tab, 3);
  assert.match(lastFrame(io), /› Hide unmanaged/);
  await send(io, escape);
  assert.match(lastFrame(io), /› Hide unmanaged/);
  await send(io, enter);
  assert.match(lastFrame(io), /› Show unmanaged/);
});
