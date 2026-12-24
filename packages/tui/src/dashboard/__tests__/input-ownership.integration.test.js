import assert from 'node:assert/strict';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

import { Box, render } from 'ink';
import { createElement as h } from 'react';

import {
  click,
  enter,
  escape,
  ids,
  lastFrame,
  openDashboard,
  screen,
  send,
  type,
  waitFor,
} from '../../__tests__/dashboard-harness.js';
import { waitForOutput } from '../../__tests__/wait-for-output.js';
import { renderNativePluginPage } from '../../plugins/index.js';
import { DashboardTabs } from '../navigation.js';
import { createTerminalPointer, PointerProvider } from '../pointer.js';
import { Dialog, Frame } from '../primitives.js';

test('a click on a control ends the Installed search and gives the keys back to the page', async (t) => {
  const io = await openDashboard(t, 140, 50, { userSkills: ids('local', 3) });
  await waitFor(io, /› local-01/);
  await send(io, 'f');
  await type(io, 'local');
  await click(io, 'local-02');
  await send(io, 'x');
  assert.match(lastFrame(io), /│ local +│/);
  assert.match(lastFrame(io), /› local-02/);
});

test('a catalog management control ends the search, and its dialog then owns every key and click', async (t) => {
  const io = await openDashboard(t, 140, 50);
  await send(io, 'g');
  await waitFor(io, /CATALOG +RESOURCES +INSTALLED/);
  await send(io, 'f');
  await type(io, 'Fix');
  await click(io, 'Add catalog');
  await type(io, 'team');
  assert.match(lastFrame(io), /Catalog name: team▏/);
  // The search kept what was typed before the dialog opened, and nothing typed in it.
  assert.match(lastFrame(io), /│ Fix +│/);

  await click(io, 'Back to Catalog');
  assert.match(lastFrame(io), /Catalog name: team▏/);
  await send(io, enter);
  assert.match(lastFrame(io), /HTTPS GitHub URL:/);
});

test('the installed preview keeps keys typed in its file search', async (t) => {
  const io = await openDashboard(t, 140, 50, { userSkills: ids('local', 2) });
  await waitFor(io, /› local-01/);
  await send(io, 'p');
  await waitFor(io, /SOURCE TREE/);
  await send(io, '/');
  await type(io, 'qi');
  assert.match(lastFrame(io), /SOURCE TREE/);
  assert.match(lastFrame(io), /: qi \(Enter to finish\)/);

  // Escape abandons the search first; the preview closes on the next one.
  await send(io, escape);
  assert.match(lastFrame(io), /: \(empty\) \(\/ to edit\)/);
  await send(io, escape);
  await waitFor(io, /Add \(a\)/);
  assert.doesNotMatch(lastFrame(io), /SOURCE TREE/);
});

function terminal() {
  const stdin = new PassThrough();
  stdin.isTTY = true;
  stdin.setRawMode = () => {};
  const chunks = [];
  const stdout = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(chunk.toString());
      callback();
    },
  });
  Object.assign(stdout, { columns: 140, rows: 50, isTTY: true });
  const stderr = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  return { stdin, stdout, stderr, chunks, output: () => chunks.join('').replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '') };
}

test('a plugin consent prompt owns the keys and clicks until it is answered', async (t) => {
  const io = terminal();
  const calls = [];
  const events = [];
  const digest = 'f'.repeat(64);
  const page = renderNativePluginPage({
    clients: [{ client: 'claude' }],
    plugins: [{ client: 'claude', id: 'review@team', scope: 'user', operations: ['update'] }],
    marketplaceClients: {
      claude: {
        async updatePlugin(...args) {
          calls.push(args);
          return { ok: false, approval: { digest, command: 'claude plugin update review@team' } };
        },
      },
    },
  });
  const frame = { current: null };
  const pointer = createTerminalPointer(io.stdin, io.stdout, frame);
  const tabs = h(DashboardTabs, {
    page: 'marketplace',
    installed: 0,
    onCatalog: () => events.push('catalog'),
    onMarketplace: () => events.push('marketplace'),
    onGuide: () => events.push('guide'),
    onExit: () => events.push('quit'),
  });
  const instance = render(
    h(
      PointerProvider,
      { value: pointer.regions },
      h(
        Box,
        { ref: frame, flexDirection: 'column' },
        h(
          Frame,
          { page: 'marketplace' },
          tabs,
          h(Dialog, { title: 'INSTALL OPTIONS', onClose: () => events.push('closed') }, page),
        ),
      ),
    ),
    {
      stdin: pointer.input,
      stdout: io.stdout,
      stderr: io.stderr,
      interactive: true,
      patchConsole: false,
      exitOnCtrlC: false,
    },
  );
  t.after(() => {
    instance.unmount();
    pointer.close();
  });
  const key = async (input) => {
    io.stdin.write(input);
    await delay(60);
  };

  await waitForOutput(io, /review@team/);
  await delay(60);
  await key('2');
  await key('y');
  await waitForOutput(io, /Type this exact SHA-256 digest/);
  await key('q');
  await key('i');
  await click(io, 'Catalog 0');
  await send(io, escape);
  assert.deepEqual(events, []);
  assert.equal(calls.length, 1);

  // Answered, the dialog is dismissable again. Nothing here covers the tabs, so their Q runs too.
  await key('q');
  assert.ok(events.includes('closed'));
});
