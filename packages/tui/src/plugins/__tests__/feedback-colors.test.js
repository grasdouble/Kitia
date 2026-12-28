import assert from 'node:assert/strict';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';

import { quiet } from '../../__tests__/quiet.js';

// Ink chooses its color level when it loads, so the level is forced before it is imported.
process.env.FORCE_COLOR = '1';
const { render } = await import('ink');
const { createElement: h } = await import('react');
const { Frame } = await import('../../dashboard/primitives.js');
const { initialInventoryView } = await import('@grasdouble/kitia-react-ui/dashboard');
const { MarketTable } = await import('../browser.js');
const { InstalledPlugins } = await import('../installed.js');
const { PluginReview } = await import('../review.js');

async function open(t, element) {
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
  const options = { debug: true, interactive: true, patchConsole: false, exitOnCtrlC: false };
  const instance = render(element, { stdin, stdout, stderr, ...options });
  t.after(() => instance.unmount());
  const settle = async () => {
    await quiet();
    await instance.waitUntilRenderFlush();
  };
  await settle();
  return {
    async send(input) {
      stdin.write(input);
      await settle();
    },
    row: (text) => frame.split('\n').find((line) => line.includes(text)) ?? '',
    frame: () => frame,
  };
}

// Basic SGR codes: 32 green, 33 yellow and 91 bright red.
const inspected = { title: 'RESULT', lines: ['done'], onClose() {} };
for (const [name, props, color] of [
  ['a finished change', { tone: 'success' }, 32],
  ['a failed change', { tone: 'danger' }, 91],
  ['a question', { tone: 'warning', action: { label: 'Uninstall', tone: 'danger' }, onAccept() {} }, 33],
]) {
  test(`${name} has the frame of its tone`, async (t) => {
    const page = await open(t, h(Frame, { page: 'marketplace' }, h(PluginReview, { ...inspected, ...props })));
    assert.match(page.row('RESULT'), new RegExp(`\\x1b\\[${color}m`));
  });
}

test('the selected offer is highlighted, and the list is one Tab stop', async (t) => {
  const rows = ['alpha', 'beta', 'gamma'].map((name) => ({
    key: name,
    name,
    offers: [{ market: { client: 'claude' }, plugin: { client: 'claude', id: `${name}@team` } }],
  }));
  const table = h(MarketTable, {
    title: 'MARKETPLACE OFFERS',
    heading: 'PLUGIN',
    rows,
    selected: rows[1],
    marketsOf: ({ offers }) => offers.map(({ market }) => market),
    onSelect() {},
  });
  const page = await open(t, h(Frame, { page: 'marketplace' }, table));
  const highlighted = () => rows.filter(({ name }) => page.row(name).includes('\x1b[44m')).map(({ name }) => name);
  assert.deepEqual(highlighted(), ['beta']);
  assert.match(page.row('beta'), /› beta/);
  await page.send('\t');
  await page.send('\t');
  assert.deepEqual(highlighted(), ['beta']);
});

test('the kind of the selected plugin is magenta, and its fields have white labels and gray values', async (t) => {
  const plugins = [{ client: 'claude', id: 'review@team', scope: 'user', installed: true, operations: [] }];
  const page = await open(
    t,
    h(
      Frame,
      { page: 'marketplace' },
      h(InstalledPlugins, {
        inventory: { plugins, clients: [] },
        scope: 'user',
        view: initialInventoryView,
        setView() {},
      }),
    ),
  );
  assert.ok(page.frame().includes('\x1b[35mplugin'), page.frame());
  assert.match(page.frame(), /\x1b\[37m(?:\x1b\[\d+m)*CLIENT/);
  assert.ok(page.frame().includes('\x1b[90mClaude Code'), page.frame());
});
