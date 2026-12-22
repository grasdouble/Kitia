import assert from 'node:assert/strict';
import test from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { createInstallationReview } from '../index.js';

const Review = createInstallationReview({
  Section: 'section',
  Heading: 'h1',
  Detail: ({ label, value }) => createElement('p', null, `${label}: ${value}`),
  List: ({ label, children }) => createElement('ul', { 'aria-label': label }, children),
  File: ({ path }) => createElement('li', null, path),
  Finding: ({ finding }) => createElement('li', null, `${finding.path}:${finding.line} ${finding.message}`),
  Outcome: ({ outcome }) =>
    createElement(
      'li',
      null,
      `${outcome.client} ${outcome.effectiveScope ?? outcome.scope}: ${outcome.ok ? 'Complete' : outcome.error.message}`,
    ),
  Notice: ({ role, children }) => createElement('p', { role }, children),
  Actions: ({ children }) => createElement('nav', null, children),
  Action: ({ label }) => createElement('button', null, label),
  State: ({ phase }) => createElement('p', null, `State: ${phase}`),
});

const reviewed = {
  operation: 'update',
  resource: { kind: 'agent', id: 'reviewer', catalog: 'team', sourceRepository: 'example/team', sourceRef: 'commit-1' },
  scope: 'project',
  paths: ['.github/agents/reviewer.agent.md'],
};

test('shared review keeps source, scope, files, state, and actions in the same order', () => {
  const html = renderToStaticMarkup(
    createElement(Review, { ...reviewed, phase: 'ready', onConfirm: () => {}, onCancel: () => {} }),
  );
  const ordered = [
    'Review Update agent: reviewer',
    'Catalog: team',
    'Source: example/team@commit-1',
    'Scope: project',
    '.github/agents/reviewer.agent.md',
  ];
  assert.ok(ordered.every((text, index) => index === 0 || html.indexOf(ordered[index - 1]) < html.indexOf(text)));
  assert.ok(html.lastIndexOf('>Update</button>') > html.indexOf('.github/agents/reviewer.agent.md'));
  assert.ok(html.indexOf('>Cancel</button>') > html.lastIndexOf('>Update</button>'));
  assert.match(html, /aria-labelledby=/);
});

test('shared review presents stale failure and only offers retry for recoverable conflict', () => {
  const html = renderToStaticMarkup(
    createElement(Review, {
      ...reviewed,
      phase: 'failed',
      recoverable: true,
      message: 'File changed since review; the changed bytes were preserved.',
      onRetry: () => {},
      onCancel: () => {},
    }),
  );
  assert.match(html, /role="alert"/);
  assert.match(html, /changed bytes were preserved/);
  assert.match(html, /Retry reviewed operation/);
});
test('shared native review shows the exact client and selected upstream pin', () => {
  const html = renderToStaticMarkup(
    createElement(Review, {
      operation: 'uninstall',
      resource: {
        kind: 'plugin',
        id: 'toolkit',
        catalog: 'team',
        sourceRepository: 'example/team',
        sourceRef: 'catalog-pin',
        client: 'copilot',
      },
      client: 'copilot',
      sourceRef: 'selected-pin',
      scope: 'project',
      paths: ['.github/copilot/settings.json'],
      audit: {
        complete: true,
        findings: [{ path: 'plugins/toolkit/plugin.json', line: 1, message: 'Declares a hook.' }],
      },
      outcomes: [{ client: 'copilot', effectiveScope: 'client-wide', ok: false, error: new Error('policy denied') }],
      phase: 'ready',
      onConfirm: () => {},
      onCancel: () => {},
    }),
  );

  assert.match(html, /Review Remove plugin: toolkit/);
  assert.ok(html.includes('Source: example/team@selected-pin'));
  assert.ok(html.includes('Client: copilot'));
  assert.ok(html.includes('>Remove</button>'));
  assert.ok(html.includes('Audit coverage: Complete'));
  assert.ok(html.includes('plugins/toolkit/plugin.json:1 Declares a hook.'));
  assert.ok(html.includes('copilot client-wide: policy denied'));
});
test('shared installation review IDs stay unique across simultaneous panels', () => {
  const panel = (id) =>
    createElement(Review, {
      ...reviewed,
      resource: { ...reviewed.resource, id },
      phase: 'ready',
      onConfirm: () => {},
      onCancel: () => {},
    });
  const html = renderToStaticMarkup(createElement('main', null, panel('first'), panel('second')));
  const labels = [...html.matchAll(/aria-labelledby="([^"]+)"/g)].map(([, id]) => id);

  assert.equal(labels.length, 2);
  assert.equal(new Set(labels).size, 2);
  for (const id of labels) assert.match(html, new RegExp(`<h1 id="${id}">`));
});
