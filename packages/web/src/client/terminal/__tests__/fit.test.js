import assert from 'node:assert/strict';
import test from 'node:test';

import { fitTerminal } from '../fit.js';

// A window, and a font as wide as 0.6 of its size and as high as 1.2.
function windowOf(width, height) {
  const terminal = {
    options: {},
    resize(columns, rows) {
      terminal.size = [columns, rows];
    },
  };
  fitTerminal(terminal, () => ({
    cols: Math.floor(width / (terminal.options.fontSize * 0.6)),
    rows: Math.floor(height / (terminal.options.fontSize * 1.2)),
  }));
  return [terminal.options.fontSize, ...terminal.size];
}

test('the font is the largest that leaves room for the dashboard, up to the usual one', () => {
  assert.deepEqual(windowOf(1920, 1080), [14, 228, 64]);
  assert.deepEqual(windowOf(1280, 720), [12, 177, 50]);
  assert.deepEqual(windowOf(1366, 650), [10, 227, 54]);
  assert.deepEqual(windowOf(680, 900), [8, 141, 93]);
});

test('a window that is too small for a legible dashboard keeps the usual font', () => {
  assert.deepEqual(windowOf(390, 844), [14, 46, 50]);
});

test('a page that is not laid out yet keeps its size', () => {
  const terminal = { options: {}, resize: () => assert.fail('no size is known') };
  fitTerminal(terminal, () => undefined);
});
