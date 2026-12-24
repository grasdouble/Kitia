import assert from 'node:assert/strict';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';

import { render } from 'ink';
import { createElement } from 'react';

import { renderSourceInspection } from '../index.js';
import { RevisionChooser } from '../revisions.js';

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
  stdout.columns = 140;
  stdout.rows = 50;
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
    // The sentence wraps in the audit column.
    assert.match(io.output(), /Audit report unavailable; no result was[\s\S]*?returned\./);
    io.stdin.write('1');
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(calls, [['revision', 'a1']]);
  } finally {
    instance.unmount();
  }
});
test('TUI local-copy inspection filters its file tree and keyboard-selects a numbered source file', async () => {
  const calls = [];
  const io = terminal();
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

test('TUI inspection places tree and audit below beside source with a shortcut footer', async () => {
  const io = terminal();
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
    assert.match(output, /This is not[\s\S]*?a safety guarantee\./);
    assert.match(output, /SHORTCUTS/);
    assert.match(output, /\/ find file/);
  } finally {
    instance.unmount();
  }
});

test('TUI inspection switches focused panes and navigates to a selected file', async () => {
  const calls = [];
  const io = terminal();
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

test('Tab cycles the preview panes in the legacy order and Shift+Tab cycles backward', async () => {
  const io = terminal();
  const instance = render(
    renderSourceInspection({
      title: 'Inspect installed skill',
      scope: 'project',
      files: [{ path: 'alpha.md', contents: 'first file' }],
      audit: { complete: true, findings: [] },
      revisions: [],
      onBack() {},
    }),
    { ...io, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );
  const press = async (input, expected) => {
    const mark = io.output().length;
    io.stdin.write(input);
    const deadline = Date.now() + 2000;
    while (!expected.test(io.output().slice(mark))) {
      assert.ok(Date.now() < deadline, `no ${expected} after ${JSON.stringify(input)}:\n${io.output().slice(mark)}`);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  };
  const [source, audit, tree] = [/› SOURCE · PAGE/, /› AUDIT REPORT/, /› SOURCE TREE/];
  const shiftTab = '\x1B[Z';
  try {
    await instance.waitUntilRenderFlush();
    assert.match(io.output(), source);
    for (const pane of [audit, tree, source]) await press('\t', pane);
    for (const pane of [tree, audit, source]) await press(shiftTab, pane);
  } finally {
    instance.unmount();
  }
});

test('TUI source inspection pages long files with left and right navigation', async () => {
  const lines = Array.from({ length: 60 }, (_, index) => `Line ${index + 1}`);
  const io = terminal();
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
    assert.match(io.output(), /33 \| Line 33/);
    io.stdin.write('\x1B[D');
    await instance.waitUntilRenderFlush();
    assert.match(io.output(), /SOURCE · PAGE 1\/2/);
  } finally {
    instance.unmount();
  }
});

test('TUI revision chooser arrows wrap around the commits', async () => {
  const picked = [];
  const io = terminal();
  const instance = render(
    createElement(RevisionChooser, {
      resource: { catalog: 'Fixture', kind: 'skill', id: 'review' },
      revisions: [{ ref: 'first' }, { ref: 'second' }, { ref: 'third' }],
      onSelect: (ref) => picked.push(ref),
    }),
    { ...io, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );
  try {
    await instance.waitUntilRenderFlush();
    for (const input of ['\x1b[A', '\r', '\x1b[B', '\r']) {
      io.stdin.write(input);
      await instance.waitUntilRenderFlush();
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    assert.deepEqual(picked, ['third', 'first']);
  } finally {
    instance.unmount();
  }
});

test('TUI revision chooser Tab stops are the listed commits, in list order, after the window has moved', async () => {
  const picked = [];
  const io = terminal();
  // At 50 rows the chooser lists 34 commits.
  const revisions = Array.from({ length: 40 }, (_value, index) => ({ ref: `r${String(index).padStart(2, '0')}` }));
  const instance = render(
    createElement(RevisionChooser, {
      resource: { catalog: 'Fixture', kind: 'skill', id: 'review' },
      revisions,
      onSelect: (ref) => picked.push(ref),
    }),
    { ...io, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );
  try {
    await instance.waitUntilRenderFlush();
    // Up wraps to the last commit and down back to the first; then Tab, Enter, Shift+Tab, Enter.
    for (const input of ['\x1b[A', '\x1b[B', '\t', '\r', '\x1b[Z', '\r']) {
      io.stdin.write(input);
      await instance.waitUntilRenderFlush();
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    assert.deepEqual(picked, ['r00', 'r33']);
  } finally {
    instance.unmount();
  }
});

test('Escape abandons the file search, restoring every file and the previous pane', async () => {
  const calls = [];
  const io = terminal();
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
      onBack: () => calls.push('back'),
    }),
    { ...io, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );
  // Ink holds a lone Escape back briefly, so wait for the frame rather than for one render.
  const press = async (input, expected) => {
    const mark = io.output().length;
    io.stdin.write(input);
    const deadline = Date.now() + 2000;
    while (!expected.test(io.output().slice(mark))) {
      assert.ok(Date.now() < deadline, `no ${expected} after ${JSON.stringify(input)}:\n${io.output().slice(mark)}`);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    return io.output().slice(mark);
  };
  try {
    await instance.waitUntilRenderFlush();
    await press('/', /› SOURCE TREE/);
    await press('beta', /Search files: beta/);
    const restored = await press('\x1B', /Search files: \(empty\)/);
    assert.match(restored, /alpha\.md[\s\S]*beta\.md/);
    assert.match(restored, /› SOURCE · PAGE/);
    assert.doesNotMatch(restored, /› SOURCE TREE/);
    assert.deepEqual(calls, []);
    io.stdin.write('\x1B');
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual(calls, ['back']);
  } finally {
    instance.unmount();
  }
});
