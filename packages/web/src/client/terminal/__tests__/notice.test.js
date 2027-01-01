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

test('lost input is told until the user goes on, and the end of the session replaces it', () => {
  const { document } = new JSDOM('<main><textarea></textarea></main>').window;
  const main = document.querySelector('main');
  showNotice(main, 'input');
  assert.match(document.querySelector('[role="alert"] p').textContent, /did not receive all of your last input/);
  document.querySelector('[role="alert"] button').click();
  assert.equal(document.querySelector('[role="alert"]'), null);
  assert.equal(document.activeElement, document.querySelector('textarea'), 'the dashboard takes the keys again');

  showNotice(main, 'input');
  showNotice(main, 'closed');
  assert.equal(document.querySelectorAll('[role="alert"]').length, 1);
  assert.match(document.querySelector('[role="alert"]').textContent, /is closed/);
});
