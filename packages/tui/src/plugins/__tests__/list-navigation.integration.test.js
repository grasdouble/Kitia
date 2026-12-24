import assert from 'node:assert/strict';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

import { Box, render } from 'ink';
import { createElement as h, useState } from 'react';

import { waitForOutput } from '../../__tests__/wait-for-output.js';
import { createTerminalPointer, PointerProvider } from '../../dashboard/pointer.js';
import { Frame } from '../../dashboard/primitives.js';
import { renderNativeMarketplaces, renderNativePluginPage } from '../index.js';
import { OfferTable } from '../workspace.js';

const escapes = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;

function terminal() {
  const stdin = new PassThrough();
  stdin.isTTY = true;
  stdin.setRawMode = () => {};
  const chunks = [];
  const stdout = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(chunk.toString());
      callback();
    },
  });
  // Large enough for the offer table to mark its selected row in text.
  Object.assign(stdout, { columns: 140, rows: 50, isTTY: true });
  const stderr = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  const frame = () =>
    (chunks.findLast((chunk) => chunk.replace(escapes, '').includes('\n')) ?? '').replace(escapes, '');
  return { stdin, stdout, stderr, chunks, frame, output: () => chunks.join('').replace(escapes, '') };
}

// Mounts `page` with pointer support; `selected` reads the marked row, `arrow` and `wheel` drive the list.
async function mount(t, page, { title, row }) {
  const io = terminal();
  const root = { current: null };
  const pointer = createTerminalPointer(io.stdin, io.stdout, root);
  const instance = render(
    h(
      PointerProvider,
      { value: pointer.regions },
      h(Box, { ref: root, flexDirection: 'column' }, h(Frame, { page: 'marketplace' }, page)),
    ),
    {
      stdin: pointer.input,
      stdout: io.stdout,
      stderr: io.stderr,
      interactive: true,
      patchConsole: false,
      exitOnCtrlC: false,
    },
  );
  t.after(() => {
    instance.unmount();
    pointer.close();
  });
  const send = async (input) => {
    io.stdin.write(input);
    await delay(60);
  };
  await waitForOutput(io, row);
  await delay(60);
  return {
    press: send,
    selected: () => io.frame().match(row)?.[1],
    arrow: (direction) => send(direction < 0 ? '\x1b[A' : '\x1b[B'),
    async wheel(direction) {
      const lines = io.frame().split('\n');
      const y = lines.findIndex((line) => line.includes(title));
      assert.notEqual(y, -1, `"${title}" is not on screen:\n${io.frame()}`);
      await send(`\x1b[<${direction < 0 ? 64 : 65};${lines[y].indexOf(title) + 1};${y + 1}M`);
    },
  };
}

test('Installed native plugins wrap with the arrows and stop at both ends with the wheel', async (t) => {
  const plugins = ['alpha', 'bravo', 'charlie'].map((name) => ({
    client: 'claude',
    id: `${name}@team`,
    scope: 'user',
    operations: [],
  }));
  const list = await mount(t, renderNativePluginPage({ clients: [{ client: 'claude' }], plugins }), {
    title: 'PLUGINS',
    row: /› +(\w+)@team/,
  });

  await list.arrow(-1);
  assert.equal(list.selected(), 'charlie');
  await list.arrow(1);
  assert.equal(list.selected(), 'alpha');
  await list.wheel(-1);
  assert.equal(list.selected(), 'alpha');
  for (let notch = 0; notch < 4; notch += 1) await list.wheel(1);
  assert.equal(list.selected(), 'charlie');
});

test('Marketplace management stops at both ends with the arrows and follows the wheel', async (t) => {
  const registrations = ['alpha', 'bravo', 'charlie'].map((name) => ({
    client: 'claude',
    registrationId: name,
    recognizedId: `vendor:${name}`,
    name,
    source: `https://github.com/acme/${name}`,
  }));
  const data = { registrations, discovered: [], unavailable: [], empty: [] };
  const list = await mount(
    t,
    renderNativeMarketplaces({ clients: ['claude'], data, load: async () => data, confirmMutations: true }),
    { title: 'MANAGE MARKETPLACES', row: /› +(alpha|bravo|charlie)\b/ },
  );

  await list.arrow(-1);
  assert.equal(list.selected(), 'alpha');
  await list.wheel(1);
  assert.equal(list.selected(), 'bravo');
  for (let notch = 0; notch < 4; notch += 1) await list.wheel(1);
  assert.equal(list.selected(), 'charlie');
  await list.arrow(1);
  assert.equal(list.selected(), 'charlie');
});

test('Marketplace offers stop at both ends with the arrows and follow the wheel', async (t) => {
  const rows = ['alpha', 'bravo', 'charlie'].map((name) => ({
    key: name,
    name,
    offers: [{ plugin: { client: 'claude' } }],
  }));
  function Offers() {
    const [selected, select] = useState('alpha');
    return h(OfferTable, {
      rows,
      selected: rows.find(({ key }) => key === selected),
      label: ({ name }) => name,
      onSelect: select,
    });
  }
  const list = await mount(t, h(Offers), { title: 'MARKETPLACE OFFERS', row: /› +(alpha|bravo|charlie)\b/ });

  await list.arrow(-1);
  assert.equal(list.selected(), 'alpha');
  await list.wheel(1);
  assert.equal(list.selected(), 'bravo');
  for (let notch = 0; notch < 4; notch += 1) await list.wheel(1);
  assert.equal(list.selected(), 'charlie');
  await list.arrow(1);
  assert.equal(list.selected(), 'charlie');
});

test('Marketplace management arrows move the selection while searching', async (t) => {
  const registrations = ['alpha', 'bravo', 'charlie'].map((name) => ({
    client: 'claude',
    registrationId: name,
    recognizedId: `vendor:${name}`,
    name,
    source: `https://github.com/acme/${name}`,
  }));
  const data = { registrations, discovered: [], unavailable: [], empty: [] };
  for (const onBack of [() => {}, undefined]) {
    const list = await mount(
      t,
      renderNativeMarketplaces({ clients: ['claude'], data, load: async () => data, onBack }),
      { title: 'MANAGE MARKETPLACES', row: /› +(alpha|bravo|charlie)\b/ },
    );
    await list.press('f');
    await list.arrow(1);
    assert.equal(list.selected(), 'bravo', `${onBack ? 'dashboard' : 'standalone'} view`);
  }
});
