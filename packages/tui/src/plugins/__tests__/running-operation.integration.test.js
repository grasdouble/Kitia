import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

import { Box, render } from 'ink';
import { createElement as h } from 'react';

import {
  click,
  down,
  escape,
  lastFrame,
  openDashboard,
  press,
  right,
  send,
  settle,
  tab,
  waitFor,
} from '../../__tests__/dashboard-harness.js';
import { fakeClients } from '../../__tests__/fake-clients.js';
import { waitForOutput } from '../../__tests__/wait-for-output.js';
import { createTerminalPointer, PointerProvider } from '../../dashboard/pointer.js';
import { Frame } from '../../dashboard/primitives.js';
import { CatalogPluginInstall } from '../install.js';

const approval = { command: 'node configure.js', sha256: 'bf'.repeat(32) };

// Opens a Marketplace view whose client command starting with `state.hold` waits for `release`.
async function openMarketplace(t, state) {
  const PATH = await fakeClients(t, state);
  const io = await openDashboard(t, 140, 50, { env: { PATH } });
  await send(io, 'm');
  await waitFor(io, state.claude.plugins ? /› tool@acme/ : /No installed native/);
  const calls = async () => (await readFile(join(PATH, 'calls.log'), 'utf8')).split('\n');
  return {
    io,
    release: () => writeFile(join(PATH, 'release'), ''),
    // Waits until the client runs the command.
    async started(command) {
      const deadline = performance.now() + 3_000;
      while (!(await calls()).some((call) => call.includes(command)) && performance.now() < deadline) await delay(10);
      assert.ok((await calls()).some((call) => call.includes(command)));
      await settle(io);
    },
    count: async (command) => (await calls()).filter((call) => call.includes(command)).length,
  };
}

// Every way out of a page or dialog, and every action behind a number or a letter.
const everyKey = [escape, 'q', '1', '2', '3', 'i', 'm', 'a', 'g', 'r', 'f', '?', down, '\x1b[6~'];

async function tryToLeave(io) {
  for (const key of everyKey) await send(io, key);
  // From each control that Tab can reach.
  for (let stop = 0; stop < 6; stop += 1) {
    await send(io, tab);
    await send(io, right);
    await send(io, '\r');
  }
  await send(io, escape);
}

test('an install from Marketplace offers keeps its dialog until it ends, whatever is pressed or clicked', async (t) => {
  const claude = { markets: ['acme'], offers: ['tool@acme', 'other@acme'] };
  const { io, release, started, count } = await openMarketplace(t, { claude, approval, hold: 'plugin install' });
  await send(io, 'a');
  await waitFor(io, /Offer tool@acme/);
  await send(io, 'n');
  await waitFor(io, /3\. Inspect plugin/);
  await send(io, '2');
  await waitFor(io, /Confirm native plugin action/);
  await send(io, 'y');
  await started('plugin install tool@acme');
  const running = /Applying native plugin action: install tool@acme…/;
  await tryToLeave(io);
  await click(io, 'Cancel (q)');
  await click(io, 'Catalog 0');
  assert.match(lastFrame(io), /INSTALL OPTIONS/);
  assert.match(lastFrame(io), running);
  assert.equal(await count('plugin install tool@acme'), 1);

  // The approval it opens afterwards is not lost, and takes a digest typed key by key.
  await release();
  await waitFor(io, /Type this exact SHA-256 digest/);
  assert.doesNotMatch(lastFrame(io), running);
  await click(io, 'Cancel (q)');
  assert.match(lastFrame(io), /Type this exact SHA-256 digest/);
  for (const character of approval.sha256) await send(io, character);
  assert.match(lastFrame(io), new RegExp(`│ ${approval.sha256} +│`));
  await send(io, '\r');
  await waitFor(io, /install tool@acme: Complete · done/);
  assert.match(lastFrame(io), /INSTALL OPTIONS/);
  assert.equal(await count('plugin install tool@acme'), 2);
  await send(io, escape);
  assert.doesNotMatch(lastFrame(io), /INSTALL OPTIONS/);
});

test('an update from the installed plugins keeps the screen until it ends, so that its approval is asked', async (t) => {
  const claude = { markets: ['acme'], plugins: ['tool@acme', 'other@acme'] };
  const { io, release, started, count } = await openMarketplace(t, { claude, approval, hold: 'plugin update' });
  await send(io, '3');
  await waitFor(io, /Confirm native plugin action/);
  await send(io, 'y');
  await started('plugin update tool@acme');
  await tryToLeave(io);
  await click(io, 'Catalog 0');
  await click(io, 'Manage Marketplace (g)');
  assert.match(lastFrame(io), /› tool@acme/);
  assert.match(lastFrame(io), /Applying native plugin action: update tool@acme…/);
  assert.equal(await count('plugin update tool@acme'), 1);
  await release();
  await waitFor(io, /Type this exact SHA-256 digest/);
  await send(io, escape);
  await waitFor(io, /update tool@acme: Cancelled/);
  await send(io, 'g');
  await waitFor(io, /MANAGE MARKETPLACES/);
});

test('marketplace management stays until a removal ends, and then shows why it failed', async (t) => {
  const claude = { markets: ['acme', 'other'] };
  const command = 'plugin marketplace remove';
  const { io, release, started, count } = await openMarketplace(t, { claude, hold: command, fail: command });
  await send(io, 'g');
  await waitFor(io, /› acme/);
  await send(io, '2');
  await waitFor(io, /Confirm marketplace action/);
  await send(io, 'y');
  await started(`${command} acme`);
  const running = /Applying marketplace action: Remove acme \(claude\)…/;
  await tryToLeave(io);
  await click(io, 'Back to Marketplace');
  await click(io, 'Catalog 0');
  assert.match(lastFrame(io), /› acme/);
  assert.match(lastFrame(io), running);
  assert.equal(await count(command), 1);
  await release();
  await waitFor(io, /policy denied/);
  assert.doesNotMatch(lastFrame(io), running);
  await send(io, escape);
  assert.doesNotMatch(lastFrame(io), /MANAGE MARKETPLACES/);
});

test('Ctrl+C leaves the dashboard while a native command is running', async (t) => {
  const claude = { markets: ['acme'], plugins: ['tool@acme'] };
  const { io, started } = await openMarketplace(t, { claude, hold: 'plugin update' });
  await send(io, '3');
  await waitFor(io, /Confirm native plugin action/);
  await send(io, 'y');
  await started('plugin update tool@acme');
  io.stdin.write('\x03');
  assert.equal(await Promise.race([io.completion, delay(2_000, 'still open')]), 0);
});

// Mounts the install list that Add opens, over a Claude client whose installation the test settles.
function mountAdd(t) {
  const stdin = new PassThrough();
  stdin.isTTY = true;
  stdin.setRawMode = () => {};
  const chunks = [];
  const stdout = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(chunk.toString().replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, ''));
      callback();
    },
  });
  Object.assign(stdout, { columns: 140, rows: 50, isTTY: true });
  const stderr = new Writable({ write: (_chunk, _encoding, callback) => callback() });
  const installs = [];
  const closed = [];
  const claude = {
    listPlugins: async () => [],
    listMarketplaces: async () => [{ name: 'acme', source: 'acme/plugins' }],
    installPlugin() {
      const install = Promise.withResolvers();
      installs.push(install);
      return install.promise;
    },
  };
  const offer = {
    kind: 'plugin',
    id: 'tool@acme',
    name: 'tool',
    client: 'claude',
    sourceRepository: 'acme/plugins',
    sourceRef: 'a'.repeat(40),
  };
  const root = { current: null };
  const pointer = createTerminalPointer(stdin, stdout, root);
  const list = h(CatalogPluginInstall, {
    group: { name: 'tool', offers: [offer] },
    targets: [{ client: 'claude', id: 'tool@acme', scope: 'user' }],
    marketplaceClients: { claude },
    sourceInspection: { inspect: async () => ({ audit: { complete: true, findings: [] } }) },
    onBack: () => closed.push('back'),
  });
  const page = h(Box, { ref: root, flexDirection: 'column' }, h(Frame, {}, list));
  const instance = render(h(PointerProvider, { value: pointer.regions }, page), {
    stdin: pointer.input,
    stdout,
    stderr,
    interactive: true,
    patchConsole: false,
    exitOnCtrlC: false,
  });
  t.after(() => {
    instance.unmount();
    pointer.close();
  });
  const frame = () => chunks.findLast((chunk) => chunk.includes('\n')) ?? '';
  return {
    installs,
    closed,
    frame,
    see: (pattern) => waitForOutput({ output: frame }, pattern),
    async press(...keys) {
      for (const key of keys) {
        stdin.write(key);
        // Long enough for a lone Escape.
        await delay(100);
      }
    },
    async clickBack() {
      const lines = frame().split('\n');
      const row = lines.findIndex((line) => /\bBack\b/.test(line));
      stdin.write(`\x1b[<0;${lines[row].indexOf('Back') + 1};${row + 1}m`);
      await delay(100);
    },
  };
}

test('an install from Add ignores Back, Escape and its numbers until the command ends with its error', async (t) => {
  const add = mountAdd(t);
  await add.see(/4\. Install selected targets/);
  await add.press('4');
  await add.see(/Confirm native plugin action/);
  await add.press('y');
  await add.press(escape, '1', '2', '4', tab, '\r', escape);
  await add.clickBack();
  assert.equal(add.installs.length, 1);
  assert.deepEqual(add.closed, []);
  assert.match(add.frame(), /1\. \[x\] Select claude/);
  assert.match(add.frame(), /claude scope: user/);
  assert.match(add.frame(), /Applying native plugin action: install tool…/);

  add.installs[0].reject(new Error('claude did not finish within 45 seconds and was stopped.'));
  await add.see(/Claude Code · user: claude did not finish within 45 seconds and was stopped\./);
  assert.doesNotMatch(add.frame(), /Applying native plugin action/);
  await add.clickBack();
  await add.press(escape);
  assert.deepEqual(add.closed, ['back', 'back']);
});
