import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

import { waitForOutput } from '../../__tests__/wait-for-output.js';

const previousCi = process.env.CI;
delete process.env.CI;
const { runDashboard } = await import('../launch.js');
if (previousCi !== undefined) process.env.CI = previousCi;

async function waitForChange(io, pattern, start = io.output().length) {
  const deadline = performance.now() + 2_000;
  let output = io.output();
  while (!pattern.test(output.slice(start)) && performance.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
    output = io.output();
  }
  assert.match(output.slice(start), pattern);
  return output;
}

async function sendKey(io, key) {
  // Ink paints before React's passive input subscriptions settle.
  await delay(35);
  io.stdin.write(key);
}

function terminal() {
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
  stdout.columns = 100;
  stdout.rows = 30;
  stdout.isTTY = true;
  const stderr = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  return { stdin, stdout, stderr, output: () => rendered };
}

async function dashboardFixture(t, { firstRun = false, projectAgent, userAgent } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'kitia-tui-dashboard-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const project = join(root, 'project');
  const user = join(root, 'user');
  const config = join(root, 'config');
  await Promise.all([mkdir(project, { recursive: true }), mkdir(user, { recursive: true }), mkdir(config)]);
  if (!firstRun) await writeFile(join(config, 'onboarding-complete'), '1\n');
  for (const [directory, contents] of [
    [project, projectAgent],
    [user, userAgent],
  ]) {
    if (contents === undefined) continue;
    const agents = join(directory, '.claude', 'agents');
    await mkdir(agents, { recursive: true });
    await writeFile(join(agents, 'reviewer.md'), contents);
  }
  const io = terminal();
  const completion = runDashboard({
    ...io,
    project,
    user,
    env: { KITIA_CONFIG_DIR: config },
    version: '1.0.0',
    fetch: async () => ({
      ok: true,
      async json() {
        return { version: '1.0.0' };
      },
    }),
  });
  return { ...io, project, user, completion };
}

async function stopDashboard(io, completion) {
  io.stdin.write('\x1B');
  await new Promise((resolve) => setImmediate(resolve));
  io.stdin.write('q');
  await new Promise((resolve) => setImmediate(resolve));
  io.stdin.write('q');
  await completion;
}

test('real dashboard host guides a first run and navigates to Catalogs', async (t) => {
  const io = await dashboardFixture(t, { firstRun: true });
  try {
    await waitForOutput(io, /Getting started · 1 of 3/);
    assert.match(io.output(), /Inspect project and user installations/);
    let transition = io.output().length;
    await sendKey(io, 'q');
    await waitForChange(io, /Inventory/, transition);
    transition = io.output().length;
    await sendKey(io, 'm');
    await waitForChange(io, new RegExp(String.fromCharCode(10) + 'Marketplace' + String.fromCharCode(10)), transition);
    transition = io.output().length;
    await sendKey(io, 'b');
    await waitForChange(io, /Inventory/, transition);
    await sendKey(io, 'g');
    await waitForChange(io, /Catalogs/);
    assert.match(io.output(), /Manage Catalog/);
    await sendKey(io, 'q');
    assert.equal(await io.completion, 0);
  } finally {
    if (io.stdin.readable) await stopDashboard(io, io.completion);
  }
});

test('real dashboard scopes removal review to Project and rejects a changed target', async (t) => {
  const io = await dashboardFixture(t, {
    projectAgent: 'Project reviewer\n',
    userAgent: 'User reviewer\n',
  });
  const projectFile = join(io.project, '.claude', 'agents', 'reviewer.md');
  const userFile = join(io.user, '.claude', 'agents', 'reviewer.md');
  try {
    await waitForOutput(io, /Scope: User/);
    const projectScopeStart = io.output().length;
    await sendKey(io, '2');
    await waitForChange(io, /Scope: Project[^\n]*\n[^\n]*reviewer · agent · unmanaged/, projectScopeStart);
    await sendKey(io, 'c');
    await waitForOutput(io, /Select contribution · Tab next/);
    assert.match(io.output(), /Scope: < project >/);
    const returnToInventory = io.output().length;
    await sendKey(io, '\x1b');
    await waitForChange(io, /Remove unmanaged/, returnToInventory);
    await sendKey(io, 'd');
    await waitForOutput(io, /Continue to final confirmation/);
    assert.match(io.output(), /reviewer · project/);
    assert.match(io.output(), /Remove unmanaged artifact/);
    assert.match(io.output(), /\.claude\/agents\/reviewer\.md/);
    const finalConfirmationStart = io.output().length;
    await sendKey(io, 'y');
    await waitForChange(io, /Permanently remove/, finalConfirmationStart);
    const changedContents = 'Changed after review' + String.fromCharCode(10);
    await writeFile(projectFile, changedContents);
    const staleReviewStart = io.output().length;
    await sendKey(io, 'y');
    await waitForChange(io, /changed since review/i, staleReviewStart);
    assert.equal(await readFile(projectFile, 'utf8'), changedContents);
    assert.equal(await readFile(userFile, 'utf8'), 'User reviewer' + String.fromCharCode(10));
    await stopDashboard(io, io.completion);
    assert.equal(await io.completion, 0);
  } finally {
    if (io.stdin.readable) await stopDashboard(io, io.completion);
  }
});
