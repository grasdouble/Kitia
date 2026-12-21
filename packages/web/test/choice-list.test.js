import assert from 'node:assert/strict';
import test from 'node:test';

import { JSDOM } from 'jsdom';
import { act, createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { renderChoiceList } from '../src/client/choices/index.js';

const props = {
  title: 'Available actions',
  filter: 'deploy',
  options: [
    { id: 'preview', label: 'Preview changes', selected: false },
    { id: 'apply', label: 'Apply changes', selected: true },
  ],
};

test('browser choice list keeps filter and option order with labeled accessible controls', () => {
  const output = renderToStaticMarkup(renderChoiceList(props));

  const regionId = output.match(/<section aria-labelledby="([^"]+)">/)?.[1];
  const headingId = output.match(/<h2 id="([^"]+)">Available actions<\/h2>/)?.[1];
  const filterIds = output.match(/<label for="([^"]+)">Filter<input id="([^"]+)" value="deploy"\/><\/label>/);

  assert.ok(regionId);
  assert.equal(headingId, regionId);
  assert.ok(filterIds);
  assert.equal(filterIds[1], filterIds[2]);
  assert.ok(output.indexOf('Preview changes') < output.indexOf('Apply changes'));
  assert.match(output, /<button type="button" aria-pressed="true">Apply changes<\/button>/);
});

test('multiple browser lists have unique heading and filter associations', () => {
  const output = renderToStaticMarkup(
    createElement(
      Fragment,
      null,
      renderChoiceList({ ...props, title: 'First actions' }),
      renderChoiceList({ ...props, title: 'Second actions' }),
    ),
  );
  const regionIds = [...output.matchAll(/<section aria-labelledby="([^"]+)">/g)].map((match) => match[1]);
  const headings = [...output.matchAll(/<h2 id="([^"]+)">([^<]+)<\/h2>/g)];
  const filterIds = [...output.matchAll(/<label for="([^"]+)">Filter<input id="([^"]+)"/g)];

  assert.equal(regionIds.length, 2);
  assert.deepEqual(
    regionIds,
    headings.map((match) => match[1]),
  );
  assert.deepEqual(
    headings.map((match) => match[2]),
    ['First actions', 'Second actions'],
  );
  assert.equal(new Set(regionIds).size, 2);
  assert.deepEqual(
    filterIds.map((match) => match[1]),
    filterIds.map((match) => match[2]),
  );
  assert.equal(new Set(filterIds.map((match) => match[1])).size, 2);
});

test('mounted browser controls filter edits and option activation', async () => {
  const dom = new JSDOM('<div id="root"></div>');
  const changes = [];
  const activations = [];
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let root;

  try {
    const { createRoot } = await import('react-dom/client');
    root = createRoot(dom.window.document.querySelector('#root'));
    await act(async () => {
      root.render(
        renderChoiceList({
          ...props,
          filter: '',
          onFilterChange: (value) => changes.push(value),
          onSelect: (id) => activations.push(id),
        }),
      );
    });
    const region = dom.window.document.querySelector('section');
    assert.ok(region);
    const labelledTitle = dom.window.document.getElementById(region.getAttribute('aria-labelledby'));
    assert.equal(labelledTitle?.textContent, props.title);
    const input = dom.window.document.querySelector('input');
    const setValue = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;

    await act(async () => {
      setValue.call(input, 'deploy');
      input.dispatchEvent(new dom.window.InputEvent('input', { bubbles: true }));
      dom.window.document.querySelector('button[aria-pressed="true"]').click();
    });

    assert.deepEqual(changes, ['deploy']);
    assert.deepEqual(activations, ['apply']);
  } finally {
    if (root) await act(async () => root.unmount());
    dom.window.close();
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});
