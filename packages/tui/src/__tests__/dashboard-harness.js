import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import { setTimeout as delay, setImmediate as yieldToInput } from 'node:timers/promises';

const previousCi = process.env.CI;
delete process.env.CI;
const { runDashboard } = await import('../dashboard/launch.js');
if (previousCi !== undefined) process.env.CI = previousCi;

const escapes = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;
export const up = '\x1b[A';
export const down = '\x1b[B';
export const right = '\x1b[C';
export const enter = '\r';
export const escape = '\x1b';
export const tab = '\t';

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

function terminal(columns, rows) {
  const stdin = new PassThrough();
  stdin.isTTY = true;
  stdin.setRawMode = () => {};
  const chunks = [];
  const stdout = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(chunk.toString());
      callback();
    },
  });
  Object.assign(stdout, { columns, rows, isTTY: true });
  const stderr = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  return { stdin, stdout, stderr, chunks };
}

export function lastFrame({ chunks }) {
  return (chunks.findLast((chunk) => chunk.replace(escapes, '').includes('\n')) ?? '').replace(escapes, '');
}

// What a terminal of this size shows: everything above the last `rows` lines has scrolled away.
export function screen(io) {
  return lastFrame(io).replace(/\n$/, '').split('\n').slice(-io.stdout.rows);
}

export async function settle(io) {
  let seen = -1;
  while (seen !== io.chunks.length) {
    seen = io.chunks.length;
    // Ink reads the input on the next tick. Its timers must start first, or a slow machine can fire this one before a
    // pending Escape is flushed, and the next key press would then be read as Alt+key.
    await yieldToInput();
    // Ink draws up to 34 ms after a change, and starts that wait again when the animated title changes meanwhile.
    await delay(80);
  }
}

// Matches the whole frame: whether the content is in view is for each scenario to assert.
export async function waitFor(io, pattern) {
  const deadline = performance.now() + 3_000;
  while (!pattern.test(lastFrame(io)) && performance.now() < deadline) await delay(10);
  await settle(io);
  assert.match(lastFrame(io), pattern);
}

export async function send(io, input) {
  io.stdin.write(input);
  // The pointer transport, then Ink, each hold a lone Escape in case it starts a longer sequence.
  if (input.endsWith(escape)) for (const hold of [25, 20]) await delay(hold + 5);
  await settle(io);
}

export async function press(io, key, times = 1) {
  for (let count = 0; count < times; count += 1) await send(io, key);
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

export async function openDashboard(
  t,
  columns,
  rows,
  {
    userSkills = [],
    resources = catalog,
    plugins = [],
    otherCatalogs = [],
    env = {},
    ready = /Add \(a\)/,
    onboarded = true,
  } = {},
) {
  const root = await mkdtemp(join(tmpdir(), 'kitia-tui-dashboard-'));
  const config = join(root, 'config');
  const registry = {
    catalog_version: 1,
    sources: [
      { name: 'Fixture', repository: 'https://github.com/fixture/team-tools' },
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
        source_ref: 'a'.repeat(40),
        resources,
        plugins,
      }),
    ),
  ]);
  const io = terminal(columns, rows);
  const completion = runDashboard({
    ...io,
    project: join(root, 'project'),
    user: join(root, 'user'),
    env: { ...env, KITIA_CONFIG_DIR: config },
    version: '1.0.0',
    fetch: async () => ({ ok: true, json: async () => ({ version: '1.0.0' }) }),
  });
  io.completion = completion;
  io.root = root;
  t.after(async () => {
    // Ctrl+C leaves from any editor, menu or dialog.
    io.stdin.write('\x03');
    await completion;
    await rm(root, { recursive: true, force: true });
  });
  await waitFor(io, ready);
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
}

export async function openAdd(t, columns, rows, options) {
  const io = await openDashboard(t, columns, rows, options);
  await send(io, 'a');
  await waitFor(io, /ADD FROM CATALOG/);
  return io;
}
