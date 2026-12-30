import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

import {
  catalog,
  click,
  down,
  ids,
  listed,
  lastFrame,
  locate,
  openAdd,
  openDashboard,
  press,
  resize,
  screen,
  send,
  settle,
  up,
  waitFor,
  wheel,
  wordyCatalog,
} from '../../__tests__/dashboard-harness.js';

async function assertUsable(io, id, count = 52) {
  const deadline = performance.now() + 10_000;
  while (listed(io).selected !== id && performance.now() < deadline) await delay(10);
  await settle(io);
  const text = screen(io).join('\n');
  for (const pattern of [
    new RegExp(`ADD FROM CATALOG +${count} results`),
    /Search/,
    /Kind/,
    /License/,
    /RESOURCE +KIND +CATALOG +INSTALLED/,
    new RegExp(`›  ${id} `),
    new RegExp(`│ ${id} +│`, 'i'),
    /\[Back to Catalog\]|Back to Catalog/,
    /Install resource/,
    /Preview \/ audit/,
    /Revisions/,
  ])
    assert.match(text, pattern, `${pattern} is out of view at ${io.stdout.columns}x${io.stdout.rows}:\n${text}`);
  assert.equal(listed(io).selected, id);
}

async function assertDetailsActions(io, id) {
  await settle(io);
  const text = screen(io).join('\n');
  for (const pattern of [/Install resource/, /Preview \/ audit/, /Revisions/]) assert.match(text, pattern);
  assert.equal(listed(io).selected, id);
}

function installed(io) {
  const rows = [...lastFrame(io).matchAll(/(›?) +(local-\d\d) +skill/g)];
  return {
    first: rows[0]?.[2],
    last: rows.at(-1)?.[2],
    selected: rows.find(([, mark]) => mark === '›')?.[2],
  };
}

test('Installed inventory keeps its visible rows until the selection leaves them', async (t) => {
  const io = await openDashboard(t, 140, 50, { userSkills: ids('local', 40) });
  await waitFor(io, /›  local-01/);
  await settle(io);
  const height = Number(installed(io).last.slice(-2));
  const row = (number) => `local-${String(number).padStart(2, '0')}`;

  await press(io, down);
  assert.deepEqual(installed(io), { first: row(1), last: row(height), selected: row(2) });
  await press(io, down, height - 1);
  assert.deepEqual(installed(io), { first: row(2), last: row(height + 1), selected: row(height + 1) });
  await press(io, up);
  assert.deepEqual(installed(io), { first: row(2), last: row(height + 1), selected: row(height) });
});

for (const [columns, rows] of [
  [140, 50],
  [180, 60],
]) {
  test(`Add at ${columns}x${rows} keeps its controls in view and scrolls only when the selection leaves`, async (t) => {
    const io = await openAdd(t, columns, rows);
    await assertUsable(io, 'skill-01');

    // Far enough to leave the window of the tallest terminal.
    await press(io, down, 30);
    await assertUsable(io, 'skill-31');
    const bottom = listed(io);
    assert.equal(bottom.last, 'skill-31');
    assert.notEqual(bottom.first, 'skill-01');

    await press(io, up);
    assert.deepEqual(listed(io), { ...bottom, selected: 'skill-30' });
    const top = Number(bottom.first.slice(-2));
    await press(io, up, 30 - top);
    assert.deepEqual(listed(io), { ...bottom, selected: bottom.first });
    await press(io, up);
    const previous = `skill-${String(top - 1).padStart(2, '0')}`;
    assert.equal(listed(io).first, previous);
    await assertUsable(io, previous);
  });
}

for (const [columns, rows] of [
  [140, 50],
  [180, 60],
]) {
  test(`Add at ${columns}x${rows} follows the wheel and keeps rows and buttons clickable`, async (t) => {
    const io = await openAdd(t, columns, rows);

    await wheel(io, 65, 'skill-01 ', 2);
    await assertUsable(io, 'skill-03');
    await wheel(io, 65, 'RESOURCE', 20);
    await assertUsable(io, 'skill-23');
    const scrolled = listed(io);
    await wheel(io, 64, 'RESOURCE');
    assert.deepEqual(listed(io), { ...scrolled, selected: 'skill-22' });

    await click(io, `${scrolled.first} `);
    await assertUsable(io, scrolled.first);
    assert.equal(listed(io).last, scrolled.last);

    await click(io, 'Install resource');
    await waitFor(io, /INSTALL OPTIONS/);
    await click(io, 'CANCEL');
    await assertUsable(io, scrolled.first);
    assert.equal(listed(io).last, scrolled.last);
  });
}

test('Add at 140x50 reaches the rest of the details without moving the selection', async (t) => {
  const io = await openAdd(t, 140, 50, { resources: wordyCatalog });
  const source = /│ PINNED SOURCE +│ *$/m;
  assert.doesNotMatch(screen(io).join('\n'), source);

  await press(io, '\x1b[6~', 8);
  assert.match(screen(io).join('\n'), source);
  await assertDetailsActions(io, 'skill-01');

  // The wheel over the details scrolls them back.
  const { x, y } = locate(io, 'DETAILS');
  const top = /│ skill-01 +│ *$/m;
  for (let notch = 0; notch < 50 && !top.test(screen(io).join('\n')); notch += 1)
    await send(io, `\x1b[<64;${x};${y + 4}M`);
  assert.doesNotMatch(screen(io).join('\n'), source);
  assert.match(screen(io).join('\n'), top);
  await assertUsable(io, 'skill-01');

  // The next resource starts at the top of its details.
  await send(io, '\x1b[6~');
  await press(io, down, 2);
  await assertUsable(io, 'skill-03');
});

test('Add leaves focus on a control while the selection moves, and Enter activates only that control', async (t) => {
  const io = await openAdd(t, 140, 50);
  await press(io, '\t', 3);
  await press(io, down, 2);
  await assertUsable(io, 'skill-03');
  // The first controls in Tab order are the section tabs, the search and the Kind facet.
  await send(io, '\r');
  await waitFor(io, /✓ All kinds/);
  assert.doesNotMatch(lastFrame(io), /INSTALL OPTIONS/);
});

test('Add keeps selection and filters through resizing, filtering and a cancelled dialog', async (t) => {
  const io = await openAdd(t, 140, 50);
  await send(io, 'l');
  // The tenth Apache-2.0 resource.
  await press(io, down, 9);
  await assertUsable(io, 'skill-19', 26);
  assert.match(screen(io).join('\n'), /Apache-2\.0/);

  await resize(io, 140, 50);
  await assertUsable(io, 'skill-19', 26);
  await press(io, down, 2);
  await assertUsable(io, 'skill-23', 26);

  await send(io, '\r');
  await waitFor(io, /INSTALL OPTIONS/);
  await resize(io, 180, 60);
  await send(io, '\x1b');
  await assertUsable(io, 'skill-23', 26);
  assert.match(screen(io).join('\n'), /Apache-2\.0/);

  await resize(io, 140, 50);
  await assertUsable(io, 'skill-23', 26);

  // A new facet value starts from its first match.
  await send(io, 'l');
  await assertUsable(io, 'skill-02', 26);
  await send(io, 'l');
  await assertUsable(io, 'skill-01');
});

for (const [columns, rows] of [
  [160, 60],
  [180, 60],
]) {
  test(`Add at ${columns}x${rows} shows the whole description before any key`, async (t) => {
    const io = await openAdd(t, columns, rows);
    // The side-by-side Details pane is the last framed column.
    const details = screen(io)
      .map((line) => line.match(/[│┃]([^│┃]*)[│┃] *$/)?.[1] ?? '')
      .join('');
    assert.ok(
      details.replace(/\s/g, '').includes(catalog[0].description.replace(/\s/g, '')),
      `letters are missing from the description:\n${screen(io).join('\n')}`,
    );
  });
}

const description = catalog[0].description.replace(/\s/g, '');

// The side-by-side Details pane is the last framed column, from the table's title row down.
function detailsLines(io) {
  const lines = screen(io);
  const top = lines.findIndex((line) => line.includes('ADD FROM CATALOG'));
  const bottom = lines.findIndex((line, index) => index > top && line.startsWith(' └'));
  return lines.slice(top, bottom).map((line) => line.match(/[│┃]([^│┃]*)[│┃] *$/)?.[1].trim() ?? '');
}

// The description text in view, without spaces: a letter cut at a wrapped line makes it stop matching the source.
function visibleDescription(io) {
  const lines = detailsLines(io).filter((line) => line && !/^(DETAILS.*|.*─{9}.*|skill|skill-\d\d)$/.test(line));
  const end = lines.findIndex((line) => /^(CATALOG|Fixture|LICENSE|INSTALLED IN|PINNED SOURCE|╭)/.test(line));
  return lines.slice(0, end).join('').replace(/\s/g, '');
}

// The minimum width, where the Details pane is narrowest, with and without the inventory breakdown of tall terminals.
for (const [columns, rows] of [
  [140, 50],
  [140, 60],
]) {
  test(`Add at ${columns}x${rows} shows the description in Details and loses no letters while paging`, async (t) => {
    const io = await openAdd(t, columns, rows);
    await assertDetailsActions(io, 'skill-01');
    assert.match(visibleDescription(io), /Descriptionforskill-01\.Alongdetailsentence\./);

    let previous;
    for (let page = 0; page < 8 && previous !== detailsLines(io).join('\n'); page += 1) {
      previous = detailsLines(io).join('\n');
      const text = visibleDescription(io);
      assert.ok(description.includes(text), `not part of the description: ${text}\n${screen(io).join('\n')}`);
      await send(io, '\x1b[6~');
    }

    await send(io, down);
    await assertDetailsActions(io, 'skill-02');
    const moved = catalog[1].description.replace(/\s/g, '');
    const shown = visibleDescription(io);
    assert.ok(
      shown.startsWith('Descriptionforskill-02.') && moved.startsWith(shown),
      `lost letters after a move: ${shown}\n${screen(io).join('\n')}`,
    );
  });
}
