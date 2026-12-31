import assert from 'node:assert/strict';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';

import { render } from 'ink';
import { createElement as h } from 'react';

import { quiet } from '../../__tests__/quiet.js';
import { scheduleMascot } from '../mascot.js';
import { VersionNotice, WorkspaceStop } from '../notices.js';
import { Frame } from '../primitives.js';

async function open(t, element, early = []) {
  const stdin = Object.assign(new PassThrough(), { isTTY: true, setRawMode: () => {} });
  let frame = '';
  const stdout = new Writable({
    write(chunk, _encoding, callback) {
      const text = chunk.toString().replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '');
      if (text.includes('\n')) frame = text;
      callback();
    },
  });
  Object.assign(stdout, { columns: 140, rows: 50, isTTY: true });
  const options = { stdin, stdout, stderr: stdout, interactive: true, patchConsole: false, exitOnCtrlC: false };
  const instance = render(h(Frame, { page: 'inventory' }, element), options);
  t.after(() => instance.unmount());
  for (const key of early) stdin.write(key);
  await quiet();
  return {
    text: () => frame.replace(/[│\s]+/g, ' '),
    async press(key) {
      stdin.write(key);
      await quiet();
    },
  };
}

test('inventories that need a migration are named, with the command to run, and only let the user leave', async (t) => {
  let left = 0;
  const outdated = [{ label: 'Project and Home', state: 'required' }];
  const { text, press } = await open(t, h(WorkspaceStop, { phase: 'outdated', outdated, onExit: () => (left += 1) }));
  assert.match(
    text(),
    /INVENTORY MIGRATION REQUIRED .*Migration is required for the project and user inventories\. PROJECT inventory needs migration\. USER inventory needs migration\. .*npx --yes @grasdouble\/kitia migrate --apply .*ENTER \/ ESC TO EXIT/,
  );
  await press('a');
  assert.equal(left, 0);
  await press('\r');
  assert.equal(left, 1);
});

test('the version notice checks the installation, then offers Later before Update', async (t) => {
  const calls = [];
  const handlers = {
    dismiss: () => calls.push('later'),
    requestUpdate: () => calls.push('update'),
    installed: '1.0.0',
  };
  const checking = await open(t, h(VersionNotice, { ...handlers, notice: { latest: '2.0.0', checking: true } }));
  assert.match(checking.text(), /\(-\.-\) +\S* *Checking the global installation…/);
  const offer = await open(t, h(VersionNotice, { ...handlers, notice: { latest: '2.0.0', manager: 'pnpm' } }));
  assert.match(offer.text(), /Update the global installation with pnpm\. .*LATER UPDATE .*U UPDATE /);
  await offer.press('\r');
  await offer.press('\x1b[C');
  await offer.press('\r');
  await offer.press('u');
  assert.deepEqual(calls, ['later', 'update', 'update']);
});

test('the arrows of the version offer stop at its two buttons, and N keeps it open', async (t) => {
  const calls = [];
  const notice = { latest: '2.0.0', manager: 'npm' };
  const handlers = { dismiss: () => calls.push('later'), requestUpdate: () => calls.push('update') };
  const offer = await open(t, h(VersionNotice, { ...handlers, installed: '1.0.0', notice }));
  await offer.press('n');
  assert.deepEqual(calls, []);
  await offer.press('\x1b[D');
  await offer.press(' ');
  assert.deepEqual(calls, ['later']);
  await offer.press('\x1b[C');
  await offer.press('\x1b[C');
  await offer.press(' ');
  assert.deepEqual(calls, ['later', 'update']);
});

test('the cat sits, licks for a moment after ten seconds or more, and sits again', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  t.mock.method(Math, 'random', () => 0);
  const faces = [];
  const stop = scheduleMascot((pose) => faces.push(`${pose[1].trim()} ${pose[2].trim()}`));
  t.mock.timers.tick(9999);
  assert.deepEqual(faces, []);
  t.mock.timers.tick(1);
  t.mock.timers.tick(600);
  assert.deepEqual(faces, ['(=-.-=) /: v( )   )', '(=-.-=) /: -( )   )', '(=-.-=) /: v( )   )']);
  t.mock.timers.tick(1400);
  assert.equal(faces.at(-1), '(=o.o=) /:>^<:\\    )');
  stop();
  const shown = faces.length;
  t.mock.timers.tick(60_000);
  assert.equal(faces.length, shown);
});

test('a key with Alt does not start an update of Kitia', async (t) => {
  const calls = [];
  const notice = { latest: '2.0.0', manager: 'npm' };
  const handlers = { dismiss: () => calls.push('later'), requestUpdate: () => calls.push('update') };
  const offer = await open(t, h(VersionNotice, { ...handlers, installed: '1.0.0', notice }));
  await offer.press('\x1b[C');
  for (const key of ['\x1bu', '\x1bU', '\x1b\r', '\x1b ']) await offer.press(key);
  assert.deepEqual(calls, []);
  await offer.press('u');
  assert.deepEqual(calls, ['update']);
});

test('no key pressed before the version offer is drawn starts the update', async (t) => {
  const calls = [];
  const handlers = { dismiss: () => calls.push('later'), requestUpdate: () => calls.push('update') };
  const notice = { latest: '2.0.0', manager: 'npm' };
  const offer = await open(t, h(VersionNotice, { ...handlers, installed: '1.0.0', notice }), ['u', '\x1b[C', '\r']);
  assert.deepEqual(calls, []);
  await offer.press('u');
  assert.deepEqual(calls, ['update']);
});
