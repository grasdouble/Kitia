import assert from 'node:assert/strict';
import test from 'node:test';

import { actionLines, columnWidths, controlWidth, fitText, paneWidths, tableLine, wrapText } from '../layout.js';

test('columns share the room left by their content, and give it back down to their minimum', () => {
  const rules = [
    { content: 2, max: 2, shrink: 0 },
    { content: 67, min: 8, grow: 4 },
    { content: 11, min: 5, grow: 1 },
    { content: 8, min: 8, grow: 2 },
    { content: 10, min: 6, grow: 1 },
  ];
  const wide = columnWidths(117, rules);
  assert.equal(
    wide.reduce((sum, width) => sum + width, rules.length - 1),
    117,
  );
  assert.equal(wide[0], 2);
  assert.ok(wide[1] > 67);
  const narrow = columnWidths(60, rules);
  assert.equal(
    narrow.reduce((sum, width) => sum + width, rules.length - 1),
    60,
  );
  assert.ok(narrow.every((width, index) => width >= (rules[index].min ?? rules[index].content)));
});

test('a table line is as wide as its columns and ends a long value with three dots', () => {
  assert.equal(tableLine(['›', 'a-long-name', 'skill'], [2, 8, 6]), '›  a-lon... skill ');
  assert.equal(fitText('  two\nwords ', 20), 'two words');
});

test('text wraps between words, and a long path after a slash', () => {
  assert.deepEqual(wrapText('Checks the change for correctness, naming', 20), [
    'Checks the change',
    'for correctness,',
    'naming',
  ]);
  assert.deepEqual(wrapText('fixture/team-tools/skills/api-design', 20), ['fixture/team-tools/', 'skills/api-design']);
  assert.deepEqual(wrapText('C:\\Users\\someone\\projects\\team', 20), ['C:\\Users\\someone\\', 'projects\\team']);
  assert.deepEqual(wrapText('a'.repeat(25), 10), ['a'.repeat(10), 'a'.repeat(10), 'a'.repeat(5)]);
  assert.deepEqual(wrapText('', 10), ['']);
});

test('the details take 24% of a workspace, beside the divider', () => {
  assert.deepEqual(paneWidths(156), { list: 117, details: 38 });
  assert.deepEqual(paneWidths(136), { list: 102, details: 33 });
});

test('a control is as wide as its value, up to a limit, and at least as its label', () => {
  assert.equal(controlWidth('Kind', 'All kinds'), 14);
  assert.equal(controlWidth('Catalog', 'team-tools[a-very-long-folder]'), 22);
  assert.equal(controlWidth('Marketplace', 'x'), 11);
});

test('actions go two by two while both fit', () => {
  const labels = ['Install resource', 'Preview / audit', 'Revisions'];
  const lines = (width) => actionLines(labels, width, 4);
  assert.deepEqual(lines(50), [[0, 1], [2]]);
  assert.deepEqual(lines(37), [[0], [1], [2]]);
  assert.deepEqual(actionLines(['Edit', 'Refresh', 'Remove'], 37, 4, 3), [[0, 1, 2]]);
});
