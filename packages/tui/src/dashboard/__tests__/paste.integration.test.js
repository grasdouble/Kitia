import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import {
  enter,
  escape,
  lastFrame,
  openAdd,
  openDashboard,
  paste,
  resize,
  screen,
  send,
  type,
  waitFor,
} from '../../__tests__/dashboard-harness.js';

const remove = '\x1b[3~';
// What answers a question when it is typed, alone or between the escape sequences of a copied log.
const answers = [
  'y',
  'Y',
  '\n',
  ' ',
  'log \x1b[31my\x1b[0m\x1b[C\x1b[C\n',
  'a\x7fy',
  'a\by',
  '\x1b[201~y\n',
  '\x1b[201~y',
];

test('a pasted text never answers the questions of a removal', async (t) => {
  const io = await openDashboard(t, 140, 50, { userSkills: ['local'] });
  const entry = join(io.root, 'user/.agents/skills/local/SKILL.md');
  await waitFor(io, /›  local/);
  await send(io, remove);
  for (const question of [/CONFIRM REMOVE/, /CONFIRM PERMANENT REMOVAL/]) {
    await waitFor(io, question);
    const before = screen(io).slice(5);
    for (const text of answers) {
      await paste(io, text);
      assert.deepEqual(screen(io).slice(5), before, JSON.stringify(text));
    }
    assert.equal(existsSync(entry), true);
    await send(io, 'y');
  }
  await waitFor(io, /No (?:installed )?resources|INSTALLED RESOURCES 0|0 results/);
  assert.equal(existsSync(entry), false);
});

test('a pasted text presses no shortcut of a page', async (t) => {
  const io = await openDashboard(t, 140, 50, { userSkills: ['local'] });
  await waitFor(io, /›  local/);
  const before = screen(io).slice(5);
  for (const text of ['a', 'g', 'a\x7fg', 'q', '\x03']) {
    await paste(io, text);
    assert.deepEqual(screen(io).slice(5), before, JSON.stringify(text));
  }
  await send(io, 'g');
  await waitFor(io, /CATALOG +RESOURCES +INSTALLED/);
});

test('a text pasted while the dashboard is too small is dropped', async (t) => {
  const io = await openDashboard(t, 140, 50, { userSkills: ['local'] });
  await waitFor(io, /›  local/);
  await send(io, 'f');
  await resize(io, 100, 40);
  await paste(io, 'hidden');
  await resize(io, 140, 50);
  await waitFor(io, /›  local/);
  assert.doesNotMatch(lastFrame(io), /hidden/);
});

test('a text is pasted into a search, on one line and without escape sequences', async (t) => {
  const io = await openAdd(t, 140, 50);
  await send(io, 'f');
  await paste(io, 'skill\x1b[31m-\x1b[0m07\n');
  await waitFor(io, /│ skill-07▏ +│/);
  assert.match(lastFrame(io), /›  skill-07/);
});

test('a text is pasted into the file search of a preview only while it is open', async (t) => {
  const io = await openDashboard(t, 140, 50, { userSkills: ['local'] });
  await waitFor(io, /›  local/);
  await send(io, 'p');
  await waitFor(io, /SOURCE TREE/);
  await paste(io, 'SKI');
  assert.doesNotMatch(lastFrame(io), /Find a file/);
  await send(io, '/');
  await paste(io, 'SKI\n');
  await waitFor(io, /Find a file: SKI▏/);
});

test('a catalog is added with a pasted name and address, and Enter is still typed', async (t) => {
  const io = await openDashboard(t, 140, 50);
  await send(io, 'g');
  await waitFor(io, /CATALOG +RESOURCES +INSTALLED/);
  await send(io, 'a');
  await paste(io, 'My\nTeam\n');
  await waitFor(io, /Catalog name: My Team▏/);
  await send(io, enter);
  await paste(io, 'https://github.com/acme/tools\n', 5);
  await waitFor(io, /HTTPS GitHub URL: https:\/\/github\.com\/acme\/tools▏/);
  await send(io, escape);
});

test('a configuration that is pasted in parts keeps its lines, and is not reviewed by its own text', async (t) => {
  const io = await openDashboard(t, 140, 50);
  const registry = join(io.root, 'config/catalogSources.json');
  const before = readFileSync(registry, 'utf8');
  await send(io, 'g');
  await waitFor(io, /CATALOG +RESOURCES +INSTALLED/);
  await send(io, 'I');
  const sources = [{ name: 'Team', repository: 'https://github.com/acme/team' }];
  const text = JSON.stringify({ catalog_version: 1, sources, note: 'x'.repeat(150_000) }, null, 2);
  await paste(io, `${text}\x13\x1b[115;5u`, 9);
  await waitFor(io, /Paste the JSON catalog configuration below:/);
  await send(io, '\x13');
  await waitFor(io, /\[x\] Team · https:\/\/github\.com\/acme\/team/);
  await paste(io, '\x13');
  assert.match(lastFrame(io), /\[x\] Team/);
  assert.equal(readFileSync(registry, 'utf8'), before);
});

// Longer than the dashboard waits for the rest of a paste.
const stall = () => new Promise((resolve) => setTimeout(resolve, 5300));

test('the late rest of a paste never answers the questions of a removal', async (t) => {
  const io = await openDashboard(t, 140, 50, { userSkills: ['local'] });
  const entry = join(io.root, 'user/.agents/skills/local/SKILL.md');
  await waitFor(io, /›  local/);
  await send(io, remove);
  for (const [question, rest] of [
    [/CONFIRM REMOVE/, 'y\x1b[201~'],
    [/CONFIRM PERMANENT REMOVAL/, 'y'],
  ]) {
    await waitFor(io, question);
    const before = screen(io).slice(5);
    await send(io, '\x1b[200~start');
    await stall();
    await send(io, rest);
    assert.deepEqual(screen(io).slice(5), before, JSON.stringify(rest));
    // The end mark gives the keys back at once. Without it, a pause does.
    if (!rest.endsWith('~')) await stall();
    assert.equal(existsSync(entry), true);
    await send(io, 'y');
  }
  await waitFor(io, /INSTALLED RESOURCES/);
  assert.equal(existsSync(entry), false);
});

test('Escape and Ctrl+C leave a paste whose end does not come', async (t) => {
  const io = await openDashboard(t, 140, 50);
  await send(io, 'g');
  await waitFor(io, /CATALOG +RESOURCES +INSTALLED/);
  for (const leave of [escape, '\x1b[27u']) {
    await send(io, 'a');
    await waitFor(io, /Catalog name: …?▏/);
    await send(io, '\x1b[200~lost');
    await send(io, leave);
    assert.doesNotMatch(lastFrame(io), /Catalog name:/, JSON.stringify(leave));
  }
  let left = false;
  void io.completion.then(() => (left = true));
  await send(io, '\x1b[200~lost');
  io.stdin.write('\x03');
  await new Promise((resolve) => setTimeout(resolve, 1000));
  assert.equal(left, true);
});
