import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import {
  catalog,
  down,
  enter,
  escape,
  ids,
  installOutdated,
  openDashboard,
  press,
  screen,
  send,
  tab,
  type,
  waitFor,
} from '../../__tests__/dashboard-harness.js';

const offered = { ...catalog[0], description: 'Offered by the catalog.', source_tree: 'c'.repeat(40) };
const shown = (io) => screen(io).join('\n');
const forwardDelete = '\x1b[3~';

async function open(t, options) {
  return openDashboard(t, 140, 55, { resources: [offered], ...options });
}

test('the tallies count both scopes, and unmanaged copies lead the default order', async (t) => {
  const io = await open(t, { userSkills: ['zz-local'] });
  await installOutdated(io, 'skill-01', 'project');
  await waitFor(io, /1 managed · 0 unmanaged/);
  await installOutdated(io, 'skill-01');
  await waitFor(io, /Update available/);

  // Two updates across the scopes, one of them in the listed scope.
  assert.match(shown(io), /0 current · 0 warning\(s\) +2 │/);
  assert.match(shown(io), /Update all \(1\)/);
  assert.match(shown(io), /1 managed · 1 unmanaged +2 │/);
  assert.match(shown(io), /›  zz-local +skill +Unmanaged[^\n]*\n[^\n]* skill-01 +skill +Update available/);
  assert.doesNotMatch(shown(io), /^ *Inventory *$|Clear filters/m);
  assert.match(shown(io), /› User │ +Project │ │ Hide unmanaged │/);
});

test('the details page through the recorded source, with the legacy actions below', async (t) => {
  const io = await open(t);
  await installOutdated(io, 'skill-01');
  await waitFor(io, /Offered by the catalog\./);
  assert.match(
    shown(io),
    /Update resource[\s\S]*Uninstall[\s\S]*Preview \/ audit[\s\S]*Propose local changes[\s\S]*Revisions/,
  );

  let pages = shown(io);
  for (let page = 0; page < 5; page += 1) {
    await send(io, '\x1b[6~');
    pages += shown(io);
  }
  const details = [
    'CATALOG',
    'LICENSE',
    'Apache-2.0',
    'INSTALLED REVISION',
    'bbbbbbb',
    'INSTALLED FOR',
    'Standard',
    'INSTALLED PATH',
    '.agents/skills/skill-01/',
    'ISSUES',
    'Update available:',
    'SOURCE',
    'https://github.com/fixture/',
    'SOURCE PATH',
    'skills/skill-01',
  ];
  for (const text of details) assert.ok(pages.includes(text), `"${text}" is not in the details:\n${pages}`);
  // The pane with a paged record leaves room for the whole shortcut panel.
  assert.match(shown(io), /SHORTCUTS[\s\S]*Navigation: I Catalog/);
});

test('an undescribed unmanaged copy shows its path and client without paging, beside its actions', async (t) => {
  const io = await open(t);
  await mkdir(join(io.root, 'user', '.claude', 'agents'), { recursive: true });
  await writeFile(join(io.root, 'user', '.claude', 'agents', 'user-review.md'), 'User review agent.\n');
  await send(io, 'r');
  await waitFor(io, /›  user-review/);
  assert.match(shown(io), /\.claude\/agents\/user-review\.md[\s\S]*INSTALLED FOR[\s\S]*Claude Code/);
  assert.match(shown(io), /│ Remove │ │ Preview \/ audit │/);
});

test('D hides the details, C K L cycle the filters and Delete starts the removal', async (t) => {
  const io = await open(t);
  await installOutdated(io, 'skill-01');
  await waitFor(io, /Offered by the catalog\./);
  await send(io, 'd');
  assert.doesNotMatch(shown(io), /DETAILS/);
  // The actions of the details move above the scope.
  assert.match(
    shown(io),
    /│ Manage Catalog │\n.*\n.*\n *│ Update resource │ {2}│ Uninstall │ {2}│ Preview \/ audit │ {2}│ Propose local changes │ {2}│ Revisions │\n.*\n.*\n *│› User │/,
  );
  await send(io, 'd');
  assert.match(shown(io), /DETAILS/);

  await send(io, 'c');
  assert.match(shown(io), /│ Fixture▾/);
  await send(io, 'k');
  assert.match(shown(io), /│ skill▾/);
  await send(io, 'l');
  assert.match(shown(io), /│ Apache-2\.0▾/);

  await send(io, forwardDelete);
  await waitFor(io, /CONFIRM UNINSTALL/);
});

test('each facet offers only what the other facets leave listed', async (t) => {
  const io = await open(t);
  await mkdir(join(io.root, 'user', '.claude', 'agents'), { recursive: true });
  await writeFile(join(io.root, 'user', '.claude', 'agents', 'user-review.md'), 'User review agent.\n');
  await installOutdated(io, 'skill-01');
  await waitFor(io, /›  user-review/);

  // The kind after agent is skill, whose only catalog is not the one of the unmanaged agent.
  await send(io, 'k');
  await send(io, 'k');
  await send(io, 'c');
  assert.match(shown(io), /│ Fixture▾/);
  // That catalog holds no agent.
  await send(io, 'k');
  await send(io, 'k');
  assert.match(shown(io), /│ skill▾/);
});

const hints = (io) =>
  screen(io)
    .slice(screen(io).findIndex((line) => line.includes('SHORTCUTS')) + 2)
    .map((line) => line.replaceAll('│', '').trim())
    .filter((line) => /^\w+: /.test(line));

test('the shortcuts name only what works for the selection, the scope and the search', async (t) => {
  const io = await open(t, { userSkills: ['zz-local'] });
  const display = 'Display: ? guide · D details';
  const navigation = 'Navigation: I Catalog · M Marketplace · 1 User / 2 Project · ←/→ scope · ↑↓ navigate · Q quit';
  await waitFor(io, /›  zz-local/);
  assert.deepEqual(hints(io), [
    'Actions: A Add · G Manage Catalog · R refresh inventory · H unmanaged · P preview · Delete remove',
    'Filters: F filter · C catalog · K kind · L license',
    display,
    navigation,
  ]);

  await send(io, 'f');
  assert.deepEqual(hints(io), [
    'Filters: TYPE to search · BACKSPACE edit · ENTER apply · ESC clear',
    'Navigation: ↑↓ navigate',
  ]);
  await send(io, escape);

  await send(io, '2');
  assert.deepEqual(hints(io), [
    'Actions: A Add · G Manage Catalog · R refresh inventory · H unmanaged',
    'Filters: F filter · K kind',
    display,
    navigation,
  ]);

  await send(io, '1');
  await installOutdated(io, 'skill-01');
  await waitFor(io, /Update available/);
  await press(io, down);
  assert.match(
    shown(io).replace(/[│\s]+/g, ' '),
    /Shift\+U update all · H unmanaged · P preview · V revisions · U update( ·)? Delete uninstall Filters/,
  );
});

test('the row after a removed one is selected', async (t) => {
  const io = await open(t, { userSkills: ids('local', 4) });
  await waitFor(io, /›  local-01/);
  await press(io, down);
  await send(io, forwardDelete);
  await waitFor(io, /CONFIRM REMOVE/);
  await send(io, 'y');
  await waitFor(io, /CONFIRM PERMANENT REMOVAL/);
  await send(io, 'y');
  await waitFor(io, /3 results[\s\S]*›  local-03/);
});

test('Tab goes through the tab bar, the scope and the controls in the legacy order', async (t) => {
  const io = await open(t, { userSkills: ids('local', 3) });
  await waitFor(io, /›  local-01/);
  // The tab bar comes first: its arrows change the section.
  await send(io, tab);
  await send(io, '\x1b[C');
  await waitFor(io, /Manage Marketplace/);
  await send(io, 'i');
  await waitFor(io, /›  local-01/);

  await press(io, tab, 3);
  await send(io, enter);
  assert.match(shown(io), /› Show unmanaged/);
  await send(io, enter);
  for (const control of ['› Search', '› Kind', '› Catalog', '› License', '› Sort by']) {
    await send(io, tab);
    assert.ok(shown(io).includes(control), `Tab did not reach "${control}":\n${shown(io)}`);
  }
  // The buttons and the actions of the selection are one stop, and the list is the last one.
  await press(io, tab, 2);
  await send(io, down);
  await waitFor(io, /›  local-02/);
  await send(io, tab);
  await send(io, '\x1b[C');
  await waitFor(io, /Manage Marketplace/);
});

test('switching scope starts from no filter or selection, as in legacy, and keeps unmanaged hidden', async (t) => {
  const io = await open(t, { userSkills: ids('local', 3) });
  await waitFor(io, /›  local-01/);
  await send(io, down);
  await send(io, 'k');
  await waitFor(io, /│ skill▾/);
  await send(io, '2');
  await send(io, '1');
  await waitFor(io, /›  local-01/);
  assert.match(shown(io), /│ All kinds▾/);

  await send(io, 'h');
  await send(io, '2');
  assert.match(shown(io), /Show unmanaged/);
});

test('Delete and Backspace never start a removal while the search is focused', async (t) => {
  const io = await open(t);
  await installOutdated(io, 'skill-01');
  await waitFor(io, /Offered by the catalog\./);
  await press(io, tab, 4);
  assert.match(shown(io), /› Search/);
  await send(io, '\x7f');
  await send(io, forwardDelete);
  assert.doesNotMatch(shown(io), /CONFIRM (?:UNINSTALL|REMOVE)|LOADING/);
});

test('the selection and Hide unmanaged survive a visit to Manage Catalog', async (t) => {
  const io = await open(t, { userSkills: ids('local', 3) });
  await installOutdated(io, 'skill-01');
  await waitFor(io, /›  local-01/);
  await send(io, down);
  await send(io, 'g');
  await waitFor(io, /CONNECTED CATALOGS/);
  await send(io, escape);
  await waitFor(io, /›  local-02/);

  await send(io, 'h');
  await send(io, 'g');
  await waitFor(io, /CONNECTED CATALOGS/);
  await send(io, escape);
  await waitFor(io, /Show unmanaged/);
  assert.doesNotMatch(shown(io), /local-0\d +skill/);
});

test('a resource of a custom catalog is labelled and filtered by the folder it came from', async (t) => {
  const io = await open(t);
  const mappings = { mode: 'custom', entries: [{ kind: 'skill', path: 'skills' }] };
  const source = { name: 'Fixture', repository: 'https://github.com/fixture/team-tools', ...mappings };
  await writeFile(
    join(io.root, 'config', 'catalogSources.json'),
    JSON.stringify({ catalog_version: 1, sources: [source] }),
  );
  await installOutdated(io, 'skill-01');
  await waitFor(io, /CATALOG[\s\S]*Fixture\[skills\]/);
  await send(io, 'c');
  assert.match(shown(io), /Fixture\[skills\]▾/);
});

test('an unreadable installation record is reported once above an empty table', async (t) => {
  const io = await open(t, { userSkills: ['local-01'] });
  await waitFor(io, /›  local-01/);
  await send(io, 'f');
  await type(io, 'zz');
  assert.match(shown(io), /No matching resources\./);
  assert.match(shown(io), /No matching resource/);
  await send(io, escape);

  await mkdir(join(io.root, 'user', '.agents'), { recursive: true });
  await writeFile(join(io.root, 'user', '.agents', 'kitia-lock.json'), '{');
  await send(io, 'r');
  await waitFor(io, /USER · /);
  assert.equal(shown(io).match(/USER · /g).length, 1);
  assert.ok(shown(io).indexOf('USER · ') > shown(io).indexOf('Hide unmanaged'), shown(io));
  assert.match(shown(io), /No matching resources\./);
  assert.match(shown(io), /No resource selected; see scan/);
});

test('the License filter matches one license of an expression, as in Add', async (t) => {
  const files = {};
  const skills = {};
  for (const [id, license_status] of [
    ['one-license', 'MIT'],
    ['two-licenses', 'MIT  OR Apache-2.0'],
    ['other-license', 'Acme commercial'],
  ]) {
    const path = `.agents/skills/${id}/SKILL.md`;
    files[`user/${path}`] = '';
    skills[id] = {
      source_repository: 'fixture/team-tools',
      source_path: `skills/${id}`,
      source_ref: 'b'.repeat(40),
      license_status,
      files: { [path]: { sha256: createHash('sha256').update('').digest('hex'), executable: false } },
    };
  }
  files['user/.agents/kitia-lock.json'] = JSON.stringify({
    lock_version: 1,
    catalog: 'grasdouble/Kitia',
    sources: { Fixture: { skills } },
  });
  const io = await open(t, { files });
  await waitFor(io, /3 results/);
  // Acme commercial, then MIT.
  await press(io, 'l', 2);
  await waitFor(io, /│ MIT▾/);
  assert.match(shown(io), /2 results/);
  assert.match(shown(io), /one-license[\s\S]*two-licenses/);
  assert.doesNotMatch(shown(io), /other-license/);
  await send(io, 'l');
  await waitFor(io, /1 results/);
  await send(io, 'l');
  await waitFor(io, /│ All licenses▾/);
});
