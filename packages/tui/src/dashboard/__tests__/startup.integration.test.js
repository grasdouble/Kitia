import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import {
  enter,
  escape,
  ids,
  lastFrame,
  openAdd,
  openDashboard,
  right,
  screen,
  send,
  waitFor,
} from '../../__tests__/dashboard-harness.js';

const lock = 'user/.agents/kitia-lock.json';
const registry = 'config/catalogSources.json';
const plain = (io) => screen(io).join('\n');
const words = (io) => plain(io).replace(/[│\s]+/g, ' ');

test('the dashboard waits for its first workspace, and then shows it', async (t) => {
  const io = await openDashboard(t, 160, 50, { userSkills: ids('local', 2) });
  const frames = io.chunks.join('').split('\x1b[?2026h');
  const waiting = frames.filter((frame) => frame.includes('Loading inventory and catalogs...'));
  assert.ok(waiting.length > 0);
  // The wait never covers what is above the list.
  for (const frame of waiting) assert.ok(frame.split('\n').findIndex((line) => line.includes('┌─ LOADING ─')) > 25);
  await waitFor(io, /2 results/);
  assert.doesNotMatch(plain(io), /LOADING/);
});

test('an unreadable list of catalogs stops the dashboard, which can only be left', async (t) => {
  const io = await openDashboard(t, 160, 50, {
    files: { [registry]: '{ nope' },
    ready: /┌─ COULD NOT LOAD WORKSPACE ─/,
  });
  assert.match(words(io), /JSON at position 2 .*Press Q or Ctrl\+C to quit\./);
  assert.match(plain(io), /0 managed · 0 unmanaged +0 │/);
  for (const key of ['a', 'm', enter, escape]) await send(io, key);
  assert.match(plain(io), /COULD NOT LOAD WORKSPACE/);
  io.stdin.write('q');
  assert.equal(await io.completion, 0);
});

test('a refresh that fails says why and keeps the list', async (t) => {
  const io = await openDashboard(t, 160, 50, { userSkills: ids('local', 2) });
  await waitFor(io, /›  local-01/);
  await writeFile(join(io.root, registry), '{ nope');
  await send(io, 'r');
  await waitFor(io, /Could not refresh inventory: Expected property name/);
  assert.match(plain(io), /2 results[\s\S]*›  local-01/);
});

const lockCases = [
  ['{ nope', /USER · CATALOG_ERROR: Cannot read \.agents\/kitia-lock\.json: Expected property name/],
  [
    '{"lock_version":0,"sources":{}}',
    /USER · CATALOG_ERROR: Invalid installation state in \.agents\/kitia-lock\.json; restore it from version control before continuing\./,
  ],
  [
    '{"lock_version":7,"sources":{}}',
    /USER · UNSUPPORTED_INVENTORY_VERSION: Installation inventory version 7 is not supported by this CLI \(supported: 1\)\. Use a compatible CLI version;/,
  ],
  [
    '{"lock_version":1,"sources":{"Fixture":{"hooks":{}}}}',
    /USER · UNSUPPORTED_RESOURCE_KIND: Source inventory contains unsupported resource collection 'hooks'\./,
  ],
];
for (const [contents, expected] of lockCases) {
  test(`an unreadable installation inventory is told once, for its scope: ${contents}`, async (t) => {
    const io = await openDashboard(t, 200, 50, { files: { [lock]: contents } });
    await waitFor(io, expected);
    assert.match(plain(io), /│ USER +│[^\n]*\n[^\n]*│ 0 managed · 0 unmanaged +0 │ │ 0 current/);
    // One blank row on both sides.
    assert.match(plain(io), /╯ *\n *\n USER · [\s\S]*?\n *\n ┌─/);
    assert.equal(
      plain(io).match(/kitia-lock|USER · /g).length,
      contents.includes('7') || contents.includes('hooks') ? 1 : 2,
    );
    await send(io, '2');
    assert.doesNotMatch(plain(io), /USER · /);
  });
}

test('a catalog without an index is told above the inventory, not in Add', async (t) => {
  const io = await openDashboard(t, 160, 50, { otherCatalogs: ['Broken'] });
  await waitFor(
    io,
    / CATALOG · CATALOG_UNAVAILABLE: Broken catalog unavailable: Catalog index not found for Broken *\n/,
  );
  await send(io, 'a');
  await waitFor(io, /ADD FROM CATALOG/);
  assert.doesNotMatch(plain(io), /Broken/);
});

test('the guide explains each page, and ends in the inventory wherever it was opened', async (t) => {
  const io = await openAdd(t, 160, 50);
  await send(io, '?');
  assert.match(words(io), /1\/3 · CATALOG .*Your installed resources live here\. .*ENTER \/ SPACE \/ → NEXT/);
  await send(io, right);
  assert.match(words(io), /2\/3 · ADD .*Add lists resources indexed by Kitia\. .*F filter · Enter select/);
  assert.match(plain(io), /ADD FROM CATALOG/);
  await send(io, ' ');
  assert.match(words(io), /3\/3 · MANAGE CATALOG .*Manage the GitHub catalogs that supply resources\./);
  await send(io, escape);
  assert.match(plain(io), /INSTALLED RESOURCES/);
  assert.doesNotMatch(plain(io), /3\/3/);
});

test('a new version names both versions and its changelog', async (t) => {
  const fetch = async () => ({ ok: true, json: async () => ({ version: '2.1.0' }) });
  const io = await openDashboard(t, 160, 50, { fetch, ready: /┌─ NEW VERSION AVAILABLE ─/ });
  await waitFor(io, /If self-update is unavailable/);
  assert.match(
    words(io),
    /A newer version of Kitia is available\. .*Installed: 1\.0\.0 .*Available: 2\.1\.0 .*packages\/kitia\/ .*CHANGELOG\.md#210/,
  );
  await send(io, enter);
  assert.doesNotMatch(lastFrame(io), /NEW VERSION/);
});
