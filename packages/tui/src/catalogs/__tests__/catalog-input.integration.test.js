import assert from 'node:assert/strict';
import test from 'node:test';

import {
  catalog,
  click,
  clickAt,
  down,
  enter,
  escape,
  ids,
  lastFrame,
  listed,
  locate,
  openAdd,
  press,
  resize,
  screen,
  send,
  tab,
  type,
  up,
  waitFor,
  wheel,
  wordyCatalog,
} from '../../__tests__/dashboard-harness.js';

const shiftTab = '\x1b[Z';

function results(io) {
  return Number(
    screen(io)
      .join('\n')
      .match(/(\d+) results/)?.[1],
  );
}

// The values under the filter labels, on a terminal wide enough to show them in full.
function filters(io) {
  const lines = screen(io);
  const labels = lines.findIndex((line) => /Search .*Kind .*Catalog .*License /.test(line));
  const [search, kind, catalogName, license] = (lines[labels + 2] ?? '')
    .split('│')
    // Facet values end with the arrow of their menu, and the search with its cursor.
    .map((value) => value.trim().replace(/[▾▏]$/, ''))
    .filter(Boolean);
  return { search, kind, catalog: catalogName, license };
}

function menu(io) {
  return screen(io).flatMap((line) => {
    const option = line.match(/│ ([ ›]) ([ ✓]) ([\w.-]+(?: [\w.-]+)*) *│/);
    return option ? [{ label: option[3], active: option[1] === '›', checked: option[2] === '✓' }] : [];
  });
}

const labels = (io) => menu(io).map(({ label }) => label);

// A menu is placed by a second render, which an otherwise unchanged screen can deliver late: wait for it.
const menuOpened = (io) => waitFor(io, /│ [ ›] ✓ /);

async function openWith(io, key) {
  await send(io, key);
  await menuOpened(io);
}

async function openFacet(io, label) {
  await click(io, label);
  await menuOpened(io);
}

async function choose(io, label) {
  const y = screen(io).findIndex((line) => new RegExp(`│ [ ›] [ ✓] ${label} *│`).test(line));
  assert.notEqual(y, -1, `the menu has no "${label}" option:\n${screen(io).join('\n')}`);
  await clickAt(io, { x: screen(io)[y].indexOf(` ${label} `) + 2, y: y + 1 });
}
const activeOption = (io) => menu(io).find(({ active }) => active)?.label;
const checkedOption = (io) => menu(io).find(({ checked }) => checked)?.label;

function assertNothingOpened(io) {
  assert.doesNotMatch(lastFrame(io), /INSTALL OPTIONS|SOURCE TREE|Loading source|Revisions of|GETTING STARTED/i);
  assert.match(lastFrame(io), /ADD FROM CATALOG/);
}

test('Escape while editing Add search clears the query and License, keeps Catalog and Kind, and stays in Add', async (t) => {
  const io = await openAdd(t, 140, 50);
  await type(io, 'ckkkl');
  await press(io, down, 2);
  await send(io, 'f');
  await type(io, 'skill-19');
  assert.equal(results(io), 1);

  await send(io, escape);
  // Ink holds a lone Escape back to tell it from a key sequence, so it can be handled after the input has settled.
  await waitFor(io, /40 results/);
  assert.deepEqual(filters(io), {
    search: 'Search resources…',
    kind: 'skill',
    catalog: 'Fixture',
    license: 'All licenses',
  });
  assert.equal(results(io), 40);
  assert.equal(listed(io).selected, 'skill-01');

  // The keys are shortcuts again.
  await send(io, 'l');
  assert.equal(filters(io).license, 'Apache-2.0');
  assert.equal(filters(io).search, 'Search resources…');
});

test('Add restores its query, filters and selection when it is opened again', async (t) => {
  const io = await openAdd(t, 140, 50);
  await type(io, 'kkkl');
  await send(io, 'f');
  await type(io, 'skill-1');
  await send(io, enter);
  await press(io, down, 2);
  const expected = { search: 'skill-1', kind: 'skill', catalog: 'All catalogs', license: 'Apache-2.0' };
  assert.deepEqual(filters(io), expected);
  assert.equal(listed(io).selected, 'skill-15');

  for (const leave of [escape, 'i']) {
    await send(io, leave);
    await waitFor(io, /│ Add │/);
    assert.doesNotMatch(lastFrame(io), /ADD FROM CATALOG/);
    await send(io, 'a');
    await waitFor(io, /ADD FROM CATALOG/);
    assert.deepEqual(filters(io), expected);
    assert.equal(results(io), 5);
    assert.equal(listed(io).selected, 'skill-15');
    assert.match(screen(io).join('\n'), /│ skill-15 +│/i);
  }
});

test('Keys typed in Add search reach neither page shortcuts nor navigation', async (t) => {
  const io = await openAdd(t, 140, 50);
  await send(io, 'f');
  await type(io, 'pvicklotsqm?1a');
  assertNothingOpened(io);
  assert.equal(filters(io).search, 'pvicklotsqm?1a');
});

test('Add search moves the selection with the arrows and leaves the details where they are', async (t) => {
  const io = await openAdd(t, 140, 50, { resources: wordyCatalog });
  await send(io, 'f');
  await type(io, 'skill');
  await press(io, down, 2);
  assert.equal(listed(io).selected, 'skill-03');
  await send(io, up);
  assert.equal(listed(io).selected, 'skill-02');

  const top = /Description for skill-02\./;
  assert.match(screen(io).join('\n'), top);
  assert.doesNotMatch(lastFrame(io), /PgUp\/PgDn/, 'the page keys belong to the list and the actions');
  await send(io, '\x1b[6~');
  assert.match(screen(io).join('\n'), top);

  await send(io, enter);
  await openFacet(io, 'License');
  await send(io, '\x1b[6~');
  assert.match(screen(io).join('\n'), top);
});

test('Changing the query or a facet selects the first result, and sorting keeps the selection', async (t) => {
  const io = await openAdd(t, 140, 50);
  const selectedAfter = async (change) => {
    await press(io, down, 4);
    await change();
    return listed(io).selected;
  };

  assert.equal(await selectedAfter(() => send(io, 'l')), 'skill-01');
  const kindFromMenu = async () => {
    await openFacet(io, 'Kind');
    await choose(io, 'skill');
  };
  assert.equal(await selectedAfter(kindFromMenu), 'skill-01');
  await send(io, 'f');
  assert.equal(await selectedAfter(() => type(io, 'skill')), 'skill-01');
  await send(io, enter);
  assert.equal(await selectedAfter(() => send(io, 'o')), 'skill-05');
});

test('Add search ends on a click on a control or on Tab, keeping the query', async (t) => {
  const io = await openAdd(t, 140, 50);
  await send(io, 'f');
  await type(io, 'skill');

  // A click on nothing leaves the search open.
  await click(io, 'ADD FROM CATALOG');
  await send(io, '-');
  assert.equal(filters(io).search, 'skill-');

  await click(io, 'skill-02 ');
  assert.equal(listed(io).selected, 'skill-02');
  await send(io, 'l');
  assert.equal(filters(io).license, 'Apache-2.0');
  assert.equal(filters(io).search, 'skill-');

  await send(io, 'f');
  await send(io, '0');
  await send(io, tab);
  await send(io, 'k');
  assert.equal(filters(io).search, 'skill-0');
  assert.equal(filters(io).kind, 'agent');
});

test('Enter applies the Add query without activating the action that had focus', async (t) => {
  const io = await openAdd(t, 140, 50);
  await send(io, shiftTab);
  await send(io, 'f');
  await type(io, 'skill');
  await send(io, enter);
  assertNothingOpened(io);
  assert.equal(filters(io).search, 'skill');
  assert.equal(results(io), 40);
});

test('Enter opens the selected resource of Add from the tabs too', async (t) => {
  const io = await openAdd(t, 140, 50);
  await send(io, tab);
  assert.match(lastFrame(io), /› Catalog \d/);
  await send(io, enter);
  await waitFor(io, /INSTALL OPTIONS/);
});

for (const [columns, rows] of [
  [140, 50],
  [180, 60],
]) {
  test(`Add at ${columns}x${rows} opens a facet menu under its control and applies the clicked option`, async (t) => {
    const io = await openAdd(t, columns, rows);
    const anchor = locate(io, 'License');

    await openFacet(io, 'License');
    assert.deepEqual(menu(io), [
      { label: 'All licenses', active: true, checked: true },
      { label: 'Apache-2.0', active: false, checked: false },
      { label: 'MIT', active: false, checked: false },
    ]);
    const first = locate(io, '› ✓ All licenses');
    assert.equal(screen(io)[first.y - 2][anchor.x - 1], '╭');
    assert.ok(first.y - 1 > anchor.y, 'the menu opens below its control');
    assert.ok(screen(io).every((line) => line.length <= columns));
    assert.equal(results(io), 52);

    await click(io, 'MIT');
    assert.deepEqual(menu(io), []);
    assert.equal(results(io), 26);
    assert.match(screen(io).join('\n'), /│ MIT▾ +│/);
  });
}

test('Add facet menus are operated from the keyboard', async (t) => {
  const io = await openAdd(t, 140, 50);
  await press(io, tab, 3);
  await openWith(io, enter);
  assert.deepEqual(labels(io), ['All kinds', 'agent', 'instruction', 'skill']);
  assert.equal(activeOption(io), 'All kinds');

  await press(io, down, 2);
  assert.equal(activeOption(io), 'instruction');
  await send(io, up);
  assert.equal(activeOption(io), 'agent');
  await press(io, down, 2);
  await send(io, enter);
  assert.deepEqual(menu(io), []);
  assert.equal(filters(io).kind, 'skill');
  assert.equal(results(io), 40);

  // Focus stays on the control; the menu reopens on the chosen value and wraps around.
  await openWith(io, enter);
  assert.equal(activeOption(io), 'skill');
  assert.equal(checkedOption(io), 'skill');
  await send(io, down);
  assert.equal(activeOption(io), 'All kinds');
  await send(io, escape);
  assert.deepEqual(menu(io), []);
  assert.equal(filters(io).kind, 'skill');
  assert.match(lastFrame(io), /ADD FROM CATALOG/);

  await openWith(io, ' ');
  await send(io, down);
  await send(io, ' ');
  assert.equal(filters(io).kind, 'All kinds');
  assert.equal(results(io), 52);

  // Tab leaves the menu for the next control.
  await openWith(io, enter);
  await send(io, tab);
  assert.deepEqual(menu(io), []);
  await openWith(io, enter);
  assert.deepEqual(labels(io), ['All catalogs', 'Fixture']);
});

test('Keys received together each act on the Add facet menu the previous one left', async (t) => {
  const io = await openAdd(t, 140, 50);
  await press(io, tab, 3);
  await openWith(io, enter);
  await send(io, down + down);
  assert.equal(activeOption(io), 'instruction');
  await send(io, down + enter);
  assert.deepEqual(menu(io), []);
  assert.equal(filters(io).kind, 'skill');
});

test('An Add facet menu stays on a click on nothing, and closes when another control takes one', async (t) => {
  const io = await openAdd(t, 140, 50);
  await openFacet(io, 'License');
  await click(io, 'ADD FROM CATALOG');
  assert.equal(menu(io).length, 3);

  await click(io, 'skill-05 ');
  assert.deepEqual(menu(io), []);
  assert.equal(listed(io).selected, 'skill-05');

  await openFacet(io, 'License');
  await openFacet(io, 'Kind');
  assert.deepEqual(labels(io), ['All kinds', 'agent', 'instruction', 'skill']);

  // The menu's own frame only dismisses it.
  await click(io, '╰');
  assert.deepEqual(menu(io), []);
  assert.equal(listed(io).selected, 'skill-05');
});

test('An open Add facet menu owns the keyboard', async (t) => {
  const io = await openAdd(t, 140, 50);
  await openFacet(io, 'License');
  await type(io, 'pvikqm?f');
  assert.deepEqual(labels(io), ['All licenses', 'Apache-2.0', 'MIT']);
  assertNothingOpened(io);
  await send(io, escape);
  assert.equal(filters(io).search, 'Search resources…');
  await send(io, 'k');
  assert.equal(filters(io).kind, 'agent');
});

test('Choosing a Catalog or Kind resets License, and facets offer only values that can match', async (t) => {
  const resources = catalog.map((resource) =>
    resource.kind === 'agent' ? { ...resource, license_status: 'GPL-3.0' } : resource,
  );
  const io = await openAdd(t, 140, 50, { resources });
  await send(io, 'l');
  assert.equal(filters(io).license, 'Apache-2.0');

  await openFacet(io, 'Kind');
  await choose(io, 'agent');
  assert.equal(filters(io).license, 'All licenses');
  assert.equal(results(io), 6);
  await openFacet(io, 'License');
  assert.deepEqual(labels(io), ['All licenses', 'GPL-3.0']);
  await choose(io, 'GPL-3.0');

  await send(io, 'k');
  assert.equal(filters(io).kind, 'instruction');
  assert.equal(filters(io).license, 'All licenses');
  await send(io, 'l');
  await send(io, 'c');
  assert.equal(filters(io).catalog, 'Fixture');
  assert.equal(filters(io).license, 'All licenses');
});

test('The License facet of Add matches one license of an expression, as the CLI does', async (t) => {
  const licenses = ['MIT', 'MIT  OR Apache-2.0', 'Acme commercial', 'not-declared'];
  const resources = licenses.map((license_status, index) => ({ ...catalog[index], license_status }));
  const io = await openAdd(t, 140, 50, { resources });
  await openFacet(io, 'License');
  // The expression is offered once, as it can be matched.
  assert.deepEqual(labels(io), ['All licenses', 'Acme commercial', 'MIT', 'MIT OR Apache-2.0', 'not-declared']);
  await choose(io, 'MIT');
  assert.equal(results(io), 2);
  for (const license of ['MIT OR Apache-2.0', 'not-declared']) {
    await send(io, 'l');
    assert.equal(filters(io).license, license);
    assert.equal(results(io), 1, license);
  }
});

test('A long Add facet menu stays on screen, follows its active option and survives a resize', async (t) => {
  const names = ids('license', 9);
  const resources = catalog.map((resource, index) => ({ ...resource, license_status: names[index % names.length] }));
  const io = await openAdd(t, 140, 50, { resources });
  await openFacet(io, 'License');
  assert.deepEqual(labels(io), ['All licenses', ...names.slice(0, 4)]);
  await press(io, down, 7);
  assert.deepEqual(labels(io), names.slice(2, 7));
  assert.equal(activeOption(io), 'license-07');
  assert.equal(screen(io).length, 50);

  await resize(io, 180, 60);
  assert.deepEqual(labels(io), names.slice(2, 7));
  // The focus marker comes before the label.
  const anchor = locate(io, '› License');
  const first = locate(io, 'license-03');
  assert.equal(screen(io)[first.y - 2][anchor.x - 1], '╭');
});

test('Add arrows wrap around the results, also while searching, and the wheel stops at their ends', async (t) => {
  const io = await openAdd(t, 140, 50);
  await press(io, up);
  assert.deepEqual([listed(io).selected, listed(io).last], ['instruction-06', 'instruction-06']);
  await press(io, down);
  assert.deepEqual([listed(io).first, listed(io).selected], ['skill-01', 'skill-01']);

  await wheel(io, 64, 'RESOURCE');
  assert.equal(listed(io).selected, 'skill-01');

  await send(io, 'f');
  await type(io, 'instruction-0');
  await press(io, up);
  assert.equal(listed(io).selected, 'instruction-06');
  await wheel(io, 65, 'RESOURCE');
  assert.equal(listed(io).selected, 'instruction-06');
  await press(io, down);
  assert.equal(listed(io).selected, 'instruction-01');
});
