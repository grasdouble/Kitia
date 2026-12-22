import assert from 'node:assert/strict';
import test from 'node:test';

import { JSDOM } from 'jsdom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';

import { createInstallationFlow, renderCatalogInstallationAction, renderInstallationReview } from '../index.js';

const review = {
  operation: 'update',
  resource: { kind: 'agent', id: 'reviewer', catalog: 'team', sourceRepository: 'example/team', sourceRef: 'commit-1' },
  scope: 'project',
  paths: ['.github/agents/reviewer.agent.md'],
};

test('Web review shows the same ordered facts and clicking Update confirms', async () => {
  const html = renderToStaticMarkup(
    renderInstallationReview({ ...review, phase: 'ready', onConfirm: () => {}, onCancel: () => {} }),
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

  const dom = new JSDOM('<div id="root"></div>');
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  const previousActEnvironment = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let confirmed = 0;
  let root;
  try {
    root = createRoot(dom.window.document.getElementById('root'));
    await act(async () => {
      root.render(
        renderInstallationReview({ ...review, phase: 'ready', onConfirm: () => confirmed++, onCancel: () => {} }),
      );
    });
    await act(async () => {
      dom.window.document.querySelector('button').click();
    });
    assert.equal(confirmed, 1);
    await act(async () => root.unmount());
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousActEnvironment === undefined) delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    else globalThis.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
    dom.window.close();
  }
});

test('mounted Web native retry re-reviews and reapplies only failed client scopes', async () => {
  const calls = [];
  let applied = 0;
  let reviewedTargets;
  const resource = {
    catalog: 'team',
    kind: 'plugin',
    id: 'review@team',
    client: 'claude',
    sourceRepository: 'example/team',
    sourceRef: 'a'.repeat(40),
    path: 'plugins/review',
    entry: 'plugin.json',
  };
  const fetcher = async (_url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    if (body.phase === 'apply') {
      applied += 1;
      const outcomes =
        applied === 1
          ? [
              { client: 'claude', scope: 'project', ok: false, error: 'client policy denied' },
              { client: 'claude', scope: 'user', ok: true },
            ]
          : [{ client: 'claude', scope: 'project', ok: true }];
      return Response.json({ result: outcomes });
    }
    reviewedTargets = body.targets;
    return Response.json({
      token: `review-${calls.length}`,
      operation: body.operation,
      resource,
      scope: body.targets.map(({ scope }) => scope).join(', '),
      paths: [],
      audit: { complete: false, findings: [] },
    });
  };
  const dom = new JSDOM('<div id="root"></div>');
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  const previousActEnvironment = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let root;
  try {
    root = createRoot(dom.window.document.getElementById('root'));
    await act(async () => {
      root.render(
        renderCatalogInstallationAction({
          request: {
            operation: 'install',
            resourceId: 'plugin-resource',
            resourceKind: 'plugin',
            resource,
            targets: [
              { client: 'claude', scope: 'project' },
              { client: 'claude', scope: 'user' },
            ],
            scope: 'project, user',
          },
          fetcher,
        }),
      );
    });
    let confirm;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      confirm = [...dom.window.document.querySelectorAll('button')].find(
        ({ textContent }) => textContent === 'Install',
      );
      if (confirm) break;
      await act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
    }
    assert.ok(confirm);
    await act(async () => confirm.click());
    let retry;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      retry = [...dom.window.document.querySelectorAll('button')].find(
        ({ textContent }) => textContent === 'Retry reviewed operation',
      );
      if (retry) break;
      await act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
    }
    assert.ok(retry);
    assert.match(dom.window.document.body.textContent, /claude user: Complete/);
    assert.match(dom.window.document.body.textContent, /client policy denied/);
    await act(async () => retry.click());
    for (let attempt = 0; attempt < 20; attempt += 1) {
      confirm = [...dom.window.document.querySelectorAll('button')].find(
        ({ textContent }) => textContent === 'Install',
      );
      if (confirm) break;
      await act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
    }
    assert.ok(confirm);
    assert.deepEqual(reviewedTargets, [{ client: 'claude', scope: 'project' }]);
    assert.match(dom.window.document.body.textContent, /Scope: project/);
    await act(async () => confirm.click());
    let done;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      done = [...dom.window.document.querySelectorAll('button')].find(({ textContent }) => textContent === 'Done');
      if (done) break;
      await act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
    }
    assert.ok(done);
    assert.deepEqual(
      calls.filter(({ phase }) => phase === 'apply').map(({ token }) => token),
      ['review-1', 'review-3'],
    );
    await act(async () => root.unmount());
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousActEnvironment === undefined) delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    else globalThis.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
    dom.window.close();
  }
});

test('mounted Web catalog action reviews and applies through the same-origin lifecycle API', async () => {
  const calls = [];
  const resource = {
    catalog: 'team',
    kind: 'agent',
    id: 'reviewer',
    sourceRepository: 'example/team',
    sourceRef: 'pinned',
    path: 'agents/reviewer',
    entry: 'reviewer.agent.md',
  };
  const fetcher = async (_url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    return body.phase === 'apply'
      ? Response.json({ result: { installed: ['.agents/agents/reviewer/reviewer.agent.md'] } })
      : Response.json({
          token: 'review-token',
          operation: body.operation,
          resource,
          scope: body.scope,
          paths: ['.agents/agents/reviewer/reviewer.agent.md'],
          audit: { complete: true, findings: [] },
        });
  };
  const dom = new JSDOM('<div id="root"></div>');
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  const previousActEnvironment = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let root;
  try {
    root = createRoot(dom.window.document.getElementById('root'));
    await act(async () => {
      root.render(
        renderCatalogInstallationAction({
          request: {
            operation: 'install',
            resourceId: 'resource-1',
            resourceKind: 'agent',
            resource,
            scope: 'project',
          },
          fetcher,
        }),
      );
    });
    let install;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      install = [...dom.window.document.querySelectorAll('button')].find(
        ({ textContent }) => textContent === 'Install',
      );
      if (install) break;
      await act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
    }
    assert.ok(install, 'review should show the Install confirmation action');
    assert.match(dom.window.document.body.textContent, /example\/team@pinned/);
    await act(async () => install.click());
    let done;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      done = [...dom.window.document.querySelectorAll('button')].find(({ textContent }) => textContent === 'Done');
      if (done) break;
      await act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
    }
    assert.ok(done, 'successful apply should show the Done action');
    assert.deepEqual(
      calls.map(({ phase, token, consent }) => [phase ?? 'review', token, consent]),
      [
        ['review', undefined, undefined],
        ['apply', 'review-token', true],
      ],
    );
    await act(async () => root.unmount());
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousActEnvironment === undefined) delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    else globalThis.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
    dom.window.close();
  }
});

test('mounted Web flow sends review token through panel confirmation callback', async () => {
  const calls = [];
  const fetcher = async (_url, init) => {
    const body = JSON.parse(init.body);
    calls.push([init.method, body]);
    if (init.method === 'DELETE') return Response.json({ cancelled: true });
    return body.phase === 'apply'
      ? Response.json({ result: { installed: true } })
      : Response.json({ ...review, token: 'private-token' });
  };
  const flow = createInstallationFlow({
    request: { operation: 'install', resourceId: 'resource-1', resourceKind: 'agent', scope: 'project' },
    fetcher,
  });
  const dom = new JSDOM('<div id="root"></div>');
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  const previousActEnvironment = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let root;
  try {
    root = createRoot(dom.window.document.getElementById('root'));
    const props = await flow.review();
    await act(async () => root.render(renderInstallationReview(props)));
    await act(async () => dom.window.document.querySelector('button').click());
    assert.equal(calls[1][1].token, 'private-token');
    assert.equal(calls[1][1].consent, true);
    await act(async () => root.unmount());
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousActEnvironment === undefined) delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    else globalThis.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
    dom.window.close();
  }
});
test('Web stale failure keeps the changed-file notice and exposes retry and cancel button interactions', async () => {
  const html = renderToStaticMarkup(
    renderInstallationReview({
      ...review,
      phase: 'failed',
      recoverable: true,
      message: 'File changed; bytes preserved.',
      outcomes: [{ client: 'copilot', scope: 'user', ok: false, error: 'approval denied' }],
      onRetry: () => {},
      onCancel: () => {},
    }),
  );
  assert.match(html, /role="alert"/);
  assert.match(html, /File changed; bytes preserved/);
  assert.match(html, /Retry reviewed operation/);
  assert.match(html, /copilot user: approval denied/);
  assert.match(html, /Cancel/);

  const dom = new JSDOM('<div id="root"></div>');
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  const previousActEnvironment = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let retried = 0;
  let cancelled = 0;
  let root;
  try {
    root = createRoot(dom.window.document.getElementById('root'));
    await act(async () => {
      root.render(
        renderInstallationReview({
          ...review,
          phase: 'failed',
          recoverable: true,
          onRetry: () => retried++,
          onCancel: () => cancelled++,
        }),
      );
    });
    const [retry, cancel] = dom.window.document.querySelectorAll('button');
    await act(async () => retry.click());
    await act(async () => cancel.click());
    assert.equal(retried, 1);
    assert.equal(cancelled, 1);
    await act(async () => root.unmount());
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousActEnvironment === undefined) delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    else globalThis.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
    dom.window.close();
  }
});
