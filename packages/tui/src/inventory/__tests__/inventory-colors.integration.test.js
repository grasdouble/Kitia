import assert from 'node:assert/strict';
import test from 'node:test';

process.env.FORCE_COLOR = '1';
const { down, ids, installOutdated, openDashboard, press, send, waitFor } =
  await import('../../__tests__/dashboard-harness.js');

test('the rows have the color of their kind, and the source is a link', async (t) => {
  const io = await openDashboard(t, 160, 80, { userSkills: ids('local', 2) });
  await installOutdated(io, 'skill-01');
  await waitFor(io, / skill-01 /);
  await press(io, down, 2);
  await send(io, '\x1b[6~');
  const drawing = io.chunks.findLast((chunk) => chunk.includes('INSTALLED RESOURCES'));
  assert.match(drawing, /\x1b\[33m {3}local-01 /);
  const address = 'https://github.com/fixture/team-tools';
  assert.ok(io.chunks.some((chunk) => chunk.includes(`\x1b]8;;${address}\x1b\\${address}\x1b]8;;\x1b\\`)));
});
