import assert from 'node:assert/strict';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';

import { quiet } from '../../__tests__/quiet.js';

// Ink chooses its color level when it loads, so the level is forced before it is imported.
process.env.FORCE_COLOR = '1';
const { render } = await import('ink');
const { createElement: h } = await import('react');
const { Frame } = await import('../../dashboard/primitives.js');
const { createCatalogManagementScreen } = await import('../index.js');

const catalog = (name, freshness) => ({
  id: name,
  name,
  url: `https://github.com/acme/${name}`,
  setup: 'basic',
  entries: [],
  freshness,
  resourceCount: 1,
  installedCount: 0,
});

async function open(t, { highlighted, ...props }) {
  const stdin = new PassThrough();
  Object.assign(stdin, { isTTY: true, setRawMode: () => {} });
  let frame = '';
  const stdout = new Writable({
    write(chunk, _encoding, callback) {
      const text = chunk.toString();
      if (text.includes('\n')) frame = text;
      callback();
    },
  });
  Object.assign(stdout, { columns: 140, rows: 50, isTTY: true });
  const stderr = new Writable({ write: (_chunk, _encoding, callback) => callback() });
  const Screen = createCatalogManagementScreen();
  const instance = render(h(Frame, { page: 'catalogs', highlighted }, h(Screen, props)), {
    stdin,
    stdout,
    stderr,
    debug: true,
    interactive: true,
    patchConsole: false,
    exitOnCtrlC: false,
  });
  t.after(() => instance.unmount());
  const settle = async () => {
    await quiet();
    await instance.waitUntilRenderFlush();
  };
  await settle();
  const send = async (input) => {
    stdin.write(input);
    await settle();
  };
  return { send, frame: () => frame };
}

// Basic SGR codes: blue background, bright white, green, yellow, gray, cyan and bright red.
const painted = (frame, code, text) => assert.ok(frame.includes(`\x1b[${code}m${text}`), `${text} in ${code}`);

test('statuses, the selected row, actions and dialogs are colored by meaning', async (t) => {
  const catalogs = [
    catalog('first', 'current'),
    catalog('fine', 'current'),
    catalog('late', 'outdated'),
    catalog('gone', 'unavailable'),
  ];
  const screen = await open(t, { catalogs });
  painted(screen.frame(), 32, '   fine');
  painted(screen.frame(), 33, '   late');
  painted(screen.frame(), 90, '   gone');
  painted(screen.frame(), 44, '\x1b[97m›  first');
  painted(screen.frame(), 36, '│ Add catalog │');
  painted(screen.frame(), 91, '│ Remove │');
  await screen.send('\x1b[3~');
  painted(screen.frame(), 33, '┌─ REMOVE CATALOG ');
});

test('the guide marks the catalogs that are not selected, and not the frames', async (t) => {
  const catalogs = [catalog('first', 'current'), catalog('fine', 'current')];
  const screen = await open(t, { catalogs, highlighted: true });
  painted(screen.frame(), 33, '   fine');
  assert.doesNotMatch(screen.frame(), /\x1b\[33m[┌╭]/);
});
