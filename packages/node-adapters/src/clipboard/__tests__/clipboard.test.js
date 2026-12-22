import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import test from 'node:test';

import { copyTextToClipboard } from '../../clipboard/index.js';

function executor(results, calls, output) {
  return (program, args, callback) => {
    calls.push([program, args]);
    const stdin = new Writable({
      write(chunk, _encoding, done) {
        output.push(chunk.toString());
        done();
      },
    });
    queueMicrotask(() => callback(results.shift() ?? null));
    return { stdin };
  };
}

test('clipboard adapter writes text to the macOS clipboard command', async () => {
  const calls = [];
  const output = [];
  await copyTextToClipboard('catalog JSON', { platform: 'darwin', execute: executor([null], calls, output) });
  assert.deepEqual(calls, [['pbcopy', []]]);
  assert.deepEqual(output, ['catalog JSON']);
});

test('clipboard adapter falls back from wl-copy to xclip on Linux', async () => {
  const calls = [];
  const output = [];
  await copyTextToClipboard('catalog JSON', {
    platform: 'linux',
    execute: executor([new Error('wl-copy unavailable'), null], calls, output),
  });
  assert.deepEqual(calls, [
    ['wl-copy', []],
    ['xclip', ['-selection', 'clipboard']],
  ]);
  assert.deepEqual(output, ['catalog JSON', 'catalog JSON']);
});

test('clipboard adapter rejects unsupported platforms', async () => {
  await assert.rejects(copyTextToClipboard('catalog JSON', { platform: 'freebsd' }), /not supported/);
});
