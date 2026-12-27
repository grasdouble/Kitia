import assert from 'node:assert/strict';
import test from 'node:test';

import {
  click,
  down,
  enter,
  ids,
  lastFrame,
  openDashboard,
  press,
  send,
  tab,
  type,
  up,
  waitFor,
  wheel,
} from '../../__tests__/dashboard-harness.js';

const selected = (io) => lastFrame(io).match(/› +(local-\d\d) +skill/)?.[1];

async function openInventory(t) {
  const io = await openDashboard(t, 140, 50, { userSkills: ids('local', 3) });
  await waitFor(io, /› local-01/);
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
  await waitFor(io, /› local-01/);
  await press(io, down, 39);
  await press(io, up, 39);
  // Shift+Tab from no focus reaches the list, where the arrows still move the selection.
  await send(io, shiftTab);
  await press(io, down, 2);
  assert.equal(selected(io), 'local-03');
  // A click reaches the row under it, not one outside the window.
  await click(io, 'local-02');
  assert.equal(selected(io), 'local-02');
  // The stop before the list is the last action of the details, which keeps the arrows and owns Enter.
  await send(io, shiftTab);
  await press(io, down);
  assert.equal(selected(io), 'local-02');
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
