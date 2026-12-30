import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import files, { writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay, setImmediate as turn } from 'node:timers/promises';

import {
  clickAt,
  enter,
  escape,
  lastFrame,
  openDashboard,
  paste,
  right,
  send,
  settle,
  waitFor,
} from '../../__tests__/dashboard-harness.js';

const remove = '\x1b[3~';
const entry = 'user/.agents/skills/local-01/SKILL.md';
const question = /┌─ CONFIRM REMOVE ─/;
const anyQuestion = /CONFIRM/;

// The review of a removal is the only reader of these files with `bigint`: once held, it waits for `release` or `fail`.
async function openHeld(t) {
  const io = await openDashboard(t, 160, 80, { userSkills: ['local-01'] });
  await waitFor(io, /› +local-01/);
  const { lstat } = files;
  const { promise, resolve: release, reject: fail } = Promise.withResolvers();
  promise.catch(() => {});
  let reached = false;
  const looked = t.mock.method(files, 'lstat', async (path, options) => {
    if (options?.bigint && String(path).includes('local-01')) {
      reached = true;
      await promise;
    }
    return lstat(path, options);
  });
  syncBuiltinESMExports();
  t.after(() => {
    release();
    looked.mock.restore();
    syncBuiltinESMExports();
  });
  io.stdin.write(remove);
  const deadline = performance.now() + 10_000;
  while (!reached && performance.now() < deadline) await delay(5);
  assert.ok(reached, 'the files are not reviewed');
  await settle(io);
  return { io, file: join(io.root, entry), release, fail };
}

const drawn = (io, start, pattern) => io.chunks.slice(start).some((chunk) => pattern.test(chunk));

test('a removal asks nothing until its files are reviewed, and nothing typed meanwhile answers', async (t) => {
  const { io, file, release } = await openHeld(t);
  assert.match(lastFrame(io), /─ LOADING ─[\s\S]*Checking files…/);
  assert.doesNotMatch(lastFrame(io), anyQuestion);
  for (const key of ['y', 'Y', enter, right, enter, ' ', 'n', 'q', 'a', '\x1by']) await send(io, key);
  await paste(io, 'y\ny\n');
  for (let y = 20; y < 76; y += 1) io.stdin.write(`\x1b[<0;75;${y}m`);
  await settle(io);
  assert.match(lastFrame(io), /─ LOADING ─[\s\S]*Checking files…/);
  release();
  await waitFor(io, question);
  assert.match(lastFrame(io), /│ CANCEL │ │ REMOVE │/);
  assert.equal(existsSync(file), true);
  // Then the two questions as usual.
  await send(io, 'y');
  await waitFor(io, /CONFIRM PERMANENT REMOVAL/);
  assert.equal(existsSync(file), true);
  await send(io, 'y');
  await waitFor(io, /No matching resources/);
  assert.equal(existsSync(file), false);
});

for (const [name, keys] of [
  ['Y', 'y'],
  ['an arrow and Enter', `${right}${enter}`],
  ['Enter, which would cancel', enter],
]) {
  test(`what is typed until the question is drawn does not answer it: ${name}`, async (t) => {
    const { io, file, release } = await openHeld(t);
    const start = io.chunks.length;
    io.stdin.write(keys);
    release();
    io.stdin.write(keys);
    // A held key goes on until the question is on the screen.
    const typing = performance.now() + 5000;
    while (!drawn(io, start, question) && performance.now() < typing) {
      io.stdin.write(keys);
      await turn();
    }
    await settle(io);
    assert.match(lastFrame(io), question);
    assert.doesNotMatch(lastFrame(io), /PERMANENT/);
    assert.equal(existsSync(file), true);
    // Only what comes after does.
    await send(io, 'y');
    await waitFor(io, /CONFIRM PERMANENT REMOVAL/);
  });
}

const permanent = /┌─ CONFIRM PERMANENT REMOVAL ─/;

function removeButton(io) {
  const lines = lastFrame(io).split('\n');
  const y = lines.findIndex((line) => line.includes('│ REMOVE │')) + 1;
  return { x: lines[y - 1].indexOf('REMOVE') + 1, y };
}

const twice = {
  'Y in two writes': (io) => ['y', 'y'].forEach((key) => io.stdin.write(key)),
  'two clicks at once'(io) {
    // The press takes its turn too: by the second click, the second button is where the first one was.
    const { x, y } = removeButton(io);
    io.stdin.write(`\x1b[<0;${x};${y}M\x1b[<0;${x};${y}m`.repeat(2));
  },
  'an arrow and Enter, twice at once': (io) => io.stdin.write(`${right}${enter}`.repeat(2)),
};
for (const [name, answer] of Object.entries(twice)) {
  test(`what answers the first question never answers the second, not yet drawn: ${name}`, async (t) => {
    const { io, file, release } = await openHeld(t);
    release();
    await waitFor(io, question);
    await settle(io);
    answer(io);
    await delay(300);
    await settle(io);
    assert.equal(existsSync(file), true);
    assert.match(lastFrame(io), permanent);
    // Its own answer does.
    await send(io, 'y');
    await waitFor(io, /No matching resources/);
    assert.equal(existsSync(file), false);
  });
}

test('Escape leaves a question even before it is drawn', async (t) => {
  const { io, file, release } = await openHeld(t);
  release();
  await waitFor(io, question);
  await settle(io);
  // The unambiguous form of Escape is read at once: a lone one waits for the rest of a sequence.
  io.stdin.write('y\x1b[27u');
  await delay(300);
  await settle(io);
  assert.doesNotMatch(lastFrame(io), anyQuestion);
  assert.match(lastFrame(io), /› +local-01/);
  assert.equal(existsSync(file), true);
});

test('a click made until the question is drawn does not answer it', async (t) => {
  const { io, release } = await openHeld(t);
  release();
  await waitFor(io, question);
  const at = removeButton(io);
  await send(io, escape);
  await waitFor(io, /^(?![\s\S]*CONFIRM)/);

  const start = io.chunks.length;
  io.stdin.write(remove);
  const typing = performance.now() + 5000;
  while (!drawn(io, start, question) && performance.now() < typing) {
    io.stdin.write(`\x1b[<0;${at.x};${at.y}m`);
    await turn();
  }
  await settle(io);
  assert.match(lastFrame(io), question);
  await clickAt(io, at);
  await waitFor(io, /CONFIRM PERMANENT REMOVAL/);
});

test('a file that changes right after the first question is kept', async (t) => {
  const { io, file, release } = await openHeld(t);
  setTimeout(release, 300);
  await waitFor(io, question);
  await writeFile(file, 'Changed after the question.\n');
  await send(io, 'y');
  await waitFor(io, /CONFIRM PERMANENT REMOVAL/);
  await send(io, 'y');
  await delay(400);
  assert.equal(existsSync(file) && readFileSync(file, 'utf8'), 'Changed after the question.\n');
  await waitFor(io, /┌─ REMOVE-UNMANAGED FAILED ─[\s\S]*changed since review/);
});

for (const [name, key] of [
  ['Escape', escape],
  ['Ctrl+C', '\x03'],
]) {
  test(`${name} abandons a removal while its files are reviewed`, async (t) => {
    const { io, file, release } = await openHeld(t);
    await send(io, key);
    assert.doesNotMatch(lastFrame(io), /LOADING|CONFIRM/);
    assert.match(lastFrame(io), /› +local-01/);
    release();
    await delay(100);
    await settle(io);
    assert.doesNotMatch(lastFrame(io), /LOADING|CONFIRM|FAILED/);
    assert.equal(existsSync(file), true);
  });
}

test('files that cannot be reviewed are told at once, and nothing is removed', async (t) => {
  const { io, file, fail } = await openHeld(t);
  fail(new Error('EACCES: permission denied'));
  await waitFor(io, /┌─ REMOVE-UNMANAGED FAILED ─[\s\S]*permission denied/);
  await send(io, 'y');
  await send(io, enter);
  assert.doesNotMatch(lastFrame(io), /FAILED ─|CONFIRM/);
  assert.match(lastFrame(io), /MESSAGE[\s\S]*Action failed: EACCES/);
  assert.equal(existsSync(file), true);
});
