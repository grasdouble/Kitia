import assert from 'node:assert/strict';
import test from 'node:test';

// Ink chooses its color level when it loads, so the level is forced before it is imported.
process.env.FORCE_COLOR = '1';
const {
  catalog,
  click,
  enter,
  installOutdated,
  lastFrame,
  openAdd,
  openDashboard,
  press,
  right,
  screen,
  send,
  tab,
  waitFor,
} = await import('../../__tests__/dashboard-harness.js');
const { fakeClients } = await import('../../__tests__/fake-clients.js');

const left = '\x1b[D';
const ctrlC = '\x03';
const remove = '\x1b[3~';

// Basic SGR codes of the last frame, for the assertions on color.
const code = { gray: 90, white: 37, cyan: 36, danger: 91 };
const styled = ({ chunks }) => chunks.findLast((chunk) => chunk.includes('\n'));
const colored = (color, text) => `\x1b[${code[color]}m${text}`;

async function focusActions(io) {
  // The section tabs, the scope, Hide unmanaged, the search, three filters and the sort come first.
  await press(io, tab, 9);
}

test('every page keeps one empty column on each side', async (t) => {
  const io = await openDashboard(t, 160, 50, { userSkills: ['local-01'] });
  await waitFor(io, /› {2}local-01/);
  for (const open of ['', 'a', 'g', 'm']) {
    if (open) await send(io, open === 'g' ? 'ig' : open);
    for (const line of screen(io)) assert.match(line.padEnd(160), /^ .* $/, `${open}: "${line}"`);
    assert.ok(screen(io).some((line) => line.length === 159 && line.endsWith('┐')));
  }
});

test('buttons name the action only, in white, and primary and destructive actions have a color', async (t) => {
  const io = await openDashboard(t, 160, 50, {
    resources: [{ ...catalog[0], source_tree: 'c'.repeat(40) }],
  });
  await installOutdated(io, 'skill-01');
  await waitFor(io, /Update resource/);
  const text = screen(io).join('\n');
  for (const label of ['Refresh inventory', 'Update all (1)', 'Add', 'Manage Catalog', 'Hide unmanaged'])
    assert.ok(text.includes(`│ ${label} │`), label);
  assert.ok(styled(io).includes(colored('white', '│ Refresh inventory │')));
  // Four actions leave the details too little room for frames.
  assert.ok(styled(io).includes(colored('cyan', '  Update resource')));
  assert.ok(styled(io).includes(colored('danger', '  Uninstall')));
});

test('the actions of a page are one Tab stop, where the arrows move and skip what is disabled', async (t) => {
  const io = await openDashboard(t, 160, 50, { userSkills: ['local-01'] });
  await waitFor(io, /› {2}local-01/);
  await press(io, tab);
  assert.match(lastFrame(io), /│ {2}› Catalog 1 {4}Marketplace/);
  assert.doesNotMatch(styled(io), /\x1b\[7m/, 'nothing is shown in inverse video');
  await press(io, tab, 2);
  assert.match(lastFrame(io), /│ › Hide unmanaged │/);
  await press(io, tab, 6);
  assert.match(lastFrame(io), /│› Refresh inventory│/);
  await press(io, right);
  // Nothing can be updated.
  assert.match(lastFrame(io), /│ Update all \(0\) │ {2}│› Add│/);
  // The actions of the details follow those of the toolbar.
  await press(io, left, 2);
  assert.match(lastFrame(io), /› Contribute/);
  await press(io, right, 2);
  await send(io, ' ');
  await waitFor(io, /ADD FROM CATALOG/);
});

test('Tab reaches the section tabs from Add, and Space activates a control', async (t) => {
  const io = await openAdd(t, 160, 50);
  await press(io, tab);
  assert.match(lastFrame(io), /│ {2}› Catalog 0 {4}Marketplace/);
  await send(io, right);
  await waitFor(io, /PLUGINS/);
});

test('the last border of the scope belongs to its last choice', async (t) => {
  const io = await openDashboard(t, 160, 50, { userSkills: ['local-01'] });
  await waitFor(io, /› User │ {2}Project │/);
  const row = screen(io).findIndex((line) => line.includes('Project │'));
  const place = `${screen(io)[row].indexOf('Project │') + 9};${row + 1}`;
  await send(io, `\x1b[<0;${place}M\x1b[<0;${place}m`);
  await waitFor(io, / {2}User │› Project │/);
});

test('a click on a control gives it the focus', async (t) => {
  const io = await openDashboard(t, 160, 50, { userSkills: ['local-01'] });
  await waitFor(io, /› {2}local-01/);
  await click(io, 'Default');
  assert.match(lastFrame(io), /› Sort by/);
});

test('N and Ctrl+C cancel a confirmation, Q does nothing there, and Ctrl+C then quits', async (t) => {
  const io = await openDashboard(t, 160, 50, { userSkills: ['local-01'] });
  await waitFor(io, /› {2}local-01/);
  const confirming = /CONFIRM REMOVE/;
  for (const cancel of ['n', ctrlC]) {
    await send(io, remove);
    await waitFor(io, confirming);
    await send(io, 'q');
    assert.match(lastFrame(io), confirming);
    await send(io, cancel);
    assert.doesNotMatch(lastFrame(io), confirming);
    assert.match(lastFrame(io), /INSTALLED RESOURCES/);
  }
  await send(io, ctrlC);
  assert.equal(await io.completion, 0);
});

test('Q quits from the install options', async (t) => {
  const io = await openAdd(t, 160, 50);
  await send(io, enter);
  await waitFor(io, /INSTALL OPTIONS/);
  await send(io, 'q');
  assert.equal(await io.completion, 0);
});

test('Tab goes back to the actions after the last one was used', async (t) => {
  const io = await openDashboard(t, 160, 50, { userSkills: ['local-01'] });
  await waitFor(io, /› {2}local-01/);
  await focusActions(io);
  await press(io, right);
  await press(io, tab);
  assert.doesNotMatch(lastFrame(io), /│› Add│/);
  await send(io, '\x1b[Z');
  assert.match(lastFrame(io), /│› Add│/);
});

test('the marketplace pages share the grouped actions, the scope order and the slash key', async (t) => {
  const PATH = await fakeClients(t, { claude: { markets: ['acme'], offers: ['tool@acme'], plugins: ['own@acme'] } });
  const io = await openDashboard(t, 160, 50, { env: { PATH } });
  await send(io, 'm');
  await waitFor(io, /own@acme/);
  // The section tabs, the scope, the search, the sort, then the buttons.
  await press(io, tab, 3);
  assert.match(lastFrame(io), /› Search/);
  await press(io, tab, 2);
  assert.match(lastFrame(io), /│› Refresh inventory│/);
  await press(io, right, 2);
  await send(io, ' ');
  await waitFor(io, /MANAGE MARKETPLACES/);
  await send(io, '/');
  assert.match(lastFrame(io), /› Search/);
  await send(io, 'a');
  // Escape leaves the search with its text.
  await send(io, '\x1b');
  assert.match(lastFrame(io), /│ a +│/);
  assert.doesNotMatch(lastFrame(io), /› Search/);
  await send(io, '\x1b');
  await waitFor(io, /PLUGINS/);
  await send(io, 'a');
  await waitFor(io, /Offer tool@acme/);
  assert.match(lastFrame(io), /│ │ Install plugin │/);
});
