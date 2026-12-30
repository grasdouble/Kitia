import assert from 'node:assert/strict';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';

import { render } from 'ink';
import { createElement as h } from 'react';

import { quiet } from '../../__tests__/quiet.js';
import { waitForOutput } from '../../__tests__/wait-for-output.js';
import { Frame } from '../../dashboard/primitives.js';
import { ChangeDialog } from '../dialogs.js';

const resource = { kind: 'skill', id: 'local', key: 'local', managed: false, paths: ['.agents/skills/local/SKILL.md'] };
const change = { operation: 'remove', resource, payload: { id: 'local', scope: 'user', operation: 'remove' } };

// The dialog of a removal over actions that only record their calls. The review waits for `reviewed` or `failed`.
function openDialog(t) {
  const stdin = Object.assign(new PassThrough(), { isTTY: true, setRawMode() {} });
  let output = '';
  const sink = (keep) =>
    new Writable({
      write(chunk, _encoding, callback) {
        if (keep) output += chunk;
        callback();
      },
    });
  const stdout = Object.assign(sink(true), { columns: 160, rows: 50, isTTY: true });
  const { promise, resolve: reviewed, reject: failed } = Promise.withResolvers();
  const calls = [];
  const record =
    (name, result) =>
    async (...args) => {
      calls.push([name, args[0].token].filter(Boolean));
      return result;
    };
  const actions = {
    reviewRemoval: () => {
      calls.push(['reviewRemoval']);
      return promise;
    },
    cancel: record('cancel', null),
    confirmRemoval: record('confirmRemoval', { token: 'confirmed', paths: [] }),
    apply: record('apply', {}),
  };
  const told = (name) => (value) => calls.push([name, ...(value === undefined ? [] : [value])]);
  const dialog = h(ChangeDialog, {
    actions,
    change,
    onStart() {},
    onClose: told('close'),
    onDone: told('done'),
    onFailed: told('failed'),
  });
  const page = (children) => h(Frame, { page: 'inventory' }, children);
  const ui = render(page(dialog), {
    stdin,
    stdout,
    stderr: sink(false),
    interactive: true,
    patchConsole: false,
    exitOnCtrlC: false,
  });
  t.after(() => ui.unmount());
  const press = async (key) => {
    stdin.write(key);
    await quiet();
  };
  return { calls, press, reviewed, failed, close: () => ui.rerender(page(null)), output: () => output };
}

test('a review that ends after the removal is abandoned is cancelled, and nothing else happens', async (t) => {
  const { calls, press, reviewed, close, output } = openDialog(t);
  await quiet();
  await press('\x1b');
  assert.deepEqual(calls, [['reviewRemoval'], ['close']]);
  close();
  reviewed({ token: 'review' });
  await quiet();
  assert.deepEqual(calls, [['reviewRemoval'], ['close'], ['cancel', 'review']]);
  assert.doesNotMatch(output(), /CONFIRM/);
});

test('a review that fails after the removal is abandoned is not told', async (t) => {
  const { calls, failed, close, output } = openDialog(t);
  await quiet();
  close();
  failed(new Error('gone'));
  await quiet();
  assert.deepEqual(calls, [['reviewRemoval']]);
  assert.doesNotMatch(output(), /CONFIRM|FAILED/);
});

test('a removal is applied with the review made before its first question', async (t) => {
  const { calls, press, reviewed, output } = openDialog(t);
  await waitForOutput({ output }, /Checking files…/);
  await press('y');
  await press('y');
  assert.deepEqual(calls, [['reviewRemoval']]);
  assert.doesNotMatch(output(), /CONFIRM/);
  reviewed({ token: 'review' });
  await waitForOutput({ output }, /CONFIRM REMOVE/);
  await quiet();
  await press('y');
  assert.deepEqual(calls, [['reviewRemoval']]);
  await press('y');
  assert.deepEqual(calls.slice(1, 3), [
    ['confirmRemoval', 'review'],
    ['apply', 'confirmed'],
  ]);
  assert.equal(calls[3][0], 'done');
});
