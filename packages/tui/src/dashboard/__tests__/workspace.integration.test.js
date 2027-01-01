import assert from 'node:assert/strict';
import test from 'node:test';

process.env.FORCE_COLOR = '1';
const {
  click,
  enter,
  installOutdated,
  lastFrame,
  openAdd,
  openDashboard,
  press,
  screen,
  send,
  tab,
  waitFor,
  wordyCatalog,
} = await import('../../__tests__/dashboard-harness.js');

const rowOf = (io, text) => screen(io).findIndex((line) => line.includes(text));
const styled = ({ chunks }) => chunks.findLast((chunk) => chunk.includes('\n'));

test('the workspace has a rule under its titles, joined to the divider, and no padding around the list', async (t) => {
  const io = await openDashboard(t, 160, 50, { userSkills: ['local-01', 'local-02'] });
  await waitFor(io, /› {2}local-01/);
  const title = rowOf(io, 'INSTALLED RESOURCES');
  const lines = screen(io);
  assert.match(lines[title], /^ │INSTALLED RESOURCES +2 results│ DETAILS +(PgUp\/PgDn)?│ *$/);
  assert.match(lines[title + 1], /^ │─{117}┼ ─{37}│ *$/);
  assert.match(lines[title + 2], /^ │ {3}RESOURCE +KIND +STATUS +│ skill +│ *$/);
  assert.match(lines[title + 3], /^ │› {2}local-01 +skill +Unmanaged +│/);
  assert.match(
    styled(io),
    /\x1b\[90m\x1b\[1m {3}RESOURCE|\x1b\[1m\x1b\[90m {3}RESOURCE/,
    'the headings are gray and bold',
  );
  // The highlight covers the whole row, from border to divider.
  assert.match(styled(io), /\x1b\[44m[^\n]*› {2}local-01 +skill +Unmanaged +\x1b/);
});

test('a name that fits is shown in full beside narrower columns', async (t) => {
  const name = 'a-very-long-skill-identifier-that-does-not-fit-in-narrow-columns';
  const resources = [
    { id: name, kind: 'skill', source_path: `skills/${name}`, description: 'Long.', license_status: 'MIT' },
  ];
  const io = await openAdd(t, 160, 50, { resources });
  assert.ok(screen(io).some((line) => line.includes(`│›  ${name} `)));
  // In the narrower details the name ends with three dots.
  assert.match(lastFrame(io), /│ a-very-long-skill-identifier-that-\.\.\.│/);
});

test('the controls are as wide as their values', async (t) => {
  const io = await openDashboard(t, 160, 50, { userSkills: ['local-01'] });
  await waitFor(io, /› {2}local-01/);
  assert.match(lastFrame(io), /│ All kinds▾ │ │ All catalogs▾ │ │ All licenses▾ │ │ Default {6}│/);
  assert.match(styled(io), /\x1b\[37m\x1b\[1mSearch|\x1b\[1m\x1b\[37mSearch/, 'an idle label is bold and white');
});

test('a filter menu covers the lower edge of its control, which keeps the focus after a choice', async (t) => {
  const io = await openDashboard(t, 160, 50, { userSkills: ['local-01'] });
  await waitFor(io, /› {2}local-01/);
  const value = rowOf(io, 'All kinds▾');
  await click(io, 'All kinds▾');
  assert.match(lastFrame(io), /› Kind/);
  assert.equal(rowOf(io, '› ✓ All kinds'), value + 2);
  await send(io, enter);
  assert.match(lastFrame(io), /› Kind/);
  await click(io, 'Default');
  assert.match(lastFrame(io), /› Sort by[\s\S]*│ Name +│/);
});

test('the DETAILS title names the paging keys and stays while the details page', async (t) => {
  const io = await openAdd(t, 160, 50, { resources: wordyCatalog });
  assert.match(lastFrame(io), /│ DETAILS +PgUp\/PgDn│/);
  assert.doesNotMatch(lastFrame(io), /Scroll:/);
  const first = lastFrame(io);
  await send(io, '\x1b[6~');
  assert.notEqual(lastFrame(io), first);
  assert.match(lastFrame(io), /│ DETAILS +PgUp\/PgDn│/);
  // No line starts with the space that ended the one before.
  for (const line of screen(io).filter((text) => /^ │.{117}│/.test(text))) assert.doesNotMatch(line, /│ {2}\S.*│ *$/);
});

test('the actions of the details are framed, and in one line each when the details need the room', async (t) => {
  const io = await openDashboard(t, 160, 50, { userSkills: ['local-01'] });
  await waitFor(io, /› {2}local-01/);
  assert.match(lastFrame(io), /│ │ Remove │ │ Preview \/ audit │ +│/);
  await installOutdated(io, 'skill-01');
  await waitFor(io, /skill-01/);
  await press(io, '\x1b[B');
  assert.match(lastFrame(io), /Uninstall/);
});

test('an empty list keeps its headings and says so', async (t) => {
  const io = await openDashboard(t, 160, 50, { userSkills: [] });
  assert.match(lastFrame(io), /│No matching resources\. +│/);
  await press(io, tab);
});

test('a filter cannot be styled by the value a catalog gives it', async (t) => {
  const license = 'MIT\x1b[8mz';
  const resources = [
    { id: 'one', kind: 'skill', source_path: 'skills/one', description: 'One.', license_status: license },
  ];
  const io = await openAdd(t, 160, 50, { resources });
  await click(io, 'All licenses▾');
  await press(io, '\x1b[B');
  await send(io, enter);
  assert.doesNotMatch(io.chunks.join(''), /\x1b\[8m/);
  assert.match(lastFrame(io), /│ MIT[^│]*▾ │/);
});
