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
  Search: ({ value, onChange }) =>
    createElement('label', null, 'Search files', createElement('input', { value, onChange })),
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
  assert.ok(output.includes('Search files'));
  assert.ok(output.includes('1 | # Review'));
  assert.ok(output.includes('Audit incomplete'));
  assert.ok(output.includes('missing-entry'));
  assert.ok(output.includes('a1 · initial'));
  assert.ok(output.includes('Back'));
});
test('shared source inspection panel reports an unavailable audit instead of treating it as clean', () => {
  let output;
  assert.doesNotThrow(() => {
    output = renderToStaticMarkup(
      createElement(Panel, {
        title: 'Review skill',
        ref: 'a1',
        files: [{ path: 'SKILL.md', contents: '# Review' }],
        audit: null,
        revisions: [],
        onRevisionSelect() {},
        onBack() {},
      }),
    );
  }, 'an unavailable audit must render its explicit report state');
  assert.match(output, /Audit report unavailable; no result was returned\./);
});
test('shared installed inspection searches the local file tree and shows numbered selected source', () => {
  const output = renderToStaticMarkup(
    createElement(Panel, {
      title: 'Inspect installed skill',
      scope: 'project',
      fileSearch: 'README',
      selectedFile: 'skills/review/README.md',
      files: [
        { path: 'skills/review/README.md', contents: 'Companion text\nSecond line' },
        { path: 'skills/review/SKILL.md', contents: '# Review' },
      ],
      audit: { complete: true, findings: [] },
      revisions: [],
      onFileSelect() {},
      onFileSearchChange() {},
      onRevisionSelect() {},
      onBack() {},
    }),
  );
  assert.match(output, /Search files/);
  assert.match(output, /Scope: Project/);
  assert.match(output, /skills\/review\/README\.md/);
  assert.doesNotMatch(output, /skills\/review\/SKILL\.md/);
  assert.match(output, /1 \| Companion text/);
  assert.match(output, /2 \| Second line/);
});
