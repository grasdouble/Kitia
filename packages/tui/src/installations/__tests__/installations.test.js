import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';

import { createStandaloneInstallations } from '@grasdouble/kitia-node-adapters/installations';
import { render } from 'ink';

import { waitForOutput } from '../../__tests__/wait-for-output.js';
import { renderCatalogInstallationAction, renderInstallationReview } from '../index.js';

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

async function waitForReviewCount(getCount, expected) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (getCount() === expected) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(getCount(), expected);
  await new Promise((resolve) => setTimeout(resolve, 10));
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
    sourceRef: '1'.repeat(40),
    path: 'agents/reviewer',
    entry: 'reviewer.md',
    destinations: ['copilot'],
  };

  try {
    const installedTarget = join(root, '.github', 'agents', 'reviewer.agent.md');
    const first = renderAction(lifecycle, {
      operation: 'install',
      root,
      resource,
      scope: 'project',
    });
    await waitForOutput(first, /\[Install\]/);
    assert.match(first.output(), /example\/team@1{7}/);
    first.stdin.write('\r');
    await waitForOutput(first, /Operation completed/);
    assert.equal(await readFile(installedTarget, 'utf8'), 'installed reviewer\n');
    assert.match(first.output(), /Operation completed/);
    first.io.unmount();

    const changedResource = { ...resource, id: 'changed', path: 'agents/changed' };
    const changedTarget = join(root, '.github', 'agents', 'changed.agent.md');
    const second = renderAction(lifecycle, {
      operation: 'install',
      root,
      resource: changedResource,
      scope: 'project',
    });
    await waitForOutput(second, /\[Install\]/);
    await mkdir(join(root, '.github', 'agents'), { recursive: true });
    await writeFile(changedTarget, 'user changed bytes\n');
    second.stdin.write('\r');
    await waitForOutput(second, /changed since review/);
    assert.match(second.output(), /changed since review/);
    assert.equal(applications, 2);
    await waitForOutput(second, /Retry reviewed operation/);
    second.stdin.write('\r');
    await waitForReviewCount(() => reviews, 3);
    await waitForOutput(second, /Installation destination already exists/);
    assert.equal(reviews, 3);
    assert.equal(await readFile(changedTarget, 'utf8'), 'user changed bytes\n');
    assert.equal(applications, 2, 'the retry must reject the occupied destination before applying');
    second.io.unmount();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('TUI catalog action blocks installation when mandatory audit is incomplete', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-tui-audit-'));
  const resource = {
    catalog: 'trusted',
    kind: 'skill',
    id: 'unsafe',
    sourceRepository: 'example/team',
    sourceRef: '1'.repeat(40),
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
