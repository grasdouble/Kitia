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
    assert.match(io.output(), /\[REV\]/);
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
    assert.match(io.output(), /Audit report unavailable; no/);
    assert.match(io.output(), /result was returned\./);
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
    assert.match(initial, /SOURCE · PAGE 1\/1/);
    assert.doesNotMatch(initial, /SOURCE TREE|AUDIT REPORT/);
    io.stdin.write('t');
    await instance.waitUntilRenderFlush();
    assert.match(io.output(), /Installed files/);
    assert.match(io.output(), /Search files/);
    io.stdin.write('/');
    await new Promise((resolve) => setImmediate(resolve));
    for (const character of 'SKILL.md') {
      io.stdin.write(character);
      await new Promise((resolve) => setImmediate(resolve));
    }
    io.stdin.write('\r');
    await new Promise((resolve) => setImmediate(resolve));
    io.stdin.write('\x1B[B');
    await instance.waitUntilRenderFlush();
    io.stdin.write('\x1B[B');
    await instance.waitUntilRenderFlush();
    io.stdin.write('\r');
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(calls, ['skills/review/SKILL.md']);
    io.stdin.write('s');
    await instance.waitUntilRenderFlush();
    assert.match(io.output(), /skills\/review\/SKILL\.md/);
    assert.match(io.output(), /1 \| # Local skill/);
  } finally {
    instance.unmount();
  }
});

test('TUI desktop inspection places tree and audit below beside source with a shortcut footer', async () => {
  const io = terminal(120);
  const instance = render(
    renderSourceInspection({
      title: 'Review',
      ref: 'a1',
      files: [{ path: 'skills/review/SKILL.md', contents: '# Review' }],
      audit: { complete: true, analyzed: 1, discovered: 1, skipped: [], findings: [] },
      revisions: [],
      onBack() {},
    }),
    { ...io, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );
  try {
    await instance.waitUntilRenderFlush();
    const output = io.output();
    const tree = output.indexOf('SOURCE TREE');
    const audit = output.indexOf('AUDIT REPORT');
    const source = output.indexOf('SOURCE · PAGE');
    assert.ok(tree >= 0 && source > tree && audit > source);
    assert.match(output, /Audit coverage: 1\/1/);
    assert.match(output, /not a safety guarantee/);
    assert.match(output, /SHORTCUTS/);
    assert.match(output, /\/ find file/);
  } finally {
    instance.unmount();
  }
});

test('TUI compact inspection switches focused panes and navigates to a selected file', async () => {
  const calls = [];
  const io = terminal(89);
  const instance = render(
    renderSourceInspection({
      title: 'Inspect installed skill',
      scope: 'project',
      files: [
        { path: 'alpha.md', contents: 'first file' },
        { path: 'beta.md', contents: 'second file' },
      ],
      audit: { complete: true, analyzed: 2, discovered: 2, skipped: [], findings: [] },
      revisions: [],
      onFileSelect: (path) => calls.push(path),
      onBack() {},
    }),
    { ...io, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );
  try {
    await instance.waitUntilRenderFlush();
    let output = io.output();
    assert.match(output, /SOURCE · PAGE 1\/1/);
    assert.doesNotMatch(output, /SOURCE TREE|AUDIT REPORT/);
    io.stdin.write('a');
    await instance.waitUntilRenderFlush();
    assert.match(io.output(), /AUDIT REPORT/);
    io.stdin.write('t');
    await instance.waitUntilRenderFlush();
    io.stdin.write('\x1B[B');
    await instance.waitUntilRenderFlush();
    io.stdin.write('\r');
    await instance.waitUntilRenderFlush();
    assert.deepEqual(calls, ['beta.md']);
    io.stdin.write('s');
    await instance.waitUntilRenderFlush();
    output = io.output();
    assert.match(output, /FILE beta\.md/);
    assert.match(output, /1 \| second file/);
    assert.match(output, /SHORTCUTS/);
  } finally {
    instance.unmount();
  }
});

test('TUI source inspection pages long files with left and right navigation', async () => {
  const lines = Array.from({ length: 20 }, (_, index) => `Line ${index + 1}`);
  const io = terminal(89);
  const instance = render(
    renderSourceInspection({
      title: 'Review',
      ref: 'a1',
      files: [{ path: 'SKILL.md', contents: lines.join('\n') }],
      audit: { complete: true, analyzed: 1, discovered: 1, skipped: [], findings: [] },
      revisions: [],
      onBack() {},
    }),
    { ...io, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );
  try {
    await instance.waitUntilRenderFlush();
    assert.match(io.output(), /SOURCE · PAGE 1\/2/);
    io.stdin.write('\x1B[C');
    await instance.waitUntilRenderFlush();
    assert.match(io.output(), /SOURCE · PAGE 2\/2/);
    assert.match(io.output(), /13 \| Line 13/);
    io.stdin.write('\x1B[D');
    await instance.waitUntilRenderFlush();
    assert.match(io.output(), /SOURCE · PAGE 1\/2/);
  } finally {
    instance.unmount();
  }
});
