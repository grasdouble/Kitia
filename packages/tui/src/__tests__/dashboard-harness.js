import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import { setTimeout as delay, setImmediate as yieldToInput } from 'node:timers/promises';

import { cursorReports, keysCount } from './cursor-reports.js';
import { fakeClients } from './fake-clients.js';
import { quiet, stillTitle } from './quiet.js';

const previousCi = process.env.CI;
delete process.env.CI;
const { runDashboard } = await import('../dashboard/launch.js');
if (previousCi !== undefined) process.env.CI = previousCi;

const escapes = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\]8;[^\x07\x1b]*(?:\x07|\x1b\\)/g;
export const up = '\x1b[A';
export const down = '\x1b[B';
export const right = '\x1b[C';
export const enter = '\r';
export const escape = '\x1b';
export const tab = '\t';
// The keys that answer a question, as terminals send them with Alt. Escape and the key right after it look the same.
export const altAnswers = ['\x1by', '\x1bY', '\x1b\r', '\x1b ', '\x1b\x1b[C', '\x1b[1;3C', '\x1b[121;3u', '\x1b[13;3u'];

export function ids(prefix, length) {
  return Array.from({ length }, (_, index) => `${prefix}-${String(index + 1).padStart(2, '0')}`);
}

// Odd numbers are Apache-2.0, even numbers MIT.
export const catalog = [
  ...ids('skill', 40).map((id) => [id, 'skill', `skills/${id}`]),
  ...ids('agent', 6).map((id) => [id, 'agent', `agents/${id}.md`]),
  ...ids('instruction', 6).map((id) => [id, 'instruction', `instructions/${id}.md`]),
].map(([id, kind, sourcePath]) => ({
  id,
  kind,
  source_path: sourcePath,
  description: `Description for ${id}. ${'A long detail sentence. '.repeat(5)}`,
  license_status: Number(id.slice(-2)) % 2 ? 'Apache-2.0' : 'MIT',
}));

// Descriptions longer than a Details pane, so that it scrolls.
export const wordyCatalog = catalog.map((resource) => ({
  ...resource,
  description: `Description for ${resource.id}. ${'A long detail sentence. '.repeat(40)}`,
}));

// `latency` is how late the user sees what is drawn, and the dashboard gets what is sent back, in milliseconds. A `mute`
// terminal never answers.
function terminal(columns, rows) {
  const stdin = new PassThrough();
  stdin.isTTY = true;
  stdin.setRawMode = () => {};
  const chunks = [];
  const stdout = new Writable({
    write(chunk, _encoding, callback) {
      later(io, () => show(chunk.toString()));
      callback();
    },
  });
  const show = (text) => {
    chunks.push(text);
    if (io.mute) return;
    for (const report of cursorReports(text)) {
      io.unanswered += 1;
      later(io, () => {
        io.unanswered -= 1;
        io.stdin.write(report);
      });
    }
  };
  Object.assign(stdout, { columns, rows, isTTY: true });
  const stderr = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  const io = { stdin, stdout, stderr, chunks, unanswered: 0, latency: 0, mute: false };
  return io;
}

function later({ latency }, act) {
  if (latency) setTimeout(act, latency);
  else act();
}

// Types as the user of a terminal that is far away: the dashboard gets the key late.
export const typeLate = (io, key) => later(io, () => io.stdin.write(key));

export function lastFrame({ chunks }) {
  return (chunks.findLast((chunk) => chunk.replace(escapes, '').includes('\n')) ?? '').replace(escapes, '');
}

// What a terminal of this size shows: everything above the last `rows` lines has scrolled away.
export function screen(io) {
  return lastFrame(io).replace(/\n$/, '').split('\n').slice(-io.stdout.rows);
}

export async function settle(io) {
  let seen;
  // Only the text tells whether the screen has settled: a scenario can ask for a title that moves.
  while (seen !== lastFrame(io)) {
    seen = lastFrame(io);
    // Ink reads the input on the next tick. Its timers must start first, or a slow machine can fire this one before a
    // pending Escape is flushed, and the next key press would then be read as Alt+key.
    await yieldToInput();
    await quiet(() => io.chunks.filter((chunk) => chunk.includes('\n')).length);
    await keysCount(io);
  }
}

// How long something that is expected can take. A review with its audit takes many seconds under coverage on Windows.
const patience = 30_000;

// Matches the whole frame: whether the content is in view is for each scenario to assert.
export async function waitFor(io, pattern) {
  const deadline = performance.now() + patience;
  while (!pattern.test(lastFrame(io)) && performance.now() < deadline) await delay(10);
  await settle(io);
  assert.match(lastFrame(io), pattern);
}

// The page is also drawn behind the loading dialog, which takes no key.
async function loaded(io) {
  const deadline = performance.now() + 10_000;
  while (/─ LOADING ─/.test(lastFrame(io)) && performance.now() < deadline) await delay(10);
  await settle(io);
}

export async function send(io, input) {
  io.stdin.write(input);
  // The pointer transport, then Ink, each hold a lone Escape in case it starts a longer sequence.
  if (input.endsWith(escape)) for (const hold of [25, 20]) await delay(hold + 5);
  await settle(io);
}

// Goes on sending an input, as a held key does, until a frame drawn since then shows `pattern`. When `after` is given, only
// the frames that follow one with it count.
export async function sendUntil(io, input, pattern, { after, pause = () => delay(5) } = {}) {
  const deadline = performance.now() + patience;
  const awaited = after ? [after, pattern] : [pattern];
  let read = io.chunks.length;
  // Each frame is read once: the loop must leave time to what it waits for.
  const drawn = () => {
    for (; awaited.length && read < io.chunks.length; read += 1) if (awaited[0].test(io.chunks[read])) awaited.shift();
    return !awaited.length;
  };
  while (!drawn()) {
    assert.ok(performance.now() < deadline, `${pattern} is not drawn`);
    io.stdin.write(input);
    await pause();
  }
  await settle(io);
}

// Sends keys that must do nothing while a client runs. Kitia stops a client after 45 seconds, which a slow machine can
// use up when it waits for a still screen after every key.
export async function sendWhileRunning(io, keys) {
  for (const key of keys) {
    io.stdin.write(key);
    await delay(60);
  }
  await settle(io);
}

export async function press(io, key, times = 1) {
  for (let count = 0; count < times; count += 1) await send(io, key);
}

const pasteModes = /\x1b\[\?2004([hl])/g;

// As a terminal sends a pasted text: between marks when the application asks for them, and always with Enter for a line
// break. The input reaches the application in `parts`.
export async function paste(io, text, parts = 1) {
  const marked = [...io.chunks.join('').matchAll(pasteModes)].at(-1)?.[1] === 'h';
  const typed = text.replace(/\r?\n/g, '\r');
  const sent = marked ? `\x1b[200~${typed}\x1b[201~` : typed;
  const size = Math.ceil(sent.length / parts);
  for (let start = 0; start < sent.length; start += size) {
    io.stdin.write(sent.slice(start, start + size));
    await yieldToInput();
  }
  await settle(io);
}

// One key press per character, as typing does.
export async function type(io, text) {
  for (const character of text) await send(io, character);
}

export async function resize(io, columns, rows) {
  Object.assign(io.stdout, { columns, rows });
  io.stdout.emit('resize');
  await settle(io);
}

export function locate(io, text) {
  const lines = screen(io);
  const row = lines.findIndex((line) => line.includes(text));
  assert.notEqual(row, -1, `"${text}" is not on screen:\n${lines.join('\n')}`);
  return { x: lines[row].indexOf(text) + 1, y: row + 1 };
}

export async function clickAt(io, { x, y }) {
  await send(io, `\x1b[<0;${x};${y}M\x1b[<0;${x};${y}m`);
}

export async function click(io, text) {
  await clickAt(io, locate(io, text));
}

export async function wheel(io, button, text, times = 1) {
  for (let count = 0; count < times; count += 1) {
    const { x, y } = locate(io, text);
    await send(io, `\x1b[<${button};${x};${y}M`);
  }
}

export function listed(io) {
  const rows = screen(io).flatMap((line) => {
    const match = line.match(/(›?) +((?:skill|agent|instruction)-\d\d) +(?:skill|agent|instruction) +Fixture/);
    return match ? [{ id: match[2], selected: match[1] === '›' }] : [];
  });
  return { first: rows[0]?.id, last: rows.at(-1)?.id, selected: rows.find((row) => row.selected)?.id };
}

// Ctrl+C closes an open dialog first, then leaves.
async function quit(io, completion) {
  let done = false;
  void completion.finally(() => (done = true));
  while (!done) {
    io.stdin.write('\x03');
    await delay(60);
  }
}

// Without the `env` of its own fake clients, a scenario runs where no client is installed: an environment without a PATH
// would reach the ones of the system.
export async function openDashboard(
  t,
  columns,
  rows,
  {
    userSkills = [],
    resources = catalog,
    plugins = [],
    otherCatalogs = [],
    custom,
    env,
    sourceRef = 'a'.repeat(40),
    ready = /Add (?:\(a\) )?│/,
    onboarded = true,
    files = {},
    fetch = async () => ({ ok: true, json: async () => ({ version: '1.0.0' }) }),
    started,
    session = {},
  } = {},
) {
  const root = await mkdtemp(join(tmpdir(), 'kitia-tui-dashboard-'));
  const config = join(root, 'config');
  const registry = {
    catalog_version: 1,
    sources: [
      { name: 'Fixture', repository: 'https://github.com/fixture/team-tools', ...custom },
      ...otherCatalogs.map((name) => ({ name, repository: `https://github.com/fixture/${name.toLowerCase()}` })),
    ],
  };
  await Promise.all(
    [join(config, 'source-catalogs'), join(root, 'project'), join(root, 'user')].map((directory) =>
      mkdir(directory, { recursive: true }),
    ),
  );
  for (const id of userSkills) {
    const directory = join(root, 'user', '.agents', 'skills', id);
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, 'SKILL.md'), `---\nname: ${id}\ndescription: Local ${id}.\n---\n`);
  }
  await Promise.all([
    onboarded && writeFile(join(config, 'onboarding-complete'), '1\n'),
    writeFile(join(config, 'catalogSources.json'), JSON.stringify(registry)),
    writeFile(
      join(config, 'source-catalogs', 'Fixture.json'),
      JSON.stringify({
        catalog_version: 1,
        catalog_name: 'Fixture',
        source_repository: 'fixture/team-tools',
        source_ref: sourceRef,
        resources,
        plugins,
      }),
    ),
  ]);
  // Written last, so that they can replace the ones above. The paths start from `config`, `project` or `user`.
  for (const [path, contents] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), contents);
  }
  const io = terminal(columns, rows);
  const completion = runDashboard({
    ...io,
    project: join(root, 'project'),
    user: join(root, 'user'),
    env: { ...(env ?? (await fakeClients(t, {}))), KITIA_CONFIG_DIR: config },
    version: '1.0.0',
    fetch,
    titleInterval: stillTitle,
    ...session,
  });
  io.completion = completion;
  io.root = root;
  void started?.(io);
  t.after(async () => {
    await quit(io, completion);
    await rm(root, { recursive: true, force: true, maxRetries: 10 });
  });
  await waitFor(io, ready);
  await loaded(io);
  return io;
}

// Installs the resource in the scope with an older tree than the catalog offers, so that an update is available.
export async function installOutdated(io, id, scope = 'user') {
  const path = `.agents/skills/${id}/SKILL.md`;
  const contents = `---\nname: ${id}\n---\n`;
  await mkdir(dirname(join(io.root, scope, path)), { recursive: true });
  await writeFile(join(io.root, scope, path), contents);
  const record = {
    files: { [path]: { sha256: createHash('sha256').update(contents).digest('hex'), executable: false } },
    installed_skill_trees: { [path]: 'b'.repeat(40) },
    source_repository: 'fixture/team-tools',
    source_path: `skills/${id}`,
    source_ref: 'b'.repeat(40),
  };
  const lock = { lock_version: 1, catalog: 'grasdouble/Kitia', sources: { Fixture: { skills: { [id]: record } } } };
  await writeFile(join(io.root, scope, '.agents', 'kitia-lock.json'), JSON.stringify(lock));
  await send(io, 'r');
  await loaded(io);
}

export async function openAdd(t, columns, rows, options) {
  const io = await openDashboard(t, columns, rows, options);
  await send(io, 'a');
  await waitFor(io, /ADD FROM CATALOG/);
  return io;
}

// Without the rows of the title, where the mascot moves on its own.
const still = (io) => screen(io).slice(5);

// Checks that none of these keys, which come with Alt, changes what is on screen.
export async function ignoresAlt(io, keys = altAnswers) {
  const before = still(io);
  for (const key of keys) {
    await send(io, key);
    assert.deepEqual(still(io), before, JSON.stringify(key));
  }
}
