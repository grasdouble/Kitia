import assert from 'node:assert/strict';
import test from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { createContributionReview, createContributionSelection } from '../index.js';

test('shared contribution review presents target and file changes before preview and submit actions', () => {
  const Review = createContributionReview({
    Section: ({ children }) => createElement('section', null, children),
    Heading: ({ children }) => createElement('h2', null, children),
    Text: ({ children }) => createElement('p', null, children),
    File: ({ path, change }) => createElement('li', null, `${change}: ${path}`),
    List: ({ children }) => createElement('ul', null, children),
    Action: ({ label }) => createElement('button', null, label),
  });
  const html = renderToStaticMarkup(
    createElement(Review, {
      proposal: {
        title: 'feat(skill): add review',
        review: { repository: 'owner/repo', base: 'deadbeef', files: [{ path: 'SKILL.md', change: 'add' }] },
      },
      onPreview() {},
      onSubmit() {},
    }),
  );
  assert.match(html, /owner\/repo/);
  assert.match(html, /add: SKILL.md/);
  assert.ok(html.indexOf('add: SKILL.md') < html.indexOf('Preview only'));
  assert.ok(html.indexOf('Preview only') < html.indexOf('Submit pull request'));
});

test('contribution selection exposes resource, mode, source and destination controls before review', () => {
  const Selection = createContributionSelection();
  const html = renderToStaticMarkup(
    createElement(
      'div',
      null,
      createElement(Selection, { create() {} }),
      createElement(Selection, { request: { kind: 'plugin', mode: 'add' }, source: '/workspace/plugin', create() {} }),
    ),
  );
  assert.match(html, /Select contribution/);
  assert.match(html, /name="kind"/);
  assert.match(html, /name="mode"/);
  assert.match(html, /name="scope"/);
  assert.match(html, /name="id"/);
  assert.match(html, /name="copy"/);
  assert.match(html, /name="source"/);
  assert.match(html, /name="destination"/);
  assert.match(html, /Review contribution/);
});
