import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';

import { createInventoryDirectory } from '@grasdouble/kitia-node-adapters/inventory';
import { render } from 'ink';

import { renderInventory, scanInventoryScope } from '../src/inventory/index.js';

test('TUI inventory scope scan uses the selected Project root', async () => {
  let scannedRoot;
  const result = await scanInventoryScope('project', {
    async list(root) {
      scannedRoot = root;
      return [{ name: 'first', isDirectory: true }];
    },
  });

  assert.equal(scannedRoot, process.cwd());
  assert.deepEqual(result, { scope: 'project', items: ['first'] });
});

test('mounted TUI inventory preserves control order and routes scope, filter, and rescan keys', async () => {
  const calls = [];
  let rendered = '';
  const stdin = new PassThrough();
  stdin.isTTY = true;
  stdin.setRawMode = () => {};
  const stdout = new Writable({
    write(chunk, _encoding, callback) {
      rendered += chunk.toString();
      callback();
    },
  });
  stdout.columns = 80;
  stdout.rows = 24;
  stdout.isTTY = true;
  const stderr = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  const instance = render(
    renderInventory({
      scope: 'user',
      onScopeChange: (scope) => calls.push(['scope', scope]),
      filter: '',
      onFilterChange: (filter) => calls.push(['filter', filter]),
      items: ['Alpha skill', 'Beta agent'],
      onRefresh: () => calls.push(['refresh']),
      state: 'ready',
    }),
    { stdin, stdout, stderr, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );

  try {
    await instance.waitUntilRenderFlush();
    const frame = rendered.replace(/\u001b\[[0-9;]*m/g, '');
    assert.ok(frame.indexOf('Inventory') < frame.indexOf('Scope: User'));
    assert.ok(frame.indexOf('Scope: User') < frame.indexOf('Filter:'));
    assert.ok(frame.indexOf('Filter:') < frame.indexOf('Rescan inventory'), frame);
    assert.ok(frame.indexOf('Rescan inventory') < frame.indexOf('Alpha skill'));

    stdin.write('f');
    await new Promise((resolve) => setImmediate(resolve));
    stdin.write('alp');
    await new Promise((resolve) => setImmediate(resolve));
    stdin.write('\r');
    await new Promise((resolve) => setImmediate(resolve));
    stdin.write('2');
    await new Promise((resolve) => setImmediate(resolve));
    stdin.write('r');
    await instance.waitUntilRenderFlush();

    assert.ok(calls.some(([type, value]) => type === 'filter' && value === 'alp'));
    assert.ok(calls.some(([type, value]) => type === 'scope' && value === 'project'));
    assert.ok(calls.some(([type]) => type === 'refresh'));
  } finally {
    instance.unmount();
  }
});
test('TUI scope changes rescan the corresponding Project or User root', async () => {
  const calls = [];
  const stdin = new PassThrough();
  stdin.isTTY = true;
  stdin.setRawMode = () => {};
  const stdout = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  stdout.columns = 80;
  stdout.rows = 24;
  stdout.isTTY = true;
  const stderr = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  const instance = render(
    renderInventory({
      scope: 'project',
      inventoryDirectory: {
        async list(root) {
          calls.push(root);
          return [];
        },
      },
      filter: '',
      items: [],
    }),
    { stdin, stdout, stderr, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );

  try {
    await new Promise((resolve) => setTimeout(resolve, 20));
    stdin.write('1');
    await new Promise((resolve) => setTimeout(resolve, 20));

    assert.deepEqual(calls, [process.cwd(), homedir()]);
  } finally {
    instance.unmount();
  }
});
test('TUI ignores a stale Project result after switching to User', async () => {
  let completeProjectScan;
  const projectScan = new Promise((resolve) => (completeProjectScan = resolve));
  const calls = [];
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
  stdout.columns = 80;
  stdout.rows = 24;
  stdout.isTTY = true;
  const stderr = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  const instance = render(
    renderInventory({
      scope: 'project',
      inventoryDirectory: {
        list(root) {
          calls.push(root);
          return root === process.cwd() ? projectScan : Promise.resolve([{ name: 'user-only', isDirectory: true }]);
        },
      },
      filter: '',
      items: [],
    }),
    { stdin, stdout, stderr, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );

  try {
    await new Promise((resolve) => setTimeout(resolve, 10));
    stdin.write('1');
    await new Promise((resolve) => setTimeout(resolve, 20));
    completeProjectScan([{ name: 'project-only', isDirectory: true }]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    await instance.waitUntilRenderFlush();

    assert.deepEqual(calls, [process.cwd(), homedir()]);
    assert.ok(!rendered.includes('project-only'));
  } finally {
    instance.unmount();
  }
});
test('TUI rescan reads new directories from its selected root', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-tui-inventory-'));
  const calls = [];
  let rendered = '';
  const stdin = new PassThrough();
  stdin.isTTY = true;
  stdin.setRawMode = () => {};
  const stdout = new Writable({
    write(chunk, _encoding, callback) {
      rendered += chunk.toString();
      callback();
    },
  });
  stdout.columns = 80;
  stdout.rows = 24;
  stdout.isTTY = true;
  const stderr = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });

  try {
    await mkdir(join(root, 'first'));
    const instance = render(
      renderInventory({
        scope: 'project',
        root,
        inventoryDirectory: createInventoryDirectory(),
        items: ['first'],
        filter: '',
        onScopeChange: () => {},
        onFilterChange: () => {},
        onRefresh: () => calls.push('refresh'),
        state: 'ready',
      }),
      { stdin, stdout, stderr, interactive: true, patchConsole: false, exitOnCtrlC: false },
    );

    try {
      await instance.waitUntilRenderFlush();
      await mkdir(join(root, 'second'));
      stdin.write('r');
      await new Promise((resolve) => setTimeout(resolve, 20));
      await instance.waitUntilRenderFlush();
      assert.ok(rendered.includes('second'));
    } finally {
      instance.unmount();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
