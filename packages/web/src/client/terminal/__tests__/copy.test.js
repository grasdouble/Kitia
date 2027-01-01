import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as turn } from 'node:timers/promises';

import { handleClipboardKeys } from '../copy.js';

function press(selection, event, writeText) {
  const copied = [];
  let handle;
  const terminal = {
    attachCustomKeyEventHandler: (handler) => (handle = handler),
    hasSelection: () => Boolean(selection),
    getSelection: () => selection,
    clearSelection: () => (selection = ''),
  };
  handleClipboardKeys(terminal, { writeText: writeText ?? (async (text) => void copied.push(text)) });
  let prevented = false;
  const reaches = handle({ type: 'keydown', key: 'c', preventDefault: () => (prevented = true), ...event });
  return { copied, reaches, prevented, selected: () => selection };
}

test('Ctrl+C copies the selected text once, and does not reach the dashboard', async () => {
  // Caps Lock gives a capital.
  for (const key of ['c', 'C']) {
    const { copied, reaches, prevented, selected } = press('skill-1', { ctrlKey: true, key });
    await turn();
    assert.deepEqual([copied, reaches, prevented, selected()], [['skill-1'], false, true, '']);
  }
});

test('Ctrl+C without a selection, and any other key, reach the dashboard', () => {
  for (const [selection, event] of [
    ['', { ctrlKey: true }],
    ['skill-1', {}],
    ['skill-1', { ctrlKey: true, key: 'x' }],
    ['skill-1', { ctrlKey: true, type: 'keyup' }],
    ['skill-1', { metaKey: true }],
  ]) {
    const { copied, reaches } = press(selection, event);
    assert.deepEqual([copied, reaches], [[], true]);
  }
});

test('a refused copy keeps the text selected', async () => {
  const { selected } = press('skill-1', { ctrlKey: true }, async () => {
    throw new Error('denied');
  });
  await turn();
  assert.equal(selected(), 'skill-1');
});

test('Ctrl+V is left to the browser, which pastes, and does not reach the dashboard', () => {
  for (const key of ['v', 'V']) {
    const { reaches, prevented } = press('', { ctrlKey: true, key });
    assert.deepEqual([reaches, prevented], [false, false]);
  }
  assert.equal(press('', { key: 'v' }).reaches, true);
});
