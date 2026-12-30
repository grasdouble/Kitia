import assert from 'node:assert/strict';
import test from 'node:test';

import { handlePastes } from '../paste.js';

function paste(text, { inside = true, stopped = false } = {}) {
  const container = new EventTarget();
  const pasted = [];
  const terminal = { element: { contains: () => inside }, paste: (value) => pasted.push(value) };
  const stop = handlePastes(container, terminal);
  if (stopped) stop();
  const event = Object.assign(new Event('paste', { cancelable: true }), { clipboardData: { getData: () => text } });
  container.dispatchEvent(event);
  return { pasted, prevented: event.defaultPrevented };
}

test('a paste keeps its text, tabs and line breaks, and no control character', () => {
  assert.deepEqual(paste('{\r\n\t"é": "🐈"\n}'), { pasted: ['{\r\n\t"é": "🐈"\n}'], prevented: true });
  assert.deepEqual(paste('a\x1b[31my\x1b[0m\x7fb\x1b[201~\x9b').pasted, ['ayb']);
  assert.deepEqual(paste('\x1b\x03').pasted, []);
});

test('a paste out of the terminal, or once it is gone, is left to the page', () => {
  assert.deepEqual(paste('text', { inside: false }), { pasted: [], prevented: false });
  assert.deepEqual(paste('text', { stopped: true }), { pasted: [], prevented: false });
});
