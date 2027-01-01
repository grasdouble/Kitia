import assert from 'node:assert/strict';
import test from 'node:test';

process.env.FORCE_COLOR = '1';
const {
  down,
  enter,
  escape,
  installOutdated,
  openAdd,
  openDashboard,
  press,
  screen,
  send,
  settle,
  tab,
  type,
  waitFor,
} = await import('../../__tests__/dashboard-harness.js');

const resource = (id, kind, description, extra = {}) => ({
  id,
  kind,
  source_path: kind === 'skill' ? `skills/${id}` : `${kind}s/${id}.md`,
  description,
  license_status: 'MIT',
  ...extra,
});
const resources = [
  resource('api-design', 'skill', 'Designs interfaces before a review.', { source_tree: 'c'.repeat(40) }),
  resource('review', 'skill', 'Reads a diff before it is merged.', { tags: ['quality'] }),
  resource('reviewer', 'agent', 'Second pair of eyes.', { license_status: 'Proprietary' }),
  resource('commits', 'instruction', 'Commit rules.'),
];
const plugin = { marketplace: 'team', sourcePath: 'plugins/flow', description: 'Workflow commands.' };
const plugins = [
  { ...plugin, client: 'claude', id: 'flow@team' },
  { ...plugin, client: 'copilot', id: 'flow@team' },
];

const frame = (io) => screen(io).join('\n');
const rows = (io) =>
  screen(io).flatMap((line) => /│[› ] +([\w-]+) +(?:skill|agent|instruction|plugin) +Fixture/.exec(line)?.[1] ?? []);
const row = (io, name) => screen(io).find((line) => new RegExp(`│[› ] +${name} `).test(line));

function styledRow(io, name) {
  const plain = (text) => text.replace(/\x1b\[[0-9;]*m/g, '');
  const drawing = io.chunks.findLast((chunk) => plain(chunk).includes('ADD FROM CATALOG'));
  return drawing.split('\n').find((line) => new RegExp(`│[› ] +${name} `).test(plain(line)));
}

test('Add searches every word in every field, and lists the most relevant resource first', async (t) => {
  const io = await openAdd(t, 160, 50, { resources, plugins });
  await send(io, 'f');
  await type(io, 'merged');
  assert.deepEqual(rows(io), ['review']);
  await send(io, escape);
  await send(io, 'f');
  // The words are in the description and in the kind, in another order.
  await type(io, 'skill rev');
  assert.deepEqual(rows(io), ['review', 'api-design']);
  await send(io, escape);
  await send(io, 'f');
  await type(io, 'copilot');
  assert.deepEqual(rows(io), ['flow']);
});

test('the search shows that it is edited, and says when it finds nothing', async (t) => {
  const io = await openAdd(t, 160, 50, { resources });
  await send(io, 'f');
  assert.match(frame(io), /› Search/);
  assert.match(frame(io), /│ ▏ +│/);
  assert.doesNotMatch(frame(io), /Search resources…/);
  await type(io, 'zz');
  assert.match(frame(io), /│ zz▏ +│/);
  assert.match(frame(io), /0 results│ DETAILS/);
  assert.equal(frame(io).match(/No matching catalog resources\./g).length, 2);
});

test('INSTALLED tells the scopes, and the clients of a plugin', async (t) => {
  const io = await openDashboard(t, 160, 50, { resources, plugins });
  await installOutdated(io, 'api-design');
  await installOutdated(io, 'api-design', 'project');
  await send(io, 'a');
  await waitFor(io, /ADD FROM CATALOG/);
  assert.match(row(io, 'api-design'), / both +│/);
  assert.match(row(io, 'review'), / no +│/);
  // No client can be read here.
  assert.match(row(io, 'flow'), / \? +│/);
});

test('a row has the color of its kind, and a proprietary resource is marked', async (t) => {
  const io = await openAdd(t, 160, 50, { resources, plugins });
  await waitFor(io, /\? +│/);
  const color = (name) => /\x1b\[(\d+)m[^\x1b]*$/.exec(styledRow(io, name).split(name)[0])?.[1];
  assert.deepEqual(['review', 'reviewer', 'commits', 'flow'].map(color), ['33', '33', '32', '35']);
});

test('D hides the details and moves their actions under the filters; digits do nothing', async (t) => {
  const io = await openAdd(t, 160, 50, { resources });
  await send(io, '3');
  assert.match(row(io, 'api-design'), /›/);
  await send(io, 'd');
  assert.doesNotMatch(frame(io), /DETAILS/);
  assert.match(
    frame(io),
    /│ Back to Catalog │[\s\S]*│ Install resource │ {2}│ Preview \/ audit │ {2}│ Revisions │[\s\S]*ADD FROM CATALOG/,
  );
  await send(io, 'd');
  assert.match(frame(io), /results│ DETAILS/);
});

test('Tab goes through the search, the filters, the sort and the actions', async (t) => {
  const io = await openAdd(t, 160, 50, { resources });
  await press(io, tab);
  for (const stop of [/› Search/, /› Kind/, /› Catalog\b/, /› License/, /› Tag/, /› Status/, /› Sort by/]) {
    await send(io, tab);
    assert.match(frame(io), stop);
    if (stop.source === '› Search') assert.match(frame(io), /│ ▏ +│/);
  }
  await send(io, enter);
  assert.match(frame(io), /│ Name +│/);
  await send(io, tab);
  assert.match(frame(io), /│› Back to Catalog│/);
});

test('the details keep the name of the resource, and give its source', async (t) => {
  const io = await openAdd(t, 160, 70, { resources, plugins });
  assert.match(frame(io), /│ api-design +│/);
  assert.match(
    frame(io),
    /│ LICENSE +│[\s\S]*│ INSTALLED IN +│[\s\S]*│ none +│[\s\S]*│ PINNED SOURCE +│[\s\S]*fixture\/team-tools\/skills\//,
  );
  await press(io, down, 4);
  await waitFor(io, /│ Claude Code +│/);
  assert.match(
    frame(io),
    /│ flow +│[\s\S]*│ Claude Code +│[\s\S]*│ Inventory unavailable +│[\s\S]*│ GitHub Copilot CLI +│[\s\S]*│ Workflow commands\. +│/,
  );
  assert.match(frame(io), /│ Install plugin │/);
  assert.doesNotMatch(frame(io), /Install resource|LICENSE +│/);
});

test('a license filter leaves the plugins out', async (t) => {
  const io = await openAdd(t, 160, 50, { resources, plugins });
  assert.ok(rows(io).includes('flow'));
  await send(io, 'l');
  assert.deepEqual(rows(io), ['api-design', 'review', 'commits']);
});

test('Add opens without a wait', async (t) => {
  const io = await openDashboard(t, 160, 50, { resources });
  await settle(io);
  const before = io.chunks.length;
  await send(io, 'a');
  await waitFor(io, /ADD FROM CATALOG/);
  assert.doesNotMatch(io.chunks.slice(before).join(''), /Loading catalog resources/);
});

test('the shortcuts follow the selection and the search', async (t) => {
  const io = await openAdd(t, 160, 50, { resources, plugins });
  const actions = () => /(Actions|Filters|Navigation): .*?(?= *│)/.exec(frame(io).split('SHORTCUTS')[1])[0];
  assert.equal(actions(), 'Actions: ENTER install · V revisions · P preview/audit');
  await press(io, down, 4);
  assert.equal(actions(), 'Actions: ENTER install plugin · V revisions · P preview/audit');
  await send(io, 'f');
  assert.equal(actions(), 'Filters: TYPE to search · BACKSPACE edit · ENTER apply · ESC clear');
  await type(io, 'zz');
  await send(io, enter);
  assert.match(actions(), /^Filters: F filter · C catalog/);
});

test('a resource of a custom catalog is listed and filtered by its folder, and installed from its catalog', async (t) => {
  const custom = {
    mode: 'custom',
    entries: [
      { kind: 'skill', path: 'skills' },
      { kind: 'agent', path: 'agents' },
    ],
  };
  const io = await openAdd(t, 160, 50, { resources, custom });
  assert.match(row(io, 'reviewer'), /Fixture\[agents\]/);
  assert.match(row(io, 'commits'), /Fixture +no/);
  await send(io, 'c');
  await send(io, enter);
  assert.match(frame(io), /│ FIXTURE \/ \w+:[\w-]+ +│/);
});
