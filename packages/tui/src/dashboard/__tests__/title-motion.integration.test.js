import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

import {
  clickAt,
  openDashboard,
  paste,
  resize,
  screen,
  send,
  settle,
  wheel,
} from '../../__tests__/dashboard-harness.js';

// No other timer of the dashboard has this interval, so that the ones of the title can be told apart.
const titleInterval = 47;
const titleRest = 300;

// Counts the timers that move the title: how many were started, and how many still run.
function titleTimers(t) {
  const running = new Set();
  const counts = { started: 0, running: () => running.size };
  const { setInterval, clearInterval } = globalThis;
  t.mock.method(globalThis, 'setInterval', (act, interval, ...rest) => {
    const timer = setInterval(act, interval, ...rest);
    if (interval === titleInterval) {
      running.add(timer);
      counts.started += 1;
    }
    return timer;
  });
  t.mock.method(globalThis, 'clearInterval', (timer) => {
    running.delete(timer);
    clearInterval(timer);
  });
  return counts;
}

async function stopped(timers) {
  const deadline = performance.now() + 10_000;
  while (timers.running() && performance.now() < deadline) await delay(10);
  assert.equal(timers.running(), 0, 'the title still moves');
}

async function openMoving(t) {
  // The mascot moves as late as it can.
  t.mock.method(Math, 'random', () => 0.999);
  const timers = titleTimers(t);
  const io = await openDashboard(t, 140, 50, { userSkills: ['one', 'two'], session: { titleInterval, titleRest } });
  return { io, timers };
}

test('the title moves at launch, then stops and nothing is drawn any more', async (t) => {
  const { io, timers } = await openMoving(t);
  assert.ok(timers.started > 0, 'the title never moved');
  await stopped(timers);
  await settle(io);
  const drawn = io.chunks.length;
  await delay(10 * titleInterval);
  assert.equal(io.chunks.length, drawn);
});

test('a key, a click and a paste move the title again, until it stops again', async (t) => {
  const { io, timers } = await openMoving(t);
  const activities = {
    key: () => send(io, 'h'),
    // On no control.
    click: () => clickAt(io, { x: 1, y: 1 }),
    paste: () => paste(io, 'text'),
  };
  for (const [name, act] of Object.entries(activities)) {
    await stopped(timers);
    const before = timers.started;
    await act();
    assert.equal(timers.started, before + 1, name);
  }
  await stopped(timers);
});

test('the wheel, a resize and the keys of a terminal that is too small leave the title still', async (t) => {
  const { io, timers } = await openMoving(t);
  await stopped(timers);
  const before = timers.started;
  await wheel(io, 65, 'RESOURCE');
  await resize(io, 150, 55);
  await resize(io, 100, 30);
  assert.match(screen(io).join('\n'), /Terminal too small/);
  await send(io, 'h');
  await resize(io, 140, 50);
  assert.equal(timers.started, before);
});
