import assert from 'node:assert/strict';
import test from 'node:test';

import { JSDOM } from 'jsdom';

import { askToOpen } from '../link.js';

function follow(address) {
  const { window } = new JSDOM('');
  // jsdom does not show dialogs. The installed-package tests do, in a browser.
  Object.assign(window.HTMLDialogElement.prototype, {
    showModal() {
      this.open = true;
    },
    close() {
      this.dispatchEvent(new window.Event('close'));
    },
  });
  askToOpen(address, window);
  const { document } = window;
  const dialog = document.querySelector('dialog');
  if (!dialog) return undefined;
  const [question, shown] = [...dialog.querySelectorAll('p')].map(({ textContent }) => textContent);
  return { document, dialog, question, shown, link: dialog.querySelector('a') };
}

test('a link asks first, showing its whole address, and opens without a referrer or an opener', () => {
  const address = 'https://github.com/acme/tools?tab=readme#usage';
  const { document, dialog, question, shown, link } = follow(address);
  assert.deepEqual([question, shown, link.href], ['Open this page on github.com?', address, address]);
  assert.deepEqual([link.target, link.rel], ['_blank', 'noopener noreferrer']);
  // Enter does not open it by accident.
  assert.equal(document.activeElement.textContent, 'Cancel');
  document.activeElement.click();
  assert.equal(dialog.isConnected, false);
});

test('the question tells the real destination of a misleading address', () => {
  for (const [address, host] of [
    ['https://github.com@evil.test/acme', 'evil.test'],
    ['https://github.com\\@evil.test/acme', 'github.com'],
    ['https://gіthub.com/acme', 'xn--gthub-n2e.com'],
    ['https://evil.test/\u202emoc.buhtig\u200b/<b>\nOpen github.com?', 'evil.test'],
  ]) {
    const { question, shown, link } = follow(address);
    assert.equal(question, `Open this page on ${host}?`);
    assert.match(shown, /^[\x21-\x7e]+$/);
    assert.equal(link.href, shown);
  }
});

test('only web pages can be opened', () => {
  for (const address of ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,x', 'mailto:a@b.test'])
    assert.equal(follow(address), undefined);
});
