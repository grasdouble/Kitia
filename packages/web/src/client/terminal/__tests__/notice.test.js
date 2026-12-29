import assert from 'node:assert/strict';
import test from 'node:test';

import { JSDOM } from 'jsdom';

import { showNotice } from '../notice.js';

test('each end of a session is told, and only a page that can come back offers it', () => {
  for (const [reason, text, action] of [
    ['closed', /is closed/],
    ['stopped', /stopped in the launch terminal/],
    ['updating', /is updating/],
    ['failed', /because of an error/],
    ['taken-over', /open in another page/, 'Use it here'],
    ['lost', /lost its connection/, 'Try again'],
    ['private', /private session URL/],
  ]) {
    const { document } = new JSDOM('<main></main>').window;
    showNotice(document.querySelector('main'), reason);
    const notice = document.querySelector('[role="alert"]');
    assert.match(notice.querySelector('p').textContent, text);
    assert.equal(notice.querySelector('button')?.textContent, action);
    if (action) assert.equal(document.activeElement, notice.querySelector('button'));
  }
});
