import assert from 'node:assert/strict';
import test from 'node:test';

import { isClientInternalDirectory, isInventoryScope, toInventoryItems } from '../index.js';

test('inventory scopes match the CLI project and user contract', () => {
  assert.equal(isInventoryScope('project'), true);
  assert.equal(isInventoryScope('user'), true);
  assert.equal(isInventoryScope('global'), false);
});

test('a hidden directory below the resources of a client is its own', () => {
  for (const path of [
    '.claude/skills/.trash',
    '.claude/skills/.trash/batch/old',
    '.agents/agents/team/.old',
    'agents/.old',
  ])
    assert.equal(isClientInternalDirectory(path), true, path);
  for (const path of ['.claude/skills', '.claude/skills/review', '.github/agents/team', 'agents'])
    assert.equal(isClientInternalDirectory(path), false, path);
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
