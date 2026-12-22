import assert from 'node:assert/strict';
import test from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { createContributionReview } from '../index.js';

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
