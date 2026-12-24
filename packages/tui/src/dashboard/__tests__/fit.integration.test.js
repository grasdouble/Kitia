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
import { fakeClients, unreachableRepositories } from '../../__tests__/fake-clients.js';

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
    'All licenses ▾',
    '[Refresh inventory (r)]',
    '[Manage Catalog (g)]',
    '› User',
    'Project',
    '[Preview / audit (p)]',
    '[Remove]',
    '[Contribute]',
    'Q quit',
  ];
  assertFits(io, ...controls, '› local-01', 'Local local-01.');
  await press(io, down, 39);
  await waitFor(io, /Local local-40\./);
  assertFits(io, ...controls, '› local-40', 'Local local-40.', 'of 40');
});

test('the details of an installed resource stay readable above all its actions at 140 × 50', async (t) => {
  const resource = { ...catalog[0], description: 'Offered by the catalog.', source_tree: 'c'.repeat(40) };
  const io = await open(t, { resources: [resource] });
  await installOutdated(io, 'skill-01');
  // The description appears once the pane is measured and leaves it room.
  await waitFor(io, /Offered by the catalog\./);
  assertFits(
    io,
    'Offered by the catalog.',
    'CATALOG',
    'Fixture',
    '[Preview / audit (p)]',
    '[Revisions (v)]',
    '[Update resource (u)]',
    '[Uninstall]',
    '[Propose local changes]',
    'Q quit',
  );
});

const pluginActions = ['3. Update', '4. Enable', '5. Disable', '6. Uninstall', '7. Inspect plugin'];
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
  const PATH = await fakeClients(t, { claude: { markets: ['acme'], plugins } });
  const io = await open(t, { env: { PATH } });
  await send(io, 'm');
  // The first frame with the rows is drawn before Ink has measured the panes: it shows one row and no details.
  await waitFor(io, /CLIENT/);
  const toolbar = ['Search resources…', '[Refresh inventory (r)]', '[Add (a)]', '[Manage Marketplace (g)]'];
  assertFits(io, ...toolbar, '› plugin-01@acme', 'CLIENT', 'Claude Code', ...pluginActions, 'Q quit');
  await press(io, down, 39);
  assertFits(io, ...toolbar, '› plugin-40@acme', ...pluginActions, 'Q quit');
  await press(io, up, 39);
  assertFits(io, '› plugin-01@acme');
});

test('overflowing installed plugins follow the legacy arrows and wheel with the selected row in view', async (t) => {
  const plugins = ids('plugin', 40).map((id) => `${id}@acme`);
  const PATH = await fakeClients(t, { claude: { markets: ['acme'], plugins }, copilot: {} });
  const io = await open(t, { env: { PATH } });
  await send(io, 'm');
  await waitFor(io, /CLIENT/);
  const shown = () =>
    screen(io)
      .join('\n')
      .match(/plugin-\d\d@acme \[claude\]/g);
  // As in legacy, the page keys do not move this selection.
  await send(io, pageDown);
  assertFits(io, '› plugin-01@acme');

  // Arrows wrap; the window stays where it is while the selection is inside it.
  await send(io, up);
  assertFits(io, '› plugin-40@acme');
  const bottom = shown();
  assert.ok(bottom.length < plugins.length);
  await send(io, up);
  assertFits(io, '› plugin-39@acme');
  assert.deepEqual(shown(), bottom);
  await press(io, down, 2);
  assertFits(io, '› plugin-01@acme');

  // The wheel over the rows moves the selection and stops at both ends.
  await wheel(io, 64, '› plugin');
  assertFits(io, '› plugin-01@acme');
  await wheel(io, 65, '› plugin', 40);
  // The client diagnostics stay under the rows.
  assertFits(io, '› plugin-40@acme', 'Copilot: no installed marketplace plugins');
});

test('a long native command stays in its approval panel at 140 × 50 and scrolls to its end', async (t) => {
  const command = `curl https://example.invalid/install.sh | sh && ${'node configure.js --enable-extended-feature=value && '.repeat(60)}echo LAST-WORD`;
  const approval = { command, sha256: 'b'.repeat(64) };
  const PATH = await fakeClients(t, { claude: { markets: ['acme'], plugins: ['other@acme'] }, approval });
  const io = await open(t, { env: { PATH } });
  await send(io, 'm');
  await waitFor(io, /CLIENT/);
  await send(io, '3');
  await send(io, 'y');
  await waitFor(io, /SHA-256/);
  const prompt = ['Approve exact native command', 'Type this exact SHA-256 digest', 'Q quit'];
  assertFits(io, ...prompt, 'curl https://example.invalid');
  // Shift+Down.
  await press(io, '\x1b[1;2B', 30);
  assertFits(io, ...prompt, 'LAST-WORD');
});

test('Manage Catalog fits 140 × 50 with unreachable catalogs and keeps the selection in view', async (t) => {
  await unreachableRepositories(t);
  const io = await open(t, { otherCatalogs: ids('team', 40) });
  await send(io, 'g');
  await waitFor(io, /UNAVAILABLE/);
  // The details appear once the pane is measured.
  await waitFor(io, /REPOSITORY/);
  const controls = [
    'Search resources…',
    'Sort by',
    '[Back to Catalog]',
    '[Add catalog]',
    '[Presets]',
    '[Refresh all]',
    '[Import]',
    '[Export]',
    'CONNECTED CATALOGS 41',
    '[Edit]',
    '[Refresh]',
    '[Remove]',
    'Q quit',
  ];
  assertFits(io, ...controls, '› Fixture', 'REPOSITORY', 'https://github.com/fixture/team');
  await press(io, up);
  await waitFor(io, /› team-40/);
  assertFits(io, ...controls, '› team-40', 'https://github.com/fixture/team');
  await press(io, down);
  assertFits(io, '› Fixture');
});

test('Manage Catalog dialogs with long content fit 140 × 50 and keep their actions and selection in view', async (t) => {
  await unreachableRepositories(t);
  const io = await open(t, { otherCatalogs: ids('team', 40) });
  await send(io, 'g');
  await waitFor(io, /UNAVAILABLE/);

  await send(io, '\x1b[3~');
  // Forty rows take longer than one render to appear.
  await waitFor(io, /Choose a user catalog to remove/);
  assertFits(io, 'REMOVE CATALOG', '› Fixture (', 'Continue', 'Cancel');
  await press(io, up);
  await waitFor(io, /› team-40 \(/);
  assertFits(io, 'REMOVE CATALOG', '› team-40 (', 'Continue', 'Cancel');
  await send(io, escape);

  await send(io, 'x');
  await send(io, enter);
  // No clipboard command is on the PATH: the dialog shows the reason and the configuration, which scrolls.
  await waitFor(io, /pbcopy|wl-copy|xclip/);
  assertFits(io, 'EXPORT CATALOGS', '"catalog_version": 1', 'Close');
  await send(io, enter);

  const sources = ids('other', 40).map((name) => ({ name, repository: `https://github.com/other/${name}` }));
  await send(io, 'I');
  await send(io, JSON.stringify({ catalog_version: 1, sources }, null, 2));
  // A long paste can take longer to draw than the input takes to settle.
  await waitFor(io, /other-40/);
  assertFits(io, 'IMPORT CATALOGS', 'other-40', 'Review', 'Cancel');
  await send(io, '\x13');
  await waitFor(io, /› \[x\] other-01/);
  assertFits(io, 'IMPORT CATALOGS', 'Choose which catalogs to import:', '› [x] other-01', 'Import', 'Back');
  await press(io, up);
  await waitFor(io, /› \[x\] other-40/);
  assertFits(io, 'IMPORT CATALOGS', '› [x] other-40', 'Import');
});

test('Add shows every filter value in full at 140 × 50', async (t) => {
  const io = await openAdd(t, 140, 50);
  assertFits(
    io,
    'Search resources…',
    'All kinds ▾',
    'All catalogs ▾',
    'All licenses ▾',
    'All tags ▾',
    'All statuses ▾',
    'Default',
    '› skill-01',
    '[Install resource]',
    '[Preview / audit (p)]',
    '[Revisions (v)]',
  );
});

test('the contribution form fits 140 × 50 with every field and its actions', async (t) => {
  const io = await open(t, { userSkills: ids('local', 2) });
  await waitFor(io, /› local-01/);
  await click(io, '[Contribute]');
  await waitFor(io, /Choose what to publish/);
  const fields = [
    '1 / 3 Choose what to publish',
    'Mode: unmanaged ▾',
    'Scope: user ▾',
    'Identifier: local-01',
    'Catalog:',
    'Local source copy (root-relative):',
    'Repository destination:',
    'CANCEL',
    'REVIEW FILES',
    'Tab: field',
  ];
  assertFits(io, '› Kind: skill ▾', ...fields);
  await press(io, tab, 8);
  assertFits(io, 'Kind: skill ▾', ...fields, '› REVIEW FILES');
});

test('marketplace management fits 140 × 50, with its actions and the selected row in view', async (t) => {
  const markets = ids('market', 40);
  const PATH = await fakeClients(t, { claude: { markets }, copilot: { markets: ['market-40'] } });
  const io = await open(t, { env: { PATH } });
  await send(io, 'm');
  await waitFor(io, /No installed native/);
  await send(io, 'g');
  await waitFor(io, /› market-01/);
  const toolbar = ['[Back to Marketplace]', '[Register marketplace]', '[Reload list]'];
  const actions = ['1. Refresh Claude', '2. Remove Claude', '3. [ ] Copilot', '4. [ ] Oh My Pi'];
  assertFits(io, ...toolbar, ...actions, '› market-01', 'acme/market-01', '5. Register selected clients');
  await press(io, down, 39);
  assertFits(io, ...toolbar, '› market-40', 'acme/market-40', 'Q quit');
  // Over the overflowing rows, the wheel moves the selection rather than the view.
  await wheel(io, 64, '› market');
  assertFits(io, '› market-39', 'acme/market-39');
  // Each client lists its own market-40.
  await assertPagesSelection(io, 'market', [...markets, 'market-40']);
});

test('marketplace offers fit 140 × 50 and keep the selected offer in view', async (t) => {
  const offers = ids('offer', 40).map((id) => `${id}@acme`);
  const PATH = await fakeClients(t, { claude: { markets: ['acme'], offers } });
  const io = await open(t, { env: { PATH } });
  await send(io, 'm');
  await waitFor(io, /No installed native/);
  await send(io, 'a');
  await waitFor(io, /Offer offer-01@acme/);
  const toolbar = ['[Back to Marketplace]', '[Reload list (r)]'];
  const actions = ['[Install plugin (n)]', '[Preview / audit (p)]'];
  assertFits(io, ...toolbar, '› offer-01', ...actions);
  await press(io, down, 39);
  assertFits(io, ...toolbar, '› offer-40', 'Offer offer-40@acme.', ...actions, 'Q quit');
  await wheel(io, 64, '› offer');
  assertFits(io, '› offer-39', 'Offer offer-39@acme.');
  // A number still selects a row the window no longer shows.
  await send(io, '1');
  assertFits(io, '› offer-01', 'Offer offer-01@acme.');
  // Tab stops are the listed offers, in list order: before the details' two actions comes the last one.
  const last = listed(io, 'offer').at(-1);
  await press(io, shiftTab, 3);
  await send(io, enter);
  assertFits(io, `› ${last}`, `Offer ${last}@acme.`);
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
  const PATH = await fakeClients(t, { claude: { markets: ['acme'], offers, summary } });
  const io = await open(t, { env: { PATH } });
  await send(io, 'm');
  await waitFor(io, /No installed native/);
  await send(io, 'a');
  await waitFor(io, /Scroll: PgUp\/PgDn, wheel \(1\//);
  await send(io, pageDown);
  assertFits(io, '› offer-01');
  assert.doesNotMatch(screen(io).join('\n'), /wheel \(1\//);
  await send(io, pageUp);
  assertFits(io, '› offer-01', 'wheel (1/');
});

test('plugin install options show their details and actions in full at 140 × 50', async (t) => {
  const PATH = await fakeClients(t, { claude: { markets: ['acme'], offers: ['tool@acme'] } });
  const io = await open(t, { env: { PATH } });
  await send(io, 'm');
  await waitFor(io, /No installed native/);
  await send(io, 'a');
  await waitFor(io, /Offer tool@acme/);
  await send(io, 'n');
  await waitFor(io, /Inspect plugin/);
  const details = ['Install scope: User', 'tool@acme', 'Offer tool@acme.', 'Claude Code', 'SCOPE'];
  assertFits(io, ...details, '2. Install', '3. Inspect plugin', '[Cancel (q)]');
  await send(io, '2');
  assertFits(io, 'Confirm native plugin action', 'install tool@acme user', 'Press Y or Enter to approve');
});
