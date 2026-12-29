import assert from 'node:assert/strict';
import test from 'node:test';

import { JSDOM } from 'jsdom';

import { handleReloadKeys } from '../reload.js';

function press(event) {
  const { window } = new JSDOM('<textarea></textarea>');
  const terminal = window.document.querySelector('textarea');
  const calls = [];
  terminal.addEventListener('keydown', () => calls.push('dashboard'));
  handleReloadKeys(window, () => calls.push('reload'));
  const pressed = new window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...event });
  terminal.dispatchEvent(pressed);
  return { calls, prevented: pressed.defaultPrevented };
}

test('F5 and Ctrl+R load the page again, and do not reach the dashboard', () => {
  for (const event of [{ key: 'F5' }, { key: 'r', ctrlKey: true }, { key: 'R', ctrlKey: true }])
    assert.deepEqual(press(event), { calls: ['reload'], prevented: true });
});

test('R, and the same keys with another modifier, reach the dashboard', () => {
  for (const event of [
    { key: 'r' },
    { key: 'R', shiftKey: true },
    { key: 'F5', altKey: true },
    { key: 'r', ctrlKey: true, altKey: true },
    { key: 'F6' },
  ])
    assert.deepEqual(press(event), { calls: ['dashboard'], prevented: false });
});
