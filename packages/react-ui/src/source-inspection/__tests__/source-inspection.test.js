import assert from 'node:assert/strict';
import test from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { createSourceInspectionPanel } from '../index.js';

const Panel = createSourceInspectionPanel({
  Section: ({ children }) => createElement('section', null, children),
  Heading: ({ children }) => createElement('h2', null, children),
  Text: ({ children }) => createElement('p', null, children),
  Action: ({ label, onSelect }) => createElement('button', { onClick: onSelect }, label),
  File: ({ path, contents }) => createElement('pre', null, `${path}\n${contents}`),
  Finding: ({ code }) => createElement('li', null, code),
  List: ({ children }) => createElement('ul', null, children),
});

test('shared source inspection panel shows audit, exact source, revision actions and preview/history callbacks', () => {
  const output = renderToStaticMarkup(
    createElement(Panel, {
      title: 'Review skill',
      ref: 'a1',
      files: [{ path: 'SKILL.md', contents: '# Review' }],
      audit: { complete: false, findings: [{ code: 'missing-entry' }] },
      revisions: [{ ref: 'a1', message: 'initial' }],
      onRevisionSelect() {},
      onBack() {},
    }),
  );
  assert.ok(output.includes('SKILL.md'));
  assert.ok(output.includes('Audit incomplete'));
  assert.ok(output.includes('missing-entry'));
  assert.ok(output.includes('a1 · initial'));
  assert.ok(output.includes('Back'));
});
