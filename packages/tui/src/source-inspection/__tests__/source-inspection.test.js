import assert from 'node:assert/strict';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';

import { render } from 'ink';

import { renderSourceInspection } from '../index.js';

function terminal(columns = 100) {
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
  stdout.columns = columns;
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
    assert.match(io.output(), /Search files/);
    assert.ok(io.output().includes('1 | source'));
    io.stdin.write('1');
    await new Promise((resolve) => setImmediate(resolve));
    io.stdin.write('b');
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(calls, [['revision', 'a1'], ['back']]);
  } finally {
    instance.unmount();
  }
});
test('TUI inspection keeps revision keyboard actions available when the audit is unavailable', async () => {
  const calls = [];
  const io = terminal();
  const instance = render(
    renderSourceInspection({
      title: 'Review',
      ref: 'a1',
      files: [{ path: 'SKILL.md', contents: 'source' }],
      audit: null,
      revisions: [{ ref: 'a1', message: 'initial' }],
      onRevisionSelect: (ref) => calls.push(['revision', ref]),
      onBack: () => calls.push(['back']),
    }),
    { ...io, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );
  try {
    await instance.waitUntilRenderFlush();
    assert.match(io.output(), /Audit report unavailable; no result was returned\./);
    io.stdin.write('1');
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(calls, [['revision', 'a1']]);
  } finally {
    instance.unmount();
  }
});
test('TUI local-copy inspection filters its stacked file tree and keyboard-selects a numbered source file', async () => {
  const calls = [];
  const io = terminal(89);
  const instance = render(
    renderSourceInspection({
      title: 'Inspect installed skill',
      scope: 'project',
      files: [
        { path: 'skills/review/README.md', contents: 'Companion text' },
        { path: 'skills/review/SKILL.md', contents: '# Local skill' },
      ],
      audit: { complete: true, findings: [] },
      revisions: [],
      onFileSelect: (path) => calls.push(path),
      onBack() {},
    }),
    { ...io, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );
  try {
    await instance.waitUntilRenderFlush();
    const initial = io.output();
    assert.match(initial, /Installed files/);
    assert.match(initial, /Search files/);
    assert.ok(initial.indexOf('Audit complete') < initial.indexOf('Installed files'));
    assert.ok(initial.indexOf('Installed files') < initial.indexOf('Search files'));
    assert.ok(initial.indexOf('Search files') < initial.indexOf('skills/review/README.md'));
    assert.ok(initial.includes('1 | Companion text'));
    io.stdin.write('f');
    await new Promise((resolve) => setImmediate(resolve));
    for (const character of 'SKILL.md') {
      io.stdin.write(character);
      await new Promise((resolve) => setImmediate(resolve));
    }
    io.stdin.write('\r');
    await new Promise((resolve) => setImmediate(resolve));
    io.stdin.write('3');
    await new Promise((resolve) => setImmediate(resolve));
    assert.match(io.output(), /skills\/review\/SKILL\.md/);
    assert.deepEqual(calls, ['skills/review/SKILL.md']);
  } finally {
    instance.unmount();
  }
});
