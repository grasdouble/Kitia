import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  click,
  down,
  enter,
  escape,
  lastFrame,
  openDashboard,
  press,
  screen,
  send,
  tab,
  type,
  up,
  waitFor,
  wheel,
} from '../../__tests__/dashboard-harness.js';
import { unreachableRepositories } from '../../__tests__/fake-clients.js';
import { localRepositories } from '../../__tests__/local-repositories.js';

const selected = (io) => lastFrame(io).match(/› +(Fixture|Second|Third)\b/)?.[1];
const right = '\x1b[C';

async function openCatalogs(t) {
  const io = await openDashboard(t, 140, 50, { otherCatalogs: ['Second', 'Third'] });
  await send(io, 'g');
  await waitFor(io, /›  Fixture/);
  return io;
}

test('Manage Catalog arrows wrap around the catalogs, also while searching', async (t) => {
  const io = await openCatalogs(t);
  await press(io, up);
  assert.equal(selected(io), 'Third');
  await press(io, down);
  assert.equal(selected(io), 'Fixture');

  await send(io, 'f');
  await type(io, 'i');
  await press(io, up);
  assert.equal(selected(io), 'Third');
  await press(io, down);
  assert.equal(selected(io), 'Fixture');
});

test('Backspace leaves the removal and export dialogs of Manage Catalog open', async (t) => {
  const io = await openCatalogs(t);
  // Terminals send either code for Backspace.
  const backspace = async (title) => {
    for (const key of ['\x7f', '\b']) await send(io, key);
    assert.match(lastFrame(io), title);
  };

  await send(io, '\x1b[3~');
  await backspace(/Choose a user catalog to remove/);
  await send(io, enter);
  await backspace(/CONFIRM CATALOG REMOVAL/);
  await send(io, escape);
  await send(io, escape);
  await send(io, 'x');
  await backspace(/EXPORT CATALOGS/);
});

test('A failed catalog refresh keeps the dashboard open and shows why, for one catalog and for all', async (t) => {
  await unreachableRepositories(t);
  const io = await openDashboard(t, 140, 50, { otherCatalogs: ['Second'] });
  await send(io, 'g');
  await waitFor(io, /UNKNOWN/);

  await send(io, 'r');
  await waitFor(io, /Catalog Fixture was not refreshed\. Failed: 1 catalog\./);
  await send(io, 's');
  await waitFor(io, /CATALOG REFRESH ERRORS[\s\S]*Fixture: Command failed/);
  await send(io, escape);
  await send(io, escape);
  await send(io, 'R');
  await waitFor(io, /Failed: 2 catalogs\./);
  await send(io, 's');
  await waitFor(io, /Fixture: Command failed[\s\S]*Second: Command failed/);
  await send(io, escape);
  await send(io, escape);
  assert.doesNotMatch(lastFrame(io), /REFRESH CATALOG/);
  assert.match(lastFrame(io), /CONNECTED CATALOGS/);
});

test('An unreachable catalog keeps its cached count, without the raw output', async (t) => {
  await unreachableRepositories(t);
  const io = await openDashboard(t, 140, 50);
  await send(io, 'g');
  await waitFor(io, /›  Fixture +52 +0 +UNKNOWN/);
  await send(io, '\x1b[6~');
  assert.match(lastFrame(io), /RESOURCES[\s\S]*INSTALLED/);
  assert.doesNotMatch(lastFrame(io), /Command failed|fatal:/);
});

// A `git` that answers only once `release` exists, so that the freshness check can be held.
async function heldRepositories(t) {
  const directory = await mkdtemp(join(tmpdir(), 'kitia-tui-held-'));
  const release = join(directory, 'release');
  const script = `#!/bin/sh\nwhile [ ! -e '${release}' ]; do sleep 0.05; done\nexit 128\n`;
  await writeFile(join(directory, 'git'), script, { mode: 0o755 });
  const { PATH } = process.env;
  process.env.PATH = `${directory}:/bin:/usr/bin`;
  t.after(async () => {
    process.env.PATH = PATH;
    await writeFile(release, '');
    await rm(directory, { recursive: true, force: true });
  });
  return () => writeFile(release, '');
}

test('The catalogs are listed at once, then checked, under the installation tallies', async (t) => {
  const release = await heldRepositories(t);
  const io = await openDashboard(t, 140, 50, { otherCatalogs: ['Zeta', 'Alpha'] });
  await send(io, 'g');
  // In the order they were added, each sleeping until its repository is checked.
  await waitFor(io, /Fixture +52 +0 +\(-\.-\)[\s\S]*Zeta +0 +0 +\(-\.-\)[\s\S]*Alpha +0 +0 +\(-\.-\)/);
  assert.match(lastFrame(io), /PROJECT[\s\S]*USER[\s\S]*UPDATES[\s\S]*CONNECTED CATALOGS 3/);
  assert.match(lastFrame(io), /A add · P presets · E edit · R refresh · Shift\+R refresh all · Delete remove/);
  assert.match(lastFrame(io), /F filter · Tab focus controls[\s\S]*D details[\s\S]*Esc back/);
  await release();
  await waitFor(io, /Fixture +52 +0 +UNKNOWN/);
});

test('Tab goes from the section tabs through the search, the sort and the buttons', async (t) => {
  const io = await openCatalogs(t);
  // Tabs, search, sort, then the buttons as one stop: Back to Catalog, Add catalog.
  await press(io, tab, 4);
  await send(io, right);
  await send(io, enter);
  await waitFor(io, /ADD CATALOG[\s\S]*Catalog name:/);
});

test('Manage Catalog follows the wheel around both ends', async (t) => {
  const io = await openCatalogs(t);
  await wheel(io, 64, 'RESOURCES');
  assert.equal(selected(io), 'Third');
  await wheel(io, 65, 'RESOURCES', 2);
  assert.equal(selected(io), 'Second');
});

// Fixture stays selected while the search leaves only Zeta and Zulu in the list.
async function hideSelected(t) {
  const io = await openDashboard(t, 140, 50, { otherCatalogs: ['Zeta', 'Zulu'] });
  await send(io, 'g');
  await waitFor(io, /›  Fixture/);
  // Select Fixture explicitly: without a choice, the first listed catalog is selected.
  await send(io, '1');
  await send(io, 'f');
  await type(io, 'z');
  return io;
}

const chosen = (io) => lastFrame(io).match(/› +(Fixture|Zeta|Zulu)\b/)?.[1];

test('Up reaches the last catalog after search hides the selected one', async (t) => {
  const io = await hideSelected(t);
  await press(io, up);
  assert.equal(chosen(io), 'Zulu');
});

test('The wheel going up reaches the last catalog after search hides the selected one', async (t) => {
  const io = await hideSelected(t);
  await wheel(io, 64, 'RESOURCES');
  assert.equal(chosen(io), 'Zulu');
});

test('The selected catalog stays selected through search, sort and a cancelled dialog', async (t) => {
  const io = await openCatalogs(t);
  await press(io, up);
  assert.equal(selected(io), 'Third');
  await send(io, 'f');
  await send(io, enter);
  assert.equal(selected(io), 'Third');
  // Sorting by name moves the catalog within the list, not the selection.
  await click(io, 'Default');
  assert.equal(selected(io), 'Third');
  await send(io, 'x');
  await send(io, escape);
  assert.equal(selected(io), 'Third');
});

test('Delete preselects the selected catalog', async (t) => {
  const io = await openCatalogs(t);
  await press(io, down);
  assert.equal(selected(io), 'Second');
  await send(io, '\x1b[3~');
  await send(io, enter);
  await waitFor(io, /CONFIRM CATALOG REMOVAL[\s\S]*Remove catalog Second\?/);
});

const sources = async (io) =>
  JSON.parse(await readFile(join(io.root, 'config', 'catalogSources.json'), 'utf8')).sources;

test('Custom add refuses a bad URL at its step, and its edit shows and saves the entries', async (t) => {
  await localRepositories(t, { 'https://github.com/fixture/own': ['skills/one/SKILL.md', 'more/two/SKILL.md'] });
  const io = await openCatalogs(t);
  await send(io, 'a');
  await type(io, 'Own');
  await send(io, enter);
  await type(io, 'notaurl');
  await send(io, enter);
  await waitFor(io, /HTTPS GitHub URL: notaurl▏[\s\S]*Enter an HTTPS GitHub repository URL\./);
  for (const _ of 'notaurl') await send(io, '\x7f');
  await type(io, 'https://github.com/fixture/own');
  await send(io, enter);
  await send(io, right);
  await send(io, enter);
  await send(io, enter);
  await type(io, 'skills');
  await send(io, enter);
  await send(io, enter);
  await waitFor(io, /Catalog added: Own · 1 resource indexed\./);
  await send(io, enter);
  const own = async () => (await sources(io)).find(({ name }) => name === 'Own');
  assert.deepEqual((await own()).entries, [{ kind: 'skill', path: 'skills' }]);

  // Own was added last.
  await waitFor(io, /Own +1/);
  await press(io, up);
  await send(io, 'e');
  for (const _ of ['name', 'url', 'setup']) await send(io, enter);
  await waitFor(io, /› skill ← skills/);
  await send(io, 'a');
  await send(io, enter);
  await type(io, 'more');
  await send(io, enter);
  await send(io, enter);
  await waitFor(io, /Catalog updated: Own · 2 resources indexed\./);
  assert.deepEqual((await own()).entries, [
    { kind: 'skill', path: 'skills' },
    { kind: 'skill', path: 'more' },
  ]);
});

test('a preset added twice is refused in its dialog and leaves the catalogs readable', async (t) => {
  await localRepositories(t, { 'https://github.com/mattpocock/skills': ['skills/one/SKILL.md'] });
  const io = await openCatalogs(t);
  await send(io, 'p');
  await send(io, down);
  await send(io, enter);
  // A preset is saved under its catalog name, as in the legacy TUI.
  await waitFor(io, /Catalog added: matt-pocock · 1 resource indexed\./);
  await send(io, enter);
  await waitFor(io, /matt-pocock +1/);
  await send(io, 'p');
  await send(io, down);
  await send(io, enter);
  await waitFor(io, /ADD CATALOG RESULT[\s\S]*Catalog add failed: Catalog already exists: matt-pocock/);
  assert.equal((await sources(io)).filter(({ name }) => name === 'matt-pocock').length, 1);
});

test('the last page of the details fills the row under their buttons, and the first one leaves it blank', async (t) => {
  const io = await openCatalogs(t);
  const page = () => {
    const rows = screen(io).map((line) => line.split('│')[2]?.trim());
    const first = rows.indexOf('catalog') >= 0 ? rows.indexOf('catalog') : rows.indexOf('REPOSITORY') - 1;
    const button = rows.findIndex((_row, index) => screen(io)[index].includes('│ Edit │'));
    return { top: rows[first], under: screen(io)[button + 2].split('│').at(-2)?.trim() };
  };
  assert.deepEqual(page(), { top: 'catalog', under: '' });
  await send(io, '\x1b[6~');
  assert.equal(page().top, '');
  assert.match(lastFrame(io), /INSTALLED[\s\S]*│ Edit │/);
  assert.equal(page().under, undefined);
  await send(io, '\x1b[5~');
  assert.deepEqual(page(), { top: 'catalog', under: '' });
});

test('D hides the details of every page, not only of Manage Catalog', async (t) => {
  const io = await openCatalogs(t);
  await send(io, 'd');
  assert.doesNotMatch(lastFrame(io), /DETAILS/);
  await send(io, escape);
  await waitFor(io, /INSTALLED RESOURCES/);
  assert.doesNotMatch(lastFrame(io), /DETAILS/);
  await send(io, 'd');
  await send(io, 'g');
  assert.match(lastFrame(io), /│ DETAILS/);
});
