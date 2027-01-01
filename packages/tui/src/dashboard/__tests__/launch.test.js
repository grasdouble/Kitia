import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

import { cursorReports, keysCount } from '../../__tests__/cursor-reports.js';
import { fakeClients } from '../../__tests__/fake-clients.js';
import { quiet, stillTitle } from '../../__tests__/quiet.js';
import { waitForOutput } from '../../__tests__/wait-for-output.js';

const previousCi = process.env.CI;
delete process.env.CI;
const { runDashboard } = await import('../launch.js');
if (previousCi !== undefined) process.env.CI = previousCi;

async function waitForChange(io, pattern, start = io.output().length) {
  const deadline = performance.now() + 10_000;
  let output = io.output();
  while (!pattern.test(output.slice(start)) && performance.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
    output = io.output();
  }
  assert.match(output.slice(start), pattern);
  return output;
}

const lastFrame = (io) => io.output().slice(io.output().lastIndexOf('\x1b[?2026h'));

// The terminal holds a lone Escape for a moment, so a key sent before the dialog has closed is lost.
async function waitForClosed(io, dialog) {
  const deadline = performance.now() + 10_000;
  while (dialog.test(lastFrame(io)) && performance.now() < deadline) await delay(10);
  assert.doesNotMatch(lastFrame(io), dialog);
}

async function sendKey(io, key) {
  // Ink paints before React's passive input subscriptions settle.
  await quiet(() => io.output().split('\x1b[?2026h').length);
  await keysCount(io);
  io.stdin.write(key);
}

function terminal() {
  const stdin = new PassThrough();
  stdin.isTTY = true;
  stdin.setRawMode = () => {};
  let rendered = '';
  const chunks = [];
  const stdout = new Writable({
    write(chunk, _encoding, callback) {
      rendered += chunk.toString();
      chunks.push(chunk.toString());
      for (const report of cursorReports(chunk.toString())) stdin.write(report);
      callback();
    },
  });
  stdout.columns = 140;
  stdout.rows = 50;
  stdout.isTTY = true;
  const stderr = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  return { stdin, stdout, stderr, chunks, unanswered: 0, output: () => rendered };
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
    env: { ...(await fakeClients(t, {})), KITIA_CONFIG_DIR: config },
    version: '1.0.0',
    titleInterval: stillTitle,
    fetch: async () => ({
      ok: true,
      async json() {
        return { version: '1.0.0' };
      },
    }),
  });
  return { ...io, project, user, completion };
}

// Ctrl+C closes an open dialog first, then leaves.
async function stopDashboard(io, completion) {
  let done = false;
  void completion.finally(() => (done = true));
  while (!done) {
    io.stdin.write('\x03');
    await delay(60);
  }
}

test('real dashboard host guides a first run and navigates to Catalogs', async (t) => {
  const io = await dashboardFixture(t, { firstRun: true });
  try {
    await waitForOutput(io, /1\/3 · CATALOG/);
    assert.match(io.output(), /Your installed resources live here/);
    await sendKey(io, '\x1b');
    await waitForClosed(io, /1\/3 · CATALOG/);
    let transition = io.output().length;
    await sendKey(io, 'm');
    await waitForChange(io, /Manage Marketplace/, transition);
    transition = io.output().length;
    await sendKey(io, 'i');
    await waitForChange(io, /INSTALLED RESOURCES/, transition);
    await sendKey(io, 'g');
    await waitForChange(io, /CONNECTED CATALOGS/);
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
    await waitForOutput(io, /›  reviewer +agent +Unmanaged/);
    const projectScopeStart = io.output().length;
    await sendKey(io, '2');
    await waitForChange(io, /›  reviewer +agent +Unmanaged/, projectScopeStart);
    // Shift+Tab reaches the actions from the list, and the left arrow the last of them: Contribute.
    await sendKey(io, '\x1b[Z');
    await sendKey(io, '\x1b[D');
    await sendKey(io, '\r');
    await waitForOutput(io, /Choose what to publish/);
    assert.match(io.output(), /PROJECT · agent · reviewer/);
    const returnToInventory = io.output().length;
    await sendKey(io, '\x1b');
    await waitForChange(io, /Remove/, returnToInventory);
    await sendKey(io, '\x1b[3~');
    await waitForOutput(io, /CONFIRM REMOVE/);
    assert.match(io.output(), /Remove unmanaged agent:reviewer\?/);
    // The question only comes once the files are reviewed, so any later change is one of an already reviewed file.
    const changedContents = 'Changed after review' + String.fromCharCode(10);
    await writeFile(projectFile, changedContents);
    const finalConfirmationStart = io.output().length;
    await sendKey(io, 'y');
    await waitForChange(io, /CONFIRM PERMANENT REMOVAL/, finalConfirmationStart);
    const staleReviewStart = io.output().length;
    await sendKey(io, 'y');
    await waitForChange(io, /changed since review/i, staleReviewStart);
    await waitForChange(io, /REMOVE-UNMANAGED FAILED/, staleReviewStart);
    assert.equal(await readFile(projectFile, 'utf8'), changedContents);
    assert.equal(await readFile(userFile, 'utf8'), 'User reviewer' + String.fromCharCode(10));
    await stopDashboard(io, io.completion);
    assert.equal(await io.completion, 0);
  } finally {
    if (io.stdin.readable) await stopDashboard(io, io.completion);
  }
});
