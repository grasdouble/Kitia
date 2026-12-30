import assert from 'node:assert/strict';
import test from 'node:test';

import {
  catalog,
  click,
  down,
  enter,
  escape,
  ids,
  installOutdated,
  lastFrame,
  openAdd,
  openDashboard,
  press,
  screen,
  send,
  tab,
  up,
  waitFor,
  wheel,
} from '../../__tests__/dashboard-harness.js';
import { fakeClients } from '../../__tests__/fake-clients.js';
import { setVariables, unreachableRepositories } from '../../__tests__/remote-repositories.js';

// The whole frame is what the terminal shows: nothing has scrolled away, and every expected line is in it.
function assertFits(io, ...expected) {
  const frame = lastFrame(io).replace(/\n$/, '');
  assert.ok(frame.split('\n').length <= io.stdout.rows, `the screen is taller than the terminal:\n${frame}`);
  const shown = screen(io).join('\n');
  for (const text of expected) assert.ok(shown.includes(text), `"${text}" is not on screen:\n${shown}`);
}

// Every case runs at the minimum size, with lists longer than the terminal.
const open = (t, options) => openDashboard(t, 140, 50, options);

test('Installed inventory fits 140 × 50 with its filters, actions, selection and details', async (t) => {
  const io = await open(t, { userSkills: ids('local', 40) });
  // The description appears once the pane is measured and leaves it room.
  await waitFor(io, /Local local-01\./);
  const controls = [
    'Search resources…',
    'All licenses▾',
    'Refresh inventory',
    'Manage Catalog',
    '› User',
    'Project',
    'Preview / audit',
    'Remove',
    'Contribute',
    'Q quit',
  ];
  assertFits(io, ...controls, '›  local-01', 'Local local-01.');
  await press(io, down, 39);
  await waitFor(io, /Local local-40\./);
  assertFits(io, ...controls, '›  local-40', 'Local local-40.');
});

test('the details of an installed resource stay readable above all its actions at 140 × 50', async (t) => {
  const resource = { ...catalog[0], description: 'Offered by the catalog.', source_tree: 'c'.repeat(40) };
  const io = await open(t, { resources: [resource] });
  await installOutdated(io, 'skill-01');
  await waitFor(io, /Update resource/);
  // The actions leave the framed buttons for one line each, so that the kind, the name and the description show.
  assertFits(
    io,
    'Offered by the catalog.',
    'Preview / audit',
    'Revisions',
    'Update resource',
    'Uninstall',
    'Propose local changes',
    'Q quit',
  );
});

const shiftTab = '\x1b[Z';
const pageUp = '\x1b[5~';
const pageDown = '\x1b[6~';
const listed = (io, name) =>
  screen(io)
    .join('\n')
    .match(new RegExp(`${name}-\\d\\d(?= +Claude)`, 'g'));

// The page keys move the selection by the rows listed, stopping at both ends of the named rows.
async function assertPagesSelection(io, name, names) {
  const size = listed(io, name).length;
  await press(io, pageUp, 3);
  assertFits(io, `› ${names[0]}`);
  await send(io, pageDown);
  assertFits(io, `› ${names[size]}`);
  await press(io, pageDown, 3);
  assertFits(io, `› ${names.at(-1)}`);
  await send(io, pageUp);
  assertFits(io, `› ${names.at(-1 - size)}`);
}

test('installed plugins fit 140 × 50 and arrows keep the selection in view', async (t) => {
  const plugins = ids('plugin', 40).map((id) => `${id}@acme`);
  const env = await fakeClients(t, { claude: { markets: ['acme'], plugins } });
  const io = await open(t, { env });
  await send(io, 'm');
  // The first frame with the rows is drawn before Ink has measured the panes: it shows one row and no details.
  await waitFor(io, /CLIENT/);
  const toolbar = ['Search resources…', 'Refresh inventory', 'Add', 'Manage Marketplace'];
  assertFits(io, ...toolbar, '›  plugin-01@acme', 'CLIENT', 'Claude Code', 'Manage plugin', 'Q quit');
  await press(io, down, 39);
  assertFits(io, ...toolbar, '›  plugin-40@acme', 'Manage plugin', 'Q quit');
  await press(io, up, 39);
  assertFits(io, '›  plugin-01@acme');
});

test('overflowing installed plugins follow the legacy arrows and wheel with the selected row in view', async (t) => {
  const plugins = ids('plugin', 40).map((id) => `${id}@acme`);
  const env = await fakeClients(t, { claude: { markets: ['acme'], plugins }, copilot: {} });
  const io = await open(t, { env });
  await send(io, 'm');
  await waitFor(io, /CLIENT/);
  const shown = () =>
    screen(io)
      .join('\n')
      .match(/plugin-\d\d@acme \[claude\]/g);
  // As in legacy, the page keys do not move this selection.
  await send(io, pageDown);
  assertFits(io, '›  plugin-01@acme');

  // Arrows wrap; the window stays where it is while the selection is inside it.
  await send(io, up);
  assertFits(io, '›  plugin-40@acme');
  const bottom = shown();
  assert.ok(bottom.length < plugins.length);
  await send(io, up);
  assertFits(io, '›  plugin-39@acme');
  assert.deepEqual(shown(), bottom);
  await press(io, down, 2);
  assertFits(io, '›  plugin-01@acme');

  // The wheel over the rows moves the selection and stops at both ends.
  await wheel(io, 64, '›  plugin');
  assertFits(io, '›  plugin-01@acme');
  await wheel(io, 65, '›  plugin', 40);
  assertFits(io, '›  plugin-40@acme');
});

test('Manage Catalog fits 140 × 50 with unreachable catalogs and keeps the selection in view', async (t) => {
  unreachableRepositories(t);
  const io = await open(t, { otherCatalogs: ids('team', 40) });
  await send(io, 'g');
  await waitFor(io, /UNKNOWN/);
  // The details appear once the pane is measured.
  await waitFor(io, /REPOSITORY/);
  const controls = [
    'Search resources…',
    'Sort by',
    'Back to Catalog',
    'Add catalog',
    'Presets',
    'Refresh all',
    'Import',
    'Export',
    'CONNECTED CATALOGS 41',
    'Edit',
    'Refresh',
    'Remove',
    'Q quit',
  ];
  assertFits(io, ...controls, '›  Fixture', 'REPOSITORY', 'https://github.com/fixture/');
  await press(io, up);
  await waitFor(io, /›  team-40/);
  assertFits(io, ...controls, '›  team-40', 'https://github.com/fixture/');
  await press(io, down);
  assertFits(io, '›  Fixture');
});

test('Manage Catalog dialogs with long content fit 140 × 50 and keep their actions and selection in view', async (t) => {
  unreachableRepositories(t);
  const io = await open(t, { otherCatalogs: ids('team', 40) });
  await send(io, 'g');
  await waitFor(io, /UNKNOWN/);

  await send(io, '\x1b[3~');
  // Forty rows take longer than one render to appear.
  await waitFor(io, /Choose a user catalog to remove/);
  assertFits(io, 'REMOVE CATALOG', '› Fixture (', 'Shift+↑/↓ scroll');
  // As in the legacy TUI the dialog scrolls as a whole, with the selected row in view.
  await press(io, up);
  await waitFor(io, /› team-40 \(/);
  assertFits(io, '› team-40 (');
  await press(io, '\x1b[1;2B', 20);
  assertFits(io, 'CONTINUE', 'CANCEL', 'ENTER CONTINUE');
  await send(io, escape);

  // No clipboard command is on the PATH: the dialog shows the reason.
  setVariables(t, { PATH: io.root });
  await send(io, 'x');
  await send(io, enter);
  await waitFor(io, /spawn (?:pbcopy|clip) |wl-copy/);
  assertFits(io, 'EXPORT CATALOGS', 'CLOSE');
  await send(io, enter);

  const sources = ids('other', 40).map((name) => ({ name, repository: `https://github.com/other/${name}` }));
  await send(io, 'I');
  await send(io, JSON.stringify({ catalog_version: 1, sources }, null, 2));
  // A long paste can take longer to draw than the input takes to settle.
  await waitFor(io, /other-40/);
  assertFits(io, 'other-40', 'REVIEW', 'CANCEL');
  await send(io, '\x13');
  await waitFor(io, /› \[x\] other-01/);
  assertFits(io, '› [x] other-01', '[x] other-08', 'IMPORT', 'BACK');
  await press(io, up);
  await waitFor(io, /› \[x\] other-40/);
  assertFits(io, '› [x] other-40');
});

test('Add shows every filter value in full at 140 × 50', async (t) => {
  const io = await openAdd(t, 140, 50);
  assertFits(
    io,
    'Search resources…',
    'All kinds▾',
    'All catalogs▾',
    'All licenses▾',
    'All tags▾',
    'All statuses▾',
    'Default',
    '›  skill-01',
    'Install resource',
    'Preview / audit',
    'Revisions',
  );
});

test('the contribution form fits 140 × 50 with every field and its actions', async (t) => {
  // Without the GitHub CLI, the form says so.
  const io = await open(t, { userSkills: ids('local', 2), env: await fakeClients(t, {}) });
  await waitFor(io, /›  local-01/);
  await click(io, 'Contribute');
  await waitFor(io, /Choose what to publish/);
  assertFits(
    io,
    'CONTRIBUTE TO A CATALOG',
    'USER · skill · local-01',
    'Catalog',
    'Local copy',
    'Repository directory',
    'CANCEL',
    'Tab: field · Enter: open or activate · R: reload · Esc: close',
  );
});

test('marketplace management fits 140 × 50, with its actions and the selected row in view', async (t) => {
  const markets = ids('market', 40);
  const env = await fakeClients(t, { claude: { markets }, copilot: { markets: ['market-40'] } });
  const io = await open(t, { env });
  await send(io, 'm');
  await waitFor(io, /Refresh inventory/);
  await send(io, 'g');
  await waitFor(io, /› market-01/);
  const toolbar = ['Back to Marketplace', 'Register marketplace', 'Reload list'];
  const actions = ['Add to clients…', 'Refresh registration', 'Remove registration', 'Contribute plugin'];
  assertFits(io, ...toolbar, ...actions, '› market-01', 'acme/market-01');
  await press(io, down, 39);
  assertFits(io, ...toolbar, '› market-40', 'acme/market-40', 'Q quit');
  // Over the overflowing rows, the wheel moves the selection rather than the view.
  await wheel(io, 64, '› market');
  assertFits(io, '› market-39', 'acme/market-39');
  // Claude and Copilot share the row of market-40.
  await assertPagesSelection(io, 'market', markets);
});

test('marketplace offers fit 140 × 50 and keep the selected offer in view', async (t) => {
  const offers = ids('offer', 40).map((id) => `${id}@acme`);
  const env = await fakeClients(t, { claude: { markets: ['acme'], offers } });
  const io = await open(t, { env });
  await send(io, 'm');
  await waitFor(io, /Refresh inventory/);
  await send(io, 'a');
  await waitFor(io, /Offer offer-01@acme/);
  const toolbar = ['Back to Marketplace', 'Reload list'];
  const actions = ['Install plugin', 'Preview / audit'];
  assertFits(io, ...toolbar, '› offer-01', ...actions);
  await press(io, down, 39);
  assertFits(io, ...toolbar, '› offer-40', 'Offer offer-40@acme.', ...actions, 'Q quit');
  await wheel(io, 64, '› offer');
  assertFits(io, '› offer-39', 'Offer offer-39@acme.');
  await press(io, up, 38);
  // The list is one Tab stop: the arrows still move it from the actions before it.
  await send(io, shiftTab);
  await send(io, down);
  assertFits(io, '› offer-02', 'Offer offer-02@acme.');
  await send(io, tab);
  await assertPagesSelection(io, 'offer', ids('offer', 40));
  // A search field being edited keeps the page keys from the list.
  const selection = screen(io)
    .join('\n')
    .match(/› offer-\d\d/)[0];
  await send(io, 'f');
  await send(io, pageUp);
  assertFits(io, selection);
});

test('the page keys page overflowing marketplace details and leave the selection', async (t) => {
  const offers = ids('offer', 40).map((id) => `${id}@acme`);
  const summary = 'A long description of the offer. '.repeat(120);
  const env = await fakeClients(t, { claude: { markets: ['acme'], offers, summary } });
  const io = await open(t, { env });
  await send(io, 'm');
  await waitFor(io, /Refresh inventory/);
  await send(io, 'a');
  await waitFor(io, /DETAILS +PgUp\/PgDn/);
  const top = /│ plugin +│/;
  assert.match(screen(io).join('\n'), top);
  await send(io, pageDown);
  assertFits(io, '› offer-01');
  assert.doesNotMatch(screen(io).join('\n'), top);
  await send(io, pageUp);
  assertFits(io, '› offer-01');
  assert.match(screen(io).join('\n'), top);
});
