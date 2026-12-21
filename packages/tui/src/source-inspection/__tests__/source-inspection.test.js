import assert from 'node:assert/strict';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';

import { render } from 'ink';

import { renderSourceInspection } from '../index.js';

function terminal() {
  const stdin = new PassThrough();
  stdin.isTTY = true;
  stdin.setRawMode = () => {};
  let output = '';
  const stdout = new Writable({
    write(chunk, _encoding, callback) {
      output += chunk.toString();
      callback();
    },
  });
  stdout.columns = 100;
  stdout.rows = 30;
  stdout.isTTY = true;
  return {
    stdin,
    stdout,
    stderr: new Writable({
      write(_chunk, _encoding, callback) {
        callback();
      },
    }),
    output: () => output,
  };
}

test('TUI inspection renders shared content and keyboard-selects revisions or returns', async () => {
  const calls = [];
  const io = terminal();
  const instance = render(
    renderSourceInspection({
      title: 'Review',
      ref: 'a1',
      files: [{ path: 'SKILL.md', contents: 'source' }],
      audit: { complete: true, findings: [] },
      revisions: [{ ref: 'a1', message: 'initial' }],
      onRevisionSelect: (ref) => calls.push(['revision', ref]),
      onBack: () => calls.push(['back']),
    }),
    { ...io, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );
  try {
    await instance.waitUntilRenderFlush();
    assert.match(io.output(), /SKILL\.md/);
    io.stdin.write('1');
    await new Promise((resolve) => setImmediate(resolve));
    io.stdin.write('b');
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(calls, [['revision', 'a1'], ['back']]);
  } finally {
    instance.unmount();
  }
});
