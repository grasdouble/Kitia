import assert from 'node:assert/strict';
import test from 'node:test';

import { hintLines, wrapHints } from '../shortcuts.js';

test('the keys of a dialog are grouped under their headings, in one order', () => {
  assert.deepEqual(hintLines('←/→ CHOOSE · ENTER CONFIRM · S SHOW DETAILS · Y/N SHORTCUTS'), [
    'Actions',
    'ENTER CONFIRM · Y/N SHORTCUTS',
    'Display',
    'S SHOW DETAILS',
    'Navigation',
    '←/→ CHOOSE',
  ]);
});

test('shortcuts wrap between two hints only', () => {
  assert.deepEqual(
    wrapHints(['Actions: A Add · G Manage Catalog · R refresh'], 26),
    ['Actions: A Add', 'G Manage Catalog', 'R refresh'].reduce((rows, hint) => {
      const joined = `${rows.at(-1)} · ${hint}`;
      return rows.length && joined.length <= 26 ? [...rows.slice(0, -1), joined] : [...rows, hint];
    }, []),
  );
});
