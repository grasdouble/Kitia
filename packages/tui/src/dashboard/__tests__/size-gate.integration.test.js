import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

import {
  clickAt,
  down,
  enter,
  escape,
  lastFrame,
  listed,
  locate,
  openAdd,
  openDashboard,
  press,
  resize,
  screen,
  send,
  tab,
  type,
  waitFor,
} from '../../__tests__/dashboard-harness.js';

const warning = /Terminal too small/;

function assertOnlyWarning(io) {
  const { columns, rows } = io.stdout;
  const lines = screen(io).filter((line) => line.trim());
  assert.deepEqual(
    lines.map((line) => line.trim()),
    ['Terminal too small', `Current: ${columns} × ${rows}`, 'Required: 140 × 50', 'Press q to quit'],
  );
}

// Selection, filters and the open dialog, without the mascot art that animates on its own.
function workflow(io) {
  return screen(io).slice(8).join('\n');
}

// Keys, a click and wheel notches aimed at what the hidden screen held.
async function disturb(io, target) {
  for (const input of [tab, down, down, enter, escape, 'l', 'k', 'f', 'm', '?', 'a']) await send(io, input);
  await clickAt(io, target);
  await clickAt(io, { x: 2, y: 2 });
  await send(io, `\x1b[<65;${target.x};${target.y}M`);
  await send(io, `\x1b[<64;5;5M`);
  // Longer than the wait for a lone Escape to be told apart from a sequence.
  await delay(60);
}

for (const [columns, rows] of [
  [139, 50],
  [140, 49],
]) {
  test(`Starting at ${columns}x${rows} shows only the warning, and discards input until 140x50`, async (t) => {
    const io = await openDashboard(t, columns, rows, { ready: warning });
    assertOnlyWarning(io);

    for (const input of ['a', 'l', down, '?']) await send(io, input);
    assertOnlyWarning(io);

    await resize(io, 140, 50);
    await waitFor(io, /Add \(a\)/);
    assert.doesNotMatch(lastFrame(io), warning);
    assert.doesNotMatch(lastFrame(io), /ADD FROM CATALOG/);
  });
}

test('At 140x50 the dashboard is shown and takes input', async (t) => {
  const io = await openAdd(t, 140, 50);
  assert.doesNotMatch(lastFrame(io), warning);
  await press(io, down);
  assert.equal(listed(io).selected, 'skill-02');
});

test('Shrinking restores the filters, selection and open dialog, without replaying input', async (t) => {
  const io = await openAdd(t, 180, 60);
  await send(io, 'l');
  await press(io, down, 2);
  const selected = listed(io).selected;
  await send(io, enter);
  await waitFor(io, /INSTALL OPTIONS/);
  const before = workflow(io);
  const cancel = locate(io, 'Cancel');

  await resize(io, 139, 60);
  assertOnlyWarning(io);
  await disturb(io, cancel);
  await resize(io, 60, 10);
  assertOnlyWarning(io);
  await resize(io, 180, 60);
  assert.equal(workflow(io), before);

  await send(io, escape);
  assert.doesNotMatch(lastFrame(io), /INSTALL OPTIONS/);
  assert.equal(listed(io).selected, selected);
  assert.match(lastFrame(io), /│ Apache-2\.0 /);
});

test('Shrinking while searching keeps the editor, its text and the visible rows', async (t) => {
  const io = await openAdd(t, 180, 60);
  await press(io, down, 20);
  await send(io, 'f');
  await type(io, 'skill-');
  const rows = listed(io);
  const before = workflow(io);

  await resize(io, 180, 49);
  assertOnlyWarning(io);
  await type(io, 'zzx');
  await send(io, tab);
  await send(io, escape);
  await resize(io, 180, 60);
  assert.equal(workflow(io), before);
  assert.deepEqual(listed(io), rows);

  await type(io, '19');
  assert.equal(listed(io).selected, 'skill-19');
});

// Node prints its warnings over the screen, the size warning included.
test('The dashboard starts and opens Add without a Node warning', async (t) => {
  const warnings = [];
  const collect = ({ name }) => warnings.push(name);
  process.on('warning', collect);
  t.after(() => process.off('warning', collect));
  await openAdd(t, 180, 60);
  assert.deepEqual(warnings, []);
});

test('A tiny terminal shows the warning first', async (t) => {
  const io = await openDashboard(t, 12, 3, { ready: /Terminal/ });
  assert.deepEqual(
    screen(io).map((line) => line.trim()),
    ['Terminal too', 'small', 'Current: 12'],
  );
});

test('q quits a terminal that is too small', async (t) => {
  const io = await openDashboard(t, 40, 10, { ready: warning });
  io.stdin.write('q');
  const outcome = await Promise.race([io.completion, delay(2_000, 'still running')]);
  assert.equal(outcome, 0);
});
