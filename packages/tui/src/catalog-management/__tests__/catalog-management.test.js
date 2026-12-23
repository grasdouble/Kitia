import assert from 'node:assert/strict';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';

import { Box, render } from 'ink';
import { createElement } from 'react';

import { waitForOutput } from '../../__tests__/wait-for-output.js';
import { Frame } from '../../dashboard/primitives.js';
import { renderCatalogManager } from '../index.js';

function plainFrame(io) {
  return io.output().replace(/\u001b\[[0-9;]*m/gu, '');
}
function screenComponent(props) {
  return createElement(Box, { height: 30 }, renderCatalogManager(props));
}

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
  stdout.columns = 100;
  stdout.rows = 30;
  stdout.isTTY = true;
  let errors = '';
  const stderr = new Writable({
    write(chunk, _encoding, callback) {
      errors += chunk.toString();
      callback();
    },
  });
  return { stdin, stdout, stderr, output: () => rendered, errors: () => errors };
}

test('TUI catalog manager renders shared details and dispatches native filter, selection, and row actions', async () => {
  const calls = [];
  const io = terminal();
  const instance = render(
    screenComponent({
      catalogs: [
        {
          id: 'alpha',
          name: 'Alpha',
          url: 'https://example.test',
          freshness: 'fresh',
          resourceCount: 3,
          installedCount: 1,
          customMappings: { skill: 'local' },
        },
      ],
      selectedId: 'alpha',
      onQueryChange: (value) => calls.push(['query', value]),
      onSelect: (id) => calls.push(['select', id]),
      onEdit: () => calls.push(['edit']),
      onRemove: (id) => calls.push(['remove', id]),
      onRefresh: (id) => calls.push(['refresh', id]),
      onAddPreset: () => calls.push(['preset']),
      onImportConfiguration: () => calls.push(['import']),
      onExportConfiguration: () => calls.push(['export']),
    }),
    { ...io, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );
  try {
    await instance.waitUntilRenderFlush();
    const frame = io
      .output()
      .replace(/\u001b\[[0-9;]*m/g, '')
      .replace(/\s+/g, ' ');
    assert.ok(frame.indexOf('Search:') < frame.indexOf('Add catalog'));
    assert.ok(frame.indexOf('Add catalog') < frame.indexOf('Add from preset'));
    assert.ok(frame.indexOf('Add from preset') < frame.indexOf('Import configuration'));
    assert.ok(frame.indexOf('Import configuration') < frame.indexOf('Export configuration'));
    assert.ok(frame.indexOf('Export configuration') < frame.indexOf('Alpha'));
    assert.ok(frame.includes('Resources: 3'));
    assert.ok(frame.includes('Installed: 1'));
    assert.ok(frame.includes('Custom mappings: {'));
    io.stdin.write('f');
    await new Promise((resolve) => setImmediate(resolve));
    io.stdin.write('a');
    await new Promise((resolve) => setImmediate(resolve));
    io.stdin.write('\r');
    await new Promise((resolve) => setImmediate(resolve));
    io.stdin.write('1');
    await instance.waitUntilRenderFlush();
    assert.deepEqual(
      calls.filter(([type]) => ['preset', 'import', 'export'].includes(type)),
      [],
    );
    assert.ok(calls.some(([type, value]) => type === 'query' && value === 'a'));
    assert.ok(calls.some(([type, value]) => type === 'select' && value === 'alpha'));
  } finally {
    instance.unmount();
  }
});

test('TUI catalog list keeps its details beside it and presents a centered add dialog', async () => {
  const io = terminal();
  const instance = render(
    createElement(
      Frame,
      null,
      screenComponent({
        catalogs: [{ id: 'alpha', name: 'Alpha', url: 'https://example.test', resourceCount: 3, installedCount: 1 }],
        selectedId: 'alpha',
      }),
    ),
    { ...io, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );
  try {
    await instance.waitUntilRenderFlush();
    let lines = plainFrame(io).split('\n');
    const catalogLine = lines.findIndex((line) => line.includes('Alpha'));
    assert.ok(catalogLine >= 0);
    assert.ok(lines[catalogLine].includes('Name: Alpha'));

    io.stdin.write('a');
    await instance.waitUntilRenderFlush();
    lines = plainFrame(io).split('\n');
    const addBorder = lines.find((line) => line.includes('╭') && line.indexOf('╭') >= 5);
    assert.ok(addBorder, 'add dialog should be horizontally centered in a frame');
    assert.ok(plainFrame(io).includes('ADD CATALOG'));
  } finally {
    instance.unmount();
  }
});

test('TUI catalog removal requires a distinct confirmation before dispatching the remove action', async () => {
  const calls = [];
  const io = terminal();
  const instance = render(
    screenComponent({
      catalogs: [{ id: 'alpha', name: 'Alpha', url: 'https://example.test' }],
      selectedId: 'alpha',
      onRemove: (id) => calls.push(id),
    }),
    { ...io, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );
  try {
    await instance.waitUntilRenderFlush();
    io.stdin.write('d');
    await instance.waitUntilRenderFlush();
    assert.ok(plainFrame(io).includes('REMOVE CATALOG'));
    io.stdin.write('\r');
    await instance.waitUntilRenderFlush();
    assert.deepEqual(calls, []);
    assert.ok(plainFrame(io).includes('CONFIRM CATALOG REMOVAL'));
    io.stdin.write('y');
    await instance.waitUntilRenderFlush();
    assert.deepEqual(calls, ['alpha']);
  } finally {
    instance.unmount();
  }
});

test('TUI Custom setup collects repository mappings for every standalone kind before adding', async () => {
  const calls = [];
  const io = terminal();
  const instance = render(
    screenComponent({
      catalogs: [],
      onAdd: (definition) => {
        calls.push(definition);
        return { resources: 3 };
      },
    }),
    { ...io, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );
  try {
    await instance.waitUntilRenderFlush();
    for (const input of [
      'a',
      'Custom source',
      '\r',
      'https://github.com/example/custom',
      '\r',
      'c',
      '\r',
      'skills',
      '\r',
      'agents',
      '\r',
      'instructions',
      '\r',
    ]) {
      io.stdin.write(input);
      await new Promise((resolve) => setImmediate(resolve));
    }
    await instance.waitUntilRenderFlush();
    assert.deepEqual(calls, [
      {
        id: 'custom-source',
        name: 'Custom source',
        url: 'https://github.com/example/custom',
        setup: 'custom',
        mappings: { skill: 'skills', agent: 'agents', instruction: 'instructions' },
      },
    ]);
  } finally {
    instance.unmount();
  }
});

test('TUI preset chooser submits the selected preset instead of invoking a bare callback', async () => {
  const calls = [];
  const io = terminal();
  const instance = render(
    screenComponent({
      catalogs: [],
      presets: [
        { id: 'first', name: 'First', url: 'https://github.com/example/first' },
        { id: 'second', name: 'Second', url: 'https://github.com/example/second' },
      ],
      onAddPreset: (id) => calls.push(id),
    }),
    { ...io, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );
  try {
    await instance.waitUntilRenderFlush();
    io.stdin.write('p');
    await new Promise((resolve) => setImmediate(resolve));
    io.stdin.write('\x1B[B');
    await new Promise((resolve) => setImmediate(resolve));
    io.stdin.write('\r');
    await instance.waitUntilRenderFlush();
    assert.deepEqual(calls, ['second']);
  } finally {
    instance.unmount();
  }
});
test('TUI preset chooser uses built-in presets when no host override is supplied', async () => {
  const calls = [];
  const io = terminal();
  const instance = render(renderCatalogManager({ catalogs: [], onAddPreset: (id) => calls.push(id) }), {
    ...io,
    interactive: true,
    patchConsole: false,
    exitOnCtrlC: false,
  });
  try {
    await instance.waitUntilRenderFlush();
    io.stdin.write('p');
    await new Promise((resolve) => setImmediate(resolve));
    await instance.waitUntilRenderFlush();
    assert.ok(plainFrame(io).includes('Anthropics'), `${plainFrame(io)}\n${io.errors()}`);
    io.stdin.write('\r');
    await instance.waitUntilRenderFlush();
    assert.deepEqual(calls, ['anthropics']);
  } finally {
    instance.unmount();
  }
});
test('TUI configuration transfer reviews conflicts before importing selected catalogs', async () => {
  const calls = [];
  const io = terminal();
  const configuration = {
    version: 1,
    catalogs: [
      { id: 'existing', name: 'Existing', url: 'https://github.com/example/existing' },
      { id: 'new', name: 'New', url: 'https://github.com/example/new' },
    ],
  };
  const instance = render(
    screenComponent({
      catalogs: [{ id: 'existing', name: 'Existing', url: 'https://github.com/example/existing' }],
      onImportConfiguration: (value) => {
        calls.push(value);
        return { imported: ['new'], conflicts: [{ catalog: 'existing' }] };
      },
    }),
    { ...io, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );
  try {
    await instance.waitUntilRenderFlush();
    for (const input of ['I', JSON.stringify(configuration), '\x13']) {
      io.stdin.write(input);
      await new Promise((resolve) => setImmediate(resolve));
    }
    await instance.waitUntilRenderFlush();
    const frame = plainFrame(io);
    assert.ok(frame.includes('REVIEW CATALOGS'));
    assert.ok(frame.includes('Already configured'));
    assert.ok(frame.includes('New'));
    io.stdin.write('\x13');
    await new Promise((resolve) => setImmediate(resolve));
    await instance.waitUntilRenderFlush();
    assert.deepEqual(calls, [{ version: 1, catalogs: [configuration.catalogs[1]] }]);
    assert.ok(io.output().includes('Imported 1, ignored 1'));
  } finally {
    instance.unmount();
  }
});

test('TUI import review displays an application rejection', async () => {
  const io = terminal();
  const configuration = { version: 1, catalogs: [{ id: 'new', name: 'New', url: 'https://github.com/example/new' }] };
  const instance = render(
    screenComponent({
      catalogs: [],
      onImportConfiguration: async () => {
        throw new Error('Import denied by host');
      },
    }),
    { ...io, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );
  try {
    await instance.waitUntilRenderFlush();
    for (const input of ['I', JSON.stringify(configuration), '\x13']) {
      io.stdin.write(input);
      await new Promise((resolve) => setImmediate(resolve));
    }
    await instance.waitUntilRenderFlush();
    io.stdin.write('\x13');
    await new Promise((resolve) => setImmediate(resolve));
    await instance.waitUntilRenderFlush();
    assert.ok(io.output().includes('Import denied by host'));
  } finally {
    instance.unmount();
  }
});

test('TUI export action displays the returned configuration JSON', async () => {
  const io = terminal();
  const instance = render(
    screenComponent({
      catalogs: [],
      onExportConfiguration: () => ({ version: 1, catalogs: [] }),
      onCopyConfiguration: async () => {},
    }),
    { ...io, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );
  try {
    await instance.waitUntilRenderFlush();
    io.stdin.write('x');
    await new Promise((resolve) => setImmediate(resolve));
    await instance.waitUntilRenderFlush();
    assert.ok(plainFrame(io).includes('EXPORT CATALOGS'));
    io.stdin.write('\r');
    const frame = (await waitForOutput(io, /Configuration copied to clipboard\./)).replace(/\u001b\[[0-9;]*m/gu, '');
    assert.ok(frame.includes('"version": 1'));
    assert.ok(frame.includes('"catalogs": []'));
  } finally {
    instance.unmount();
  }
});
test('TUI export copies configuration JSON and reports copy failure', async () => {
  const io = terminal();
  const configuration = { version: 1, catalogs: [] };
  const copied = [];
  const instance = render(
    screenComponent({
      catalogs: [],
      onExportConfiguration: () => configuration,
      onCopyConfiguration: async (text) => {
        copied.push(text);
        throw new Error('clipboard denied');
      },
    }),
    { ...io, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );
  try {
    await instance.waitUntilRenderFlush();
    io.stdin.write('x');
    await new Promise((resolve) => setImmediate(resolve));
    await instance.waitUntilRenderFlush();
    io.stdin.write('\r');
    const frame = (await waitForOutput(io, /clipboard denied/)).replace(/\u001b\[[0-9;]*m/gu, '');
    assert.deepEqual(copied, [`${JSON.stringify(configuration, null, 2)}\n`]);
    assert.ok(frame.includes('"catalogs": []'));
  } finally {
    instance.unmount();
  }
});
test('TUI edits an existing Custom catalog without changing its ID', async () => {
  const calls = [];
  const io = terminal();
  const instance = render(
    screenComponent({
      catalogs: [
        {
          id: 'legacy-id',
          name: 'Existing Custom',
          url: 'https://github.com/example/existing',
          setup: 'custom',
          mappings: { skill: 'skills', agent: 'agents', instruction: 'instructions' },
        },
      ],
      selectedId: 'legacy-id',
      onEdit: (id, changes) => calls.push({ id, changes }),
    }),
    { ...io, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );
  try {
    await instance.waitUntilRenderFlush();
    await instance.waitUntilRenderFlush();
    io.stdin.write('e');
    await new Promise((resolve) => setImmediate(resolve));
    await instance.waitUntilRenderFlush();
    assert.ok(plainFrame(io).includes('EDIT CATALOG'));
    io.stdin.write('\r');
    await instance.waitUntilRenderFlush();
    for (const input of ['\r', '\r', 'new-skills', '\r', '\r', '\r']) {
      io.stdin.write(input);
      await new Promise((resolve) => setImmediate(resolve));
    }
    await instance.waitUntilRenderFlush();
    assert.deepEqual(calls, [
      {
        id: 'legacy-id',
        changes: {
          id: 'legacy-id',
          name: 'Existing Custom',
          url: 'https://github.com/example/existing',
          setup: 'custom',
          mappings: { skill: 'skillsnew-skills', agent: 'agents', instruction: 'instructions' },
        },
      },
    ]);
  } finally {
    instance.unmount();
  }
});
