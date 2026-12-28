import assert from 'node:assert/strict';
import test from 'node:test';

import {
  click,
  enter,
  escape,
  ids,
  lastFrame,
  openDashboard,
  send,
  type,
  waitFor,
} from '../../__tests__/dashboard-harness.js';

test('a click on a control ends the Installed search and gives the keys back to the page', async (t) => {
  const io = await openDashboard(t, 140, 50, { userSkills: ids('local', 3) });
  await waitFor(io, /›  local-01/);
  await send(io, 'f');
  await type(io, 'local');
  await click(io, 'local-02');
  await send(io, 'x');
  assert.match(lastFrame(io), /│ local +│/);
  assert.match(lastFrame(io), /›  local-02/);
});

test('a catalog management control ends the search, and its dialog then owns every key and click', async (t) => {
  const io = await openDashboard(t, 140, 50);
  await send(io, 'g');
  await waitFor(io, /CATALOG +RESOURCES +INSTALLED/);
  await send(io, 'f');
  await type(io, 'Fix');
  await click(io, 'Add catalog');
  await type(io, 'team');
  assert.match(lastFrame(io), /Catalog name: team▏/);
  // The search kept what was typed before the dialog opened, and nothing typed in it.
  assert.match(lastFrame(io), /│ Fix +│/);

  await click(io, 'Back to Catalog');
  assert.match(lastFrame(io), /Catalog name: team▏/);
  await send(io, enter);
  assert.match(lastFrame(io), /HTTPS GitHub URL:/);
});

test('the installed preview keeps keys typed in its file search', async (t) => {
  const io = await openDashboard(t, 140, 50, { userSkills: ids('local', 2) });
  await waitFor(io, /›  local-01/);
  await send(io, 'p');
  await waitFor(io, /SOURCE TREE/);
  await send(io, '/');
  await type(io, 'qi');
  assert.match(lastFrame(io), /› SOURCE TREE/);
  assert.match(lastFrame(io), /Find a file: qi▏/);

  // Escape abandons the search first; the preview closes on the next one.
  await send(io, escape);
  assert.match(lastFrame(io), /› SOURCE · PAGE/);
  assert.doesNotMatch(lastFrame(io), /Find a file/);
  await send(io, escape);
  await waitFor(io, /│ Add │/);
  assert.doesNotMatch(lastFrame(io), /SOURCE TREE/);
});
