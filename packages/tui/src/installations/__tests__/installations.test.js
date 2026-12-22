import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';

import { createStandaloneInstallations } from '@grasdouble/kitia-node-adapters/installations';
import { render } from 'ink';

import {
  createNativePluginInstallationAction,
  renderCatalogInstallationAction,
  renderInstallationReview,
} from '../index.js';

function renderReview(props) {
  const stdin = new PassThrough();
  stdin.isTTY = true;
  stdin.setRawMode = () => {};
  let rendered = '';
  const stdout = new Writable({
    write(chunk, _encoding, callback) {
      rendered += chunk.toString();
      callback();
    },
  });
  const stderr = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  const io = render(renderInstallationReview(props), {
    stdout,
    stdin,
    stderr,
    interactive: true,
    patchConsole: false,
    exitOnCtrlC: false,
  });
  return { io, stdin, output: () => rendered };
}

async function waitForOutput(ui, pattern) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (pattern.test(ui.output())) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.match(ui.output(), pattern);
}

async function waitForReviewCount(getCount, expected) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (getCount() === expected) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(getCount(), expected);
  await new Promise((resolve) => setTimeout(resolve, 10));
}

async function waitForFreshReady(ui) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const output = ui.output();
    const reviewStart = output.lastIndexOf('Preparing review');
    if (reviewStart >= 0 && output.indexOf('[Install]', reviewStart) > reviewStart) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.fail('Fresh installation review did not become ready.');
}

function renderAction(lifecycle, request) {
  const stdin = new PassThrough();
  stdin.isTTY = true;
  stdin.setRawMode = () => {};
  let rendered = '';
  const stdout = new Writable({
    write(chunk, _encoding, callback) {
      rendered += chunk.toString();
      callback();
    },
  });
  const stderr = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  const io = render(renderCatalogInstallationAction({ lifecycle, request }), {
    stdout,
    stdin,
    stderr,
    interactive: true,
    patchConsole: false,
    exitOnCtrlC: false,
  });
  return { io, stdin, output: () => rendered };
}

const review = {
  operation: 'update',
  resource: { kind: 'agent', id: 'reviewer', catalog: 'team', sourceRepository: 'example/team', sourceRef: 'commit-1' },
  scope: 'project',
  paths: ['.github/agents/reviewer.agent.md'],
  phase: 'ready',
};

test('TUI review shows source and target before Enter confirms and Escape cancels', async () => {
  let confirmed = 0;
  let cancelled = 0;
  const ui = renderReview({ ...review, onConfirm: () => confirmed++, onCancel: () => cancelled++ });

  await new Promise((resolve) => setImmediate(resolve));
  assert.match(ui.output(), /example\/team@commit-1/);
  assert.match(ui.output(), /\.github\/agents\/reviewer\.agent\.md/);
  assert.ok(ui.output().includes('Cancel (q/Esc)'));
  ui.stdin.write('\r');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(confirmed, 1);
  ui.stdin.write('q');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(cancelled, 1);
  ui.io.unmount();
});

test('mounted catalog action installs after review and refreshes a stale conflict before retry', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-tui-install-'));
  const source = {
    async inspect(resource, ref) {
      return {
        ref,
        files: [
          {
            path: `${resource.path}/${resource.entry}`,
            contents: `installed ${resource.id}\n`,
          },
        ],
        audit: { complete: true, findings: [] },
      };
    },
  };
  const native = createStandaloneInstallations({ source });
  let reviews = 0;
  let applications = 0;
  const lifecycle = {
    async review(request) {
      reviews += 1;
      return native.review(request);
    },
    async applyReview(reviewed) {
      applications += 1;
      return native.applyReview(reviewed);
    },
  };
  const resource = {
    catalog: 'Team',
    kind: 'agent',
    id: 'reviewer',
    sourceRepository: 'example/team',
    sourceRef: 'ref-one',
    path: 'agents/reviewer',
    entry: 'reviewer.md',
  };

  try {
    const installedTarget = join(root, '.agents', 'agents', 'reviewer', 'reviewer.md');
    const first = renderAction(lifecycle, {
      operation: 'install',
      root,
      resource,
      scope: 'project',
    });
    await waitForOutput(first, /\[Install\]/);
    assert.match(first.output(), /example\/team@ref-one/);
    first.stdin.write('\r');
    await waitForOutput(first, /Operation completed/);
    assert.equal(await readFile(installedTarget, 'utf8'), 'installed reviewer\n');
    assert.match(first.output(), /Operation completed/);
    first.io.unmount();

    const changedResource = { ...resource, id: 'changed', path: 'agents/changed' };
    const changedTarget = join(root, '.agents', 'agents', 'changed', 'reviewer.md');
    const second = renderAction(lifecycle, {
      operation: 'install',
      root,
      resource: changedResource,
      scope: 'project',
    });
    await waitForOutput(second, /\[Install\]/);
    await mkdir(join(root, '.agents', 'agents', 'changed'), { recursive: true });
    await writeFile(changedTarget, 'user changed bytes\n');
    second.stdin.write('\r');
    await waitForOutput(second, /changed since review/);
    assert.match(second.output(), /changed since review/);
    assert.equal(applications, 2);
    await waitForOutput(second, /Retry reviewed operation/);
    second.stdin.write('\r');
    await waitForReviewCount(() => reviews, 3);
    await waitForFreshReady(second);
    assert.equal(reviews, 3);
    assert.match(second.output(), /Review Install agent: changed/);
    second.stdin.write('\r');
    await waitForReviewCount(() => applications, 3);
    await waitForOutput(second, /changed since review/);
    assert.equal(await readFile(changedTarget, 'utf8'), 'user changed bytes\n');
    assert.equal(applications, 3);
    second.io.unmount();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('TUI native retry reviews and reapplies only failed client scopes', async () => {
  const calls = [];
  let projectAttempts = 0;
  let reviews = 0;
  const resource = {
    catalog: 'trusted',
    kind: 'plugin',
    id: 'review@team',
    client: 'claude',
    sourceRepository: 'https://github.com/acme/plugins',
    sourceRef: 'a'.repeat(40),
    path: 'plugins/review',
    entry: 'plugin.json',
  };
  const lifecycle = createNativePluginInstallationAction({
    sourceInspection: {
      async inspect(_resource, ref) {
        reviews += 1;
        return { ref, files: [], audit: { complete: false, findings: [] } };
      },
    },
    marketplaceClients: {
      claude: {
        async installPlugin(_id, scope) {
          calls.push(scope);
          if (scope === 'project' && projectAttempts++ === 0) throw new Error('client policy denied');
        },
      },
    },
  });
  const ui = renderAction(lifecycle, {
    operation: 'install',
    resource,
    targets: [
      { client: 'claude', scope: 'project' },
      { client: 'claude', scope: 'user' },
    ],
    scope: 'project, user',
  });

  await waitForOutput(ui, /\[Install\]/);
  ui.stdin.write('\r');
  await waitForOutput(ui, /client policy denied/);
  assert.match(ui.output(), /claude user: Complete/);
  assert.match(ui.output(), /Retry reviewed operation/);
  ui.stdin.write('\r');
  await waitForReviewCount(() => reviews, 2);
  await waitForFreshReady(ui);
  assert.match(ui.output(), /Scope: project/);
  ui.stdin.write('\r');
  await waitForOutput(ui, /Operation completed/);
  assert.deepEqual(calls, ['project', 'user', 'project']);
  ui.io.unmount();
});

test('TUI catalog action blocks installation when mandatory audit is incomplete', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-tui-audit-'));
  const resource = {
    catalog: 'trusted',
    kind: 'skill',
    id: 'unsafe',
    sourceRepository: 'example/team',
    sourceRef: 'ref-one',
    path: 'skills/unsafe',
    entry: 'SKILL.md',
  };
  const lifecycle = createStandaloneInstallations({
    source: {
      async inspect(_resource, ref) {
        return {
          ref,
          files: [{ path: 'skills/unsafe/SKILL.md', contents: 'unsafe' }],
          audit: { complete: false, findings: [{ path: 'skills/unsafe/SKILL.md', line: 1, message: 'blocked' }] },
        };
      },
    },
  });
  const ui = renderAction(lifecycle, {
    operation: 'install',
    root,
    resource,
    scope: 'project',
    audit: false,
  });
  try {
    await waitForOutput(ui, /\[Install\]/);
    assert.match(ui.output(), /blocked/);
    ui.stdin.write('\r');
    await waitForOutput(ui, /audit blocks/);
    assert.match(ui.output(), /Close/);
    assert.doesNotMatch(ui.output(), /Retry reviewed operation/);
    await assert.rejects(readFile(join(root, '.agents/skills/unsafe/SKILL.md')), { code: 'ENOENT' });
  } finally {
    ui.io.unmount();
    await rm(root, { recursive: true, force: true });
  }
});

test('mounted native catalog action reviews, confirms, and installs through the selected client', async () => {
  const calls = [];
  const resource = {
    catalog: 'trusted',
    kind: 'plugin',
    id: 'review@team',
    client: 'claude',
    sourceRepository: 'https://github.com/acme/plugins',
    sourceRef: 'a'.repeat(40),
    path: 'plugins/review',
    entry: 'plugin.json',
  };
  const sourceInspection = {
    async inspect(selected, ref) {
      assert.equal(selected, resource);
      return {
        ref,
        files: [{ path: 'plugins/review/plugin.json', contents: '{}' }],
        audit: {
          complete: false,
          findings: [{ path: 'plugins/review/plugin.json', line: 1, message: 'policy signal' }],
        },
      };
    },
  };
  const marketplaceClients = {
    claude: {
      async installPlugin(id, scope, repository) {
        calls.push([id, scope, repository]);
        return 'installed';
      },
    },
  };
  const lifecycle = createNativePluginInstallationAction({ sourceInspection, marketplaceClients });
  const ui = renderAction(lifecycle, {
    operation: 'install',
    resource,
    targets: [{ client: 'claude', scope: 'user' }],
    scope: 'user',
  });

  await waitForOutput(ui, /\[Install\]/);
  assert.match(ui.output(), /Audit findings/);
  assert.match(ui.output(), /policy signal/);
  ui.stdin.write('\r');
  await waitForOutput(ui, /Operation completed/);
  assert.deepEqual(calls, [['review@team', 'user', 'https://github.com/acme/plugins']]);
  assert.match(ui.output(), /claude user: Complete/);
  ui.io.unmount();
});

test('TUI failed review exposes retry through Enter and its failure text', async () => {
  let retried = 0;
  const ui = renderReview({
    ...review,
    phase: 'failed',
    recoverable: true,
    message: 'File changed; bytes preserved.',
    outcomes: [{ client: 'copilot', scope: 'user', ok: false, error: new Error('approval denied') }],
    onRetry: () => retried++,
  });

  await new Promise((resolve) => setImmediate(resolve));
  assert.match(ui.output(), /File changed; bytes preserved/);
  assert.match(ui.output(), /Retry reviewed operation/);
  assert.match(ui.output(), /copilot user: approval denied/);
  ui.stdin.write('\r');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(retried, 1);
  ui.io.unmount();
});
