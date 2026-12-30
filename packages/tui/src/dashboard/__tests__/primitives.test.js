import assert from 'node:assert/strict';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';

import { Box as InkBox, render, useFocusManager, useInput } from 'ink';
import { createElement as h, useState } from 'react';

import { waitForOutput } from '../../__tests__/wait-for-output.js';
import { PageShortcuts } from '../chrome.js';
import { Busy, Dialog } from '../dialog.js';
import { Action, Box, Enabled, Field, Frame, Heading, Select, Text } from '../primitives.js';
import { DetailsPane, resourceColumns, resourceHeadings, TablePane, TableRow, Workspace } from '../workspace.js';

function terminal() {
  const stdin = new PassThrough();
  stdin.isTTY = true;
  stdin.setRawMode = () => {};
  let rendered = '';
  const stdout = new Writable({
    write(chunk, _encoding, callback) {
      rendered += chunk.toString();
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
  return { stdin, stdout, stderr, output: () => rendered };
}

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

function FocusController() {
  const { focusNext } = useFocusManager();
  useInput((input) => {
    if (input === '!') focusNext();
  });
  return null;
}

function mount(io, node) {
  return render(node, { ...io, interactive: true, patchConsole: false, exitOnCtrlC: false });
}

test('a details pane in a dialog narrower than the terminal leaves the table its columns', async () => {
  const io = terminal();
  io.stdout.columns = 140;
  io.stdout.rows = 50;
  const instance = mount(
    io,
    h(
      InkBox,
      { width: 82, flexDirection: 'column' },
      h(
        Workspace,
        { inventory: true },
        h(TablePane, {
          title: 'PLUGINS',
          count: 1,
          columns: resourceColumns(['tool@acme']),
          headings: resourceHeadings,
        }),
        h(DetailsPane, { inventory: true }, h(Text, null, 'Selected plugin')),
      ),
    ),
  );
  try {
    await waitForChange(io, /RESOURCE +KIND +STATUS/, 0);
  } finally {
    instance.unmount();
  }
});

test('table rows that do not fit are cut at the end rather than dropped from the middle', async () => {
  const io = terminal();
  const names = Array.from({ length: 8 }, (_, index) => `row-${index + 1}`);
  const rows = names.map((name) => h(TableRow, { key: name, values: [name], onActivate() {} }));
  const table = h(TablePane, { title: 'ROWS', columns: () => [1, 10], headings: ['', 'NAME'] }, rows);
  // The frame, the title, its rule and the headings take four rows.
  const instance = mount(io, h(InkBox, { flexDirection: 'column', height: 8, overflow: 'hidden' }, table));
  try {
    await waitForChange(io, /row-1/, 0);
    const shown = [...new Set(io.output().match(/row-\d/g))];
    assert.deepEqual(shown, names.slice(0, shown.length));
    assert.ok(shown.length < names.length);
  } finally {
    instance.unmount();
  }
});

test('dashboard primitives sanitize terminal text and keep disabled actions inactive', async () => {
  const io = terminal();
  const calls = [];
  function ActionRow() {
    const [activation, setActivation] = useState('none');
    const activate = (name) => () => {
      calls.push(name);
      setActivation(`${name} ${calls.length}`);
    };
    return h(
      Box,
      { row: true, label: 'actions' },
      h(Enabled, { active: false }, h(Action, { label: 'Inactive', shortcut: 'i', onActivate: activate('inactive') })),
      h(Action, { label: 'Disabled', shortcut: 'd', disabled: true, onActivate: activate('disabled') }),
      h(Action, { label: 'Enabled', shortcut: 'e', selected: true, onActivate: activate('enabled') }),
      h(Text, null, `Activated: ${activation}`),
    );
  }
  const instance = mount(
    io,
    h(Box, null, h(FocusController), h(Heading, null, 'Title\u001b[31m'), h(ActionRow), h(Text, null, 42)),
  );
  try {
    await instance.waitUntilRenderFlush();
    assert.match(io.output(), /Title \[31m/);
    assert.match(io.output(), /42/);
    io.stdin.write('i');
    await new Promise((resolve) => setImmediate(resolve));
    io.stdin.write('d');
    await new Promise((resolve) => setImmediate(resolve));
    const activationStart = io.output().length;
    io.stdin.write('e');
    await waitForChange(io, /Activated: enabled 1/, activationStart);
    io.stdin.write('!');
    await new Promise((resolve) => setImmediate(resolve));
    const enterStart = io.output().length;
    io.stdin.write(String.fromCharCode(13));
    await waitForChange(io, /Activated: enabled 2/, enterStart);
    assert.deepEqual(calls, ['enabled', 'enabled']);
  } finally {
    instance.unmount();
  }
});

test('dashboard Select handles direct scope shortcuts and goes to an end with an arrow', async () => {
  const io = terminal();
  function ScopeSelect() {
    const [scope, setScope] = useState('user');
    // The chosen scope is only highlighted, so it is written out for the assertions.
    return h(
      Box,
      null,
      h(Select, {
        label: 'Scope',
        options: [
          { value: 'user', label: 'User' },
          { value: 'project', label: 'Project' },
        ],
        value: scope,
        onChange: setScope,
        shortcuts: ['1', '2'],
      }),
      h(Text, null, `Chosen ${scope}`),
    );
  }
  const instance = mount(io, h(Box, null, h(FocusController), h(ScopeSelect)));
  try {
    await waitForOutput(io, /› User │ +Project[\s\S]*Chosen user/);
    io.stdin.write('2');
    await waitForChange(io, /Chosen project/);
    io.stdin.write('!');
    await new Promise((resolve) => setImmediate(resolve));
    let transition = io.output().length;
    io.stdin.write('\x1B[D');
    await waitForChange(io, /Chosen user/, transition);
    transition = io.output().length;
    io.stdin.write('\x1B[C');
    await waitForChange(io, /Chosen project/, transition);
  } finally {
    instance.unmount();
  }
});

test('dashboard Field edits text, handles deletion, and ignores control input', async () => {
  const io = terminal();
  function QueryField() {
    const [query, setQuery] = useState('');
    return h(Field, { label: 'Query', value: query, onChange: setQuery });
  }
  const instance = mount(io, h(Box, null, h(FocusController), h(QueryField)));
  try {
    await waitForOutput(io, /Query: …/);
    io.stdin.write('!');
    await new Promise((resolve) => setImmediate(resolve));
    let transition = io.output().length;
    io.stdin.write('ab');
    await waitForChange(io, /Query: ab/, transition);
    transition = io.output().length;
    io.stdin.write('\x7F');
    await waitForChange(io, /Query: a/, transition);
    io.stdin.write('\x01');
    await new Promise((resolve) => setImmediate(resolve));
    assert.match(io.output(), /Query: a/);
  } finally {
    instance.unmount();
  }
});

test('dashboard Dialog closes on Escape and renders optional subtitle and close action', async () => {
  const io = terminal();
  let closed = 0;
  const instance = mount(
    io,
    h(
      Dialog,
      {
        title: 'Guide',
        subtitle: 'Step 1',
        closeLabel: 'Leave',
        onClose: () => {
          closed += 1;
        },
      },
      h(Text, null, 'Details'),
    ),
  );
  try {
    await waitForOutput(io, /Step 1/);
    assert.match(io.output(), /│ LEAVE │/);
    io.stdin.write('\x1B');
    await new Promise((resolve) => setTimeout(resolve, 25));
    assert.equal(closed, 1);
  } finally {
    instance.unmount();
  }
});

test('a wait covers the page and its dialog with an animated cat', async () => {
  const io = terminal();
  const page = h(Frame, { page: 'inventory' }, h(Dialog, { title: 'Behind' }, h(Busy, null, 'Loading files…')));
  const instance = mount(io, page);
  try {
    await waitForOutput(io, /┌─ LOADING ─+┐[\s\S]*Loading files…[\s\S]*\(-\.- {2}\)___[\s\S]*\(___\/____\)/);
    const shown = io.output().length;
    await waitForChange(io, /\/\\_\/\\ {6}z/, shown);
    assert.doesNotMatch(io.output().slice(shown), /Behind/);
  } finally {
    instance.unmount();
  }
});

test('a wait on the installed catalog stays between the scope and the shortcuts', async () => {
  const io = terminal();
  const instance = mount(
    io,
    h(
      Frame,
      { page: 'inventory' },
      h(PageShortcuts, { groups: { Actions: ['A Add'], Filters: ['F filter'], Display: ['? guide'] } }),
      h(Busy, null, 'Loading files…'),
    ),
  );
  try {
    await waitForOutput(io, /┌─ LOADING ─/);
    await instance.waitUntilRenderFlush();
    const frame = io.output().split('\x1b[?2026h').at(-1);
    // Halfway between the 23 rows above the workspace and the seven of the shortcuts.
    assert.equal(
      frame.split('\n').findIndex((row) => row.includes('┌─ LOADING ─')),
      30,
    );
  } finally {
    instance.unmount();
  }
});
