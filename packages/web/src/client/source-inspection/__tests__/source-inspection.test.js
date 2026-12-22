import assert from 'node:assert/strict';
import test from 'node:test';

import { JSDOM } from 'jsdom';
import { act } from 'react';

import { loadInstalledInspection, renderSourceInspection } from '../index.js';

test('Web inspection shows unavailable audit state and activates a selected revision with browser controls', async () => {
  const dom = new JSDOM('<div id="root"></div>');
  const previous = [globalThis.window, globalThis.document, globalThis.IS_REACT_ACT_ENVIRONMENT];
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let root;
  const revisions = [];
  try {
    const { createRoot } = await import('react-dom/client');
    root = createRoot(dom.window.document.querySelector('#root'));
    await act(async () =>
      root.render(
        renderSourceInspection({
          title: 'Review',
          ref: 'a1',
          files: [{ path: 'SKILL.md', contents: 'source' }],
          audit: null,
          revisions: [{ ref: 'a1', message: 'initial' }],
          onRevisionSelect: (ref) => revisions.push(ref),
          onBack() {},
        }),
      ),
    );
    assert.match(dom.window.document.body.textContent, /Audit report unavailable; no result was returned\./);
    assert.match(dom.window.document.body.textContent, /Search files/);
    assert.ok(dom.window.document.body.textContent.includes('1 | source'));
    const revision = [...dom.window.document.querySelectorAll('button')].find((button) =>
      button.textContent.includes('a1 · initial'),
    );
    await act(async () => revision.click());
    assert.deepEqual(revisions, ['a1']);
  } finally {
    if (root) await act(async () => root.unmount());
    if (previous[0] === undefined) delete globalThis.window;
    else globalThis.window = previous[0];
    if (previous[1] === undefined) delete globalThis.document;
    else globalThis.document = previous[1];
    if (previous[2] === undefined) delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    else globalThis.IS_REACT_ACT_ENVIRONMENT = previous[2];
    dom.window.close();
  }
});
test('Web installed inspection loads through the same-origin local resource endpoint', async () => {
  const calls = [];
  const result = await loadInstalledInspection('review', 'user', async (url) => {
    calls.push(url);
    return Response.json({ scope: 'user', files: [{ path: 'agents/review.md', contents: 'local' }] });
  });
  assert.equal(result.files[0].contents, 'local');
  assert.deepEqual(calls, ['/api/source-inspection/installed?id=review&scope=user']);
});
test('Web local-copy inspection filters files and activates the selected local source', async () => {
  const dom = new JSDOM('<div id="root"></div>');
  const previous = [globalThis.window, globalThis.document, globalThis.IS_REACT_ACT_ENVIRONMENT];
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let root;
  const selected = [];
  try {
    const { createRoot } = await import('react-dom/client');
    root = createRoot(dom.window.document.querySelector('#root'));
    await act(async () =>
      root.render(
        renderSourceInspection({
          title: 'Inspect installed skill',
          scope: 'user',
          files: [
            { path: 'skills/review/README.md', contents: 'Companion text' },
            { path: 'skills/review/SKILL.md', contents: '# Local skill' },
          ],
          audit: { complete: true, findings: [] },
          revisions: [],
          onFileSelect: (path) => selected.push(path),
          onBack() {},
        }),
      ),
    );
    const search = dom.window.document.querySelector('input[type="search"]');
    assert.ok(search, 'local inspection exposes a file-search control');
    const initial = dom.window.document.body.textContent;
    assert.ok(initial.indexOf('Audit complete') < initial.indexOf('Installed files'));
    assert.ok(initial.indexOf('Installed files') < initial.indexOf('Search files'));
    assert.ok(initial.indexOf('Search files') < initial.indexOf('skills/review/README.md'));
    assert.ok(initial.indexOf('skills/review/README.md') < initial.indexOf('1 | Companion text'));
    assert.match(initial, /Scope: User/);
    const folder = dom.window.document.querySelector('button[aria-expanded="true"]');
    await act(async () => folder.click());
    assert.equal(
      [...dom.window.document.querySelectorAll('button')].some((button) => button.textContent.includes('SKILL.md')),
      false,
    );
    await act(async () => dom.window.document.querySelector('button[aria-expanded="false"]').click());
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;
    await act(async () => {
      setter.call(search, 'SKILL.md');
      search.dispatchEvent(new dom.window.InputEvent('input', { bubbles: true }));
    });
    const files = [...dom.window.document.querySelectorAll('button')].filter((button) =>
      button.textContent.includes('SKILL.md'),
    );
    assert.deepEqual(
      files.map((button) => button.textContent),
      ['Markdown · skills/review/SKILL.md'],
    );
    assert.equal(
      [...dom.window.document.querySelectorAll('button')].some((button) => button.textContent.includes('README.md')),
      false,
    );
    assert.ok(dom.window.document.body.textContent.includes('1 | # Local skill'));
    await act(async () => files[0].click());
    assert.deepEqual(selected, ['skills/review/SKILL.md']);
  } finally {
    if (root) await act(async () => root.unmount());
    if (previous[0] === undefined) delete globalThis.window;
    else globalThis.window = previous[0];
    if (previous[1] === undefined) delete globalThis.document;
    else globalThis.document = previous[1];
    if (previous[2] === undefined) delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    else globalThis.IS_REACT_ACT_ENVIRONMENT = previous[2];
    dom.window.close();
  }
});
