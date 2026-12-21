import assert from 'node:assert/strict';
import test from 'node:test';

import { isInventoryScope, toInventoryItems } from '../src/inventory/index.js';

test('inventory scopes match the CLI project and user contract', () => {
  assert.equal(isInventoryScope('project'), true);
  assert.equal(isInventoryScope('user'), true);
  assert.equal(isInventoryScope('global'), false);
});

test('inventory items contain sorted directory names and exclude files', () => {
  assert.deepEqual(
    toInventoryItems([
      { name: 'zeta', isDirectory: true },
      { name: 'README.md', isDirectory: false },
      { name: 'alpha', isDirectory: true },
    ]),
    ['alpha', 'zeta'],
  );
});
