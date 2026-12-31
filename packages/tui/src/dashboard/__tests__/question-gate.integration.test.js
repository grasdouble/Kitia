import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay, setImmediate as turn } from 'node:timers/promises';

import {
  enter,
  escape,
  installOutdated,
  lastFrame,
  openDashboard,
  paste,
  resize,
  right,
  screen,
  send,
  sendUntil,
  settle,
  typeLate,
  waitFor,
} from '../../__tests__/dashboard-harness.js';
import { serveFixtureRepository } from '../../__tests__/git-fixture.js';
import { nativeClients } from '../../__tests__/native-client.js';

const remove = '\x1b[3~';
const save = '\x13';
const first = /┌─ CONFIRM REMOVE ─/;
const permanent = /┌─ CONFIRM PERMANENT REMOVAL ─/;
const skill = 'skills/skill-01/SKILL.md';
const contents = (step) => `---\nname: skill-01\ndescription: Reviews.\nlicense: MIT\n---\nStep ${step}.\n`;

async function unmanaged(t, options) {
  const io = await openDashboard(t, 160, 50, { userSkills: ['local-01'], ...options });
  await waitFor(io, /› +local-01/);
  return { io, file: join(io.root, 'user/.agents/skills/local-01/SKILL.md') };
}

async function outdated(t) {
  const sourceRef = await serveFixtureRepository(t, { [skill]: contents(0) }, [['step 1', { [skill]: contents(1) }]]);
  const described = { description: 'Reviews.', license_status: 'MIT', source_tree: 'c'.repeat(40) };
  const resources = [{ id: 'skill-01', kind: 'skill', source_path: 'skills/skill-01', ...described }];
  const io = await openDashboard(t, 160, 80, { sourceRef, resources });
  await installOutdated(io, 'skill-01');
  await waitFor(io, /› +skill-01 .*Update available/);
  const file = join(io.root, 'user/.agents/skills/skill-01/SKILL.md');
  return { io, installed: () => readFile(file, 'utf8') };
}

const old = '---\nname: skill-01\n---\n';
const isDrawn = (io, start, pattern) => io.chunks.slice(start).some((chunk) => pattern.test(chunk));

// How long something that is expected can take on a slow machine.
const patience = 60_000;

// Waits for the effect of what was sent, and sends nothing itself.
async function waitForClosed(io, dialog) {
  const deadline = performance.now() + patience;
  while (dialog.test(lastFrame(io)) && performance.now() < deadline) await delay(10);
  assert.doesNotMatch(lastFrame(io), dialog);
}

// Presses Y until it counts, once in a while as a user does.
async function answerUntil(io, next) {
  const deadline = performance.now() + patience;
  while (!next.test(lastFrame(io))) {
    assert.ok(performance.now() < deadline, `${next} is not shown`);
    await send(io, 'y');
  }
}

// The exit code of the dashboard, once it is left.
const left = ({ completion }) => Promise.race([completion, delay(patience, 'still open', { ref: false })]);

// What the terminal shows is what the user has seen: a key that leaves before that cannot answer it.
async function pressLateUntil(io, key, pattern) {
  const start = io.chunks.length;
  const deadline = performance.now() + patience;
  while (!isDrawn(io, start, pattern)) {
    assert.ok(performance.now() < deadline, `${pattern} is not shown`);
    typeLate(io, key);
    await delay(5);
  }
  await delay(4 * io.latency);
  await settle(io);
}

test('a key sent before a slow terminal shows a question does not answer it', async (t) => {
  const { io, file } = await unmanaged(t);
  io.latency = 150;
  typeLate(io, remove);
  await pressLateUntil(io, 'y', first);
  assert.match(lastFrame(io), first);
  assert.equal(existsSync(file), true);
  await pressLateUntil(io, 'y', permanent);
  assert.match(lastFrame(io), permanent);
  assert.equal(existsSync(file), true);
  // One sent after does.
  typeLate(io, 'y');
  await waitFor(io, /No matching resources/);
  assert.equal(existsSync(file), false);
});

test('a terminal that never tells what it shows still gets its questions answered', async (t) => {
  const { io, file } = await unmanaged(t);
  io.mute = true;
  await send(io, remove);
  await waitFor(io, first);
  // Escape always leaves a question.
  await send(io, escape);
  assert.doesNotMatch(lastFrame(io), /CONFIRM/);
  await send(io, remove);
  await waitFor(io, first);
  await answerUntil(io, permanent);
  // It is not waited for again: the terminal is asked once about the second question, which already takes an answer.
  await send(io, 'y');
  await waitFor(io, /No matching resources/);
  const second = io.chunks.findIndex((chunk) => permanent.test(chunk));
  assert.equal(io.chunks.slice(second).filter((chunk) => chunk.includes('\x1b[6n')).length, 1);
  assert.equal(existsSync(file), false);
});

test('a host whose terminal always reports never has a question answered without a report', async (t) => {
  const { io } = await unmanaged(t, { session: { reportsCursor: true } });
  io.mute = true;
  await send(io, remove);
  await waitFor(io, first);
  // Longer than what a terminal that never answers is given.
  await delay(6500);
  await send(io, 'y');
  assert.match(lastFrame(io), first);
  io.mute = false;
  await answerUntil(io, permanent);
});

test('the terminal is asked after the frame of the question, and not after one that does not show it', async (t) => {
  const { io } = await unmanaged(t);
  const asks = (chunk) => chunk.includes('\x1b[6n');
  const askedAbout = (start) => {
    const chunks = io.chunks.slice(start);
    const index = chunks.findIndex(asks);
    assert.ok(index >= 0, 'the terminal is not asked');
    return chunks.slice(0, index).findLast((chunk) => chunk.includes('\n'));
  };
  for (const turns of [0, 1, 2, 4, 8]) {
    const start = io.chunks.length;
    io.stdin.write(remove);
    for (let count = 0; count < turns; count += 1) await turn();
    // Two frames in one turn, and one of another size.
    io.stdout.emit('resize');
    await resize(io, 100, 30);
    assert.equal(io.chunks.slice(start).some(asks), false);
    await resize(io, 160, 50);
    await waitFor(io, first);
    assert.match(askedAbout(start), first);
    const next = io.chunks.length;
    await send(io, 'y');
    await waitFor(io, permanent);
    assert.match(askedAbout(next), permanent);
    await send(io, escape);
  }
});

test('a report that is lost, or that answers an earlier question, is asked for again', async (t) => {
  const { io } = await unmanaged(t);
  // The terminal is known to answer.
  await send(io, remove);
  await waitFor(io, first);
  await send(io, 'n');
  io.mute = true;
  await send(io, remove);
  await waitFor(io, first);
  // Longer than what a terminal that never answers is given.
  await delay(6500);
  await send(io, 'y');
  assert.match(lastFrame(io), first);
  io.mute = false;
  await answerUntil(io, permanent);
});

test('a question is not answered while the terminal is too small to show it', async (t) => {
  const { io, file } = await unmanaged(t);
  io.stdin.write(remove);
  // The key is taken, and nothing is drawn yet.
  for (let count = 0; count < 4; count += 1) await turn();
  await resize(io, 100, 30);
  await delay(100);
  assert.doesNotMatch(io.chunks.join(''), first);
  // The size that shows it and the answer come together.
  Object.assign(io.stdout, { columns: 160, rows: 50 });
  io.stdout.emit('resize');
  await sendUntil(io, 'y', first, { pause: turn });
  assert.match(lastFrame(io), first);
  assert.equal(existsSync(file), true);
  await send(io, 'y');
  await waitFor(io, permanent);
});

test('a paste that does not end keeps no question closed', async (t) => {
  const { io } = await unmanaged(t);
  io.stdin.write('\x1b[200~lost');
  await delay(10_300);
  await send(io, remove);
  await waitFor(io, first);
  io.stdin.write('\x1b[200~lost');
  await send(io, 'y');
  assert.match(lastFrame(io), first);
  await delay(10_300);
  await send(io, 'y');
  await waitFor(io, permanent);
});

test('U and Enter at once do not replace a resource', async (t) => {
  const { io, installed } = await outdated(t);
  for (const key of ['u', enter]) io.stdin.write(key);
  await waitFor(io, /┌─ CONFIRM UPDATE ─/);
  assert.equal(await installed(), old);
  await send(io, enter);
  await waitFor(io, /MESSAGE Updated|MESSAGE/);
  assert.equal(await installed(), contents(1));
});

test('Enter held from the revisions on replaces nothing', async (t) => {
  const { io, installed } = await outdated(t);
  io.stdin.write('v');
  await sendUntil(io, enter, /Select a commit to update/, { pause: turn });
  assert.match(lastFrame(io), /Select a commit to update/);
  assert.equal(await installed(), old);
  // Still held once they are shown, it chooses one, and then takes Cancel.
  await sendUntil(io, enter, /┌─ CONFIRM UPDATE ─/, { pause: turn });
  io.stdin.write(enter);
  await waitForClosed(io, /CONFIRM UPDATE|LOADING/);
  assert.equal(await installed(), old);
});

test('Delete, Enter and Y at once do not remove a catalog', async (t) => {
  const io = await openDashboard(t, 160, 50);
  await send(io, 'g');
  await waitFor(io, /› +Fixture/);
  for (const key of [remove, enter, 'y']) io.stdin.write(key);
  await waitFor(io, /REMOVE CATALOG|CONFIRM CATALOG REMOVAL/);
  assert.match(await readFile(join(io.root, 'config/catalogSources.json'), 'utf8'), /Fixture/);
  await send(io, enter);
  await waitFor(io, /CONFIRM CATALOG REMOVAL/);
  await send(io, 'y');
  await waitFor(io, /Removed catalog Fixture/);
});

test('a click that starts before a question is shown does not answer it, and the next one does', async (t) => {
  const { io, file } = await unmanaged(t);
  await send(io, remove);
  await waitFor(io, first);
  const { left, top } = button(io, 'REMOVE');
  const at = `${left + 3};${top + 2}`;
  // Another button that is clicked meanwhile is not the end of this click.
  for (const between of ['', `\x1b[<2;${at}M\x1b[<2;${at}m`]) {
    await send(io, escape);
    io.stdin.write(`${remove}\x1b[<0;${at}M`);
    await waitFor(io, first);
    await send(io, `${between}\x1b[<0;${at}m`);
    assert.match(lastFrame(io), first);
  }
  await send(io, `\x1b[<0;${at}M\x1b[<0;${at}m`);
  await waitFor(io, permanent);
  assert.equal(existsSync(file), true);
});

test('the reports that a slow terminal still sends when the dashboard is left do not reach the shell', async (t) => {
  const { io } = await unmanaged(t);
  // What the dashboard left to the next program, and whether the terminal would have written it on the screen.
  let raw = true;
  const leaked = [];
  io.stdin.setRawMode = (mode) => (raw = mode);
  const { write } = io.stdin;
  let over = false;
  void io.completion.then(() => (over = true));
  io.stdin.write = function (text, ...rest) {
    if (over || !raw) leaked.push(text);
    return write.call(this, text, ...rest);
  };
  const asked = new Promise((resolve) => {
    const { write: draw } = io.stdout;
    io.stdout.write = function (text, ...rest) {
      if (String(text).includes('\x1b[6n')) resolve();
      return draw.call(this, text, ...rest);
    };
  });
  io.latency = 200;
  typeLate(io, remove);
  // These keys were typed ahead: they come before the report does.
  await asked;
  // This form of Escape cannot be read as Alt with the key after it.
  for (const key of ['\x1b[27u', 'q']) io.stdin.write(key);
  assert.equal(await left(io), 0);
  await delay(4 * io.latency);
  assert.deepEqual(leaked, []);
  assert.equal(raw, false);
});

test('a terminal that never reports does not keep the dashboard from being left', async (t) => {
  const { io } = await unmanaged(t);
  io.mute = true;
  await send(io, remove);
  await waitFor(io, first);
  await send(io, escape);
  await send(io, 'q');
  assert.equal(await left(io), 0);
});

const added = { catalog_version: 1, sources: [{ name: 'Extra', repository: 'https://github.com/fixture/extra' }] };
async function importing(t, columns = 160, rows = 50) {
  const io = await openDashboard(t, columns, rows);
  await send(io, 'g');
  await waitFor(io, /› +Fixture/);
  await send(io, 'I');
  await paste(io, JSON.stringify(added));
  await waitFor(io, /Extra/);
  return io;
}
const registry = (io) => readFile(join(io.root, 'config/catalogSources.json'), 'utf8');

test('Ctrl+S twice at once reviews an import, and imports nothing', async (t) => {
  const io = await importing(t);
  for (const key of [save, save]) io.stdin.write(key);
  await waitFor(io, /Choose which catalogs to import:/);
  assert.doesNotMatch(await registry(io), /Extra/);
});

const button = (io, label) => {
  const lines = screen(io);
  const y = lines.findIndex((line) => line.includes(`│ ${label} │`));
  assert.ok(y >= 0, `${label}\n${lines.join('\n')}`);
  const x = lines[y].indexOf(`│ ${label} │`);
  // With its edges.
  return { left: x, right: x + label.length + 3, top: y - 1, bottom: y + 1 };
};
const overlap = (a, b) => a.left <= b.right && b.left <= a.right && a.top <= b.bottom && b.top <= a.bottom;

// `row` is the one of the button that is clicked, whose first and last ones are its edges.
async function doubleClick(io, label, interval, row = 1) {
  const { left, right: end, top } = button(io, label);
  const at = `${Math.floor((left + end) / 2) + 1};${top + 1 + row}`;
  const press = `\x1b[<0;${at}M\x1b[<0;${at}m`;
  io.stdin.write(press);
  await delay(interval);
  io.stdin.write(press);
  await delay(400);
  await settle(io);
}

for (const interval of [0, 60, 200, 450]) {
  test(`a double click on Remove, ${interval} ms apart, leaves the permanent removal to answer`, async (t) => {
    const { io, file } = await unmanaged(t);
    await send(io, remove);
    await waitFor(io, first);
    await doubleClick(io, 'REMOVE', interval);
    await waitFor(io, permanent);
    assert.equal(existsSync(file), true);
  });
}

for (const row of [0, 1, 2]) {
  test(`a double click on Review, on row ${row} of the button, imports nothing`, async (t) => {
    const io = await importing(t);
    await doubleClick(io, 'REVIEW', 200, row);
    await waitFor(io, /Choose which catalogs to import:/);
    assert.doesNotMatch(await registry(io), /Extra/);
  });

  test(`a double click on Install, on row ${row} of the button, does not approve the command of Claude`, async (t) => {
    const { io, changes } = await approving(t, 160, 50);
    await doubleClick(io, 'INSTALL', 450, row);
    await waitFor(io, /APPROVE NATIVE COMMAND/);
    assert.doesNotMatch((await changes()).join('\n'), /--accept-command/);
  });
}

async function approving(t, columns, rows) {
  const approval = { command: 'node configure.js', sha256: 'bf'.repeat(32) };
  const claude = { markets: ['acme'], offers: ['tool@acme'] };
  const native = await nativeClients(t, { git: {}, claude, approval });
  const io = await openDashboard(t, columns, rows, { env: native.env });
  await send(io, 'm');
  await waitFor(io, /Refresh inventory/);
  await send(io, 'a');
  await waitFor(io, /› tool +Claude/);
  await send(io, enter);
  await waitFor(io, /Choose install scope:/);
  await send(io, enter);
  await waitFor(io, /CONFIRM INSTALL/);
  return { ...native, io };
}

async function managing(t, columns, rows) {
  const native = await nativeClients(t, { claude: { markets: ['acme'], plugins: ['tool@acme'] } });
  const io = await openDashboard(t, columns, rows, { env: native.env });
  await send(io, 'm');
  await waitFor(io, /› +tool@acme \[claude\]/);
  await send(io, enter);
  await waitFor(io, /MANAGE PLUGIN/);
  await send(io, enter);
  for (let step = 0; step < 3; step += 1) await send(io, '\x1b[B');
  await send(io, enter);
  await waitFor(io, /Uninstall/);
  return { ...native, io };
}

test('a double click on the corner of Review does not uninstall a plugin', async (t) => {
  const { io, changes } = await managing(t, 160, 50);
  const { right: x, bottom: y } = button(io, 'REVIEW');
  const click = `\x1b[<0;${x + 1};${y + 1}M\x1b[<0;${x + 1};${y + 1}m`;
  io.stdin.write(click);
  await waitFor(io, /CONFIRM UNINSTALL/);
  await send(io, click);
  assert.match(lastFrame(io), /CONFIRM UNINSTALL/);
  assert.deepEqual(await changes(), []);
});

// One dashboard for each test: several of them leave their process no idle time.
for (const [columns, rows] of [
  [140, 50],
  [160, 80],
  [220, 70],
]) {
  const at = `at ${columns} × ${rows}, the button of`;

  test(`${at} the permanent removal is nowhere on the one of the first question`, async (t) => {
    const io = await openDashboard(t, columns, rows, { userSkills: ['local-01'] });
    await waitFor(io, /› +local-01/);
    await send(io, remove);
    await waitFor(io, first);
    const asked = button(io, 'REMOVE');
    await send(io, right);
    await send(io, enter);
    await waitFor(io, permanent);
    assert.equal(overlap(asked, button(io, 'REMOVE PERMANENTLY')), false);
  });

  test(`${at} an approval is nowhere on the one of the installation`, async (t) => {
    const { io } = await approving(t, columns, rows);
    const install = button(io, 'INSTALL');
    await send(io, 'y');
    await waitFor(io, /APPROVE NATIVE COMMAND/);
    assert.equal(overlap(install, button(io, 'APPROVE')), false);
  });

  test(`${at} an uninstallation is nowhere on Review`, async (t) => {
    const { io } = await managing(t, columns, rows);
    const review = button(io, 'REVIEW');
    await send(io, `\x1b[<0;${review.left + 3};${review.top + 2}m`);
    await waitFor(io, /CONFIRM UNINSTALL/);
    assert.equal(overlap(review, button(io, 'UNINSTALL')), false);
  });

  test(`${at} an import is nowhere on Review`, async (t) => {
    const io = await importing(t, columns, rows);
    const review = button(io, 'REVIEW');
    await send(io, save);
    await waitFor(io, /Choose which catalogs to import:/);
    assert.equal(overlap(review, button(io, 'IMPORT')), false);
  });
}
