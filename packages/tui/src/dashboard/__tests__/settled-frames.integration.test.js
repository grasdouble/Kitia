import assert from 'node:assert/strict';
import test from 'node:test';

import { installOutdated, openDashboard, send, up, waitFor } from '../../__tests__/dashboard-harness.js';
import { settledFrames } from '../settled-frames.js';

const escapes = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;
const drawnSince = (io, start) =>
  io.chunks
    .slice(start)
    .filter((chunk) => chunk.includes('\n'))
    .map((chunk) => chunk.replace(escapes, ''));

test('a page is never drawn without its rows when it opens', async (t) => {
  const io = await openDashboard(t, 160, 50, { userSkills: ['tidy'] });
  const pages = [
    ['a', 'ADD FROM CATALOG', /› +skill-01 /],
    ['i', 'INSTALLED RESOURCES', /› +tidy /],
    ['g', 'CONNECTED CATALOGS', /› +Fixture /],
    ['i', 'INSTALLED RESOURCES', /› +tidy /],
  ];
  // The moving title can hide one bare frame, not all of them.
  for (const [key, title, row] of [...pages, ...pages, ...pages]) {
    const start = io.chunks.length;
    await send(io, key);
    const frames = drawnSince(io, start).filter((frame) => frame.includes(title));
    assert.ok(frames.length, title);
    for (const frame of frames) {
      assert.match(frame, row);
      assert.doesNotMatch(frame, /─ LOADING ─/);
    }
  }
});

test('LOADING takes the place of a confirmation, and stays until the resources are read again', async (t) => {
  const io = await openDashboard(t, 160, 50);
  await installOutdated(io, 'skill-01');
  await send(io, up);
  await send(io, '\x1b[3~');
  await waitFor(io, /┌─ CONFIRM UNINSTALL ─/);
  const start = io.chunks.length;
  await send(io, 'y');
  await waitFor(io, /INSTALLED RESOURCES +0 results/);
  const frames = drawnSince(io, start);
  const removed = frames.findIndex((frame) => /INSTALLED RESOURCES +0 results/.test(frame));
  assert.ok(removed > 0);
  for (const frame of frames.slice(0, removed)) assert.match(frame, /┌─ (?:CONFIRM UNINSTALL|LOADING) ─/);
  assert.ok(frames.slice(0, removed).some((frame) => /┌─ LOADING ─/.test(frame)));
});

test('a frame waits for the ones asked meanwhile, but not for longer than a moment', async () => {
  let drawn = 0;
  const turn = () => new Promise((resolve) => setImmediate(resolve));
  const ask = settledFrames(() => (drawn += 1));
  ask();
  setImmediate(ask);
  for (let count = 0; count < 5; count += 1) await turn();
  assert.equal(drawn, 1);

  const start = performance.now();
  while (performance.now() - start < 80) {
    ask();
    await turn();
  }
  assert.ok(drawn >= 3, `${drawn} frames in 80 ms`);
});
