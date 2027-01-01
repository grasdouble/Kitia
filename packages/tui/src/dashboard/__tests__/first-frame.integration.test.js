import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

import { openDashboard } from '../../__tests__/dashboard-harness.js';

// Keeps the catalogs from being read until `release`, so that the first frame always comes before the workspace.
function holdCatalogs(t) {
  const { readFile } = fs.promises;
  const { promise: released, resolve: release } = Promise.withResolvers();
  const held = { reads: 0, release };
  fs.promises.readFile = async (path, ...options) => {
    if (String(path).endsWith('Fixture.json')) {
      held.reads += 1;
      await released;
    }
    return readFile(path, ...options);
  };
  syncBuiltinESMExports();
  t.after(() => {
    fs.promises.readFile = readFile;
    syncBuiltinESMExports();
  });
  return held;
}

test('the page is first drawn under LOADING, so it never looks ready before it takes keys', async (t) => {
  const held = holdCatalogs(t);
  const drawn = ({ chunks }) => chunks.find((chunk) => chunk.includes('Q quit'));
  const started = async (io) => {
    const deadline = performance.now() + 10_000;
    while (!drawn(io) && performance.now() < deadline) await delay(5);
    held.release();
  };
  const io = await openDashboard(t, 140, 50, { started });
  assert.ok(held.reads > 0, 'the workspace was not held');
  assert.match(drawn(io), /LOADING[\s\S]*Loading inventory and catalogs/);
});
