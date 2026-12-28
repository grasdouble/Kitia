import assert from 'node:assert/strict';
import test from 'node:test';

import { openDashboard } from '../../__tests__/dashboard-harness.js';

test('the page is first drawn under LOADING, so it never looks ready before it takes keys', async (t) => {
  const io = await openDashboard(t, 140, 50);
  const first = io.chunks.find((chunk) => chunk.includes('Q quit'));
  assert.match(first, /LOADING[\s\S]*Loading inventory and catalogs/);
});
