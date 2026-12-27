import assert from 'node:assert/strict';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

// Ink chooses its color level when it loads, so the level is forced before it is imported.
process.env.FORCE_COLOR = '1';
const { render } = await import('ink');
const { createElement: h } = await import('react');
const { Frame } = await import('../../dashboard/primitives.js');
const { renderNativePluginPage } = await import('../index.js');
const { OfferTable } = await import('../workspace.js');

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
    await delay(40);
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

// Basic SGR codes: green, gray and bright red.
const outcomes = [
  ['a Claude result', () => ({ ok: true, message: 'Updated to 2.0.0' }), 32, 'Complete · Updated to 2.0.0'],
  [
    'the output of another client',
    () => ({ stdout: 'Updated\n  one plugin\n', stderr: '' }),
    32,
    'Complete · Updated one plugin',
  ],
  ['a change without output', () => undefined, 32, 'Complete'],
  ['a cancelled change', () => ({ cancelled: true }), 90, 'Cancelled'],
];
for (const [name, onAction, color, text] of outcomes) {
  test(`${name} is told in words, never as data`, async (t) => {
    const plugins = [{ client: 'claude', id: 'review@team', scope: 'user', operations: ['update'] }];
    const page = await open(t, renderNativePluginPage({ clients: ['claude'], plugins, onAction }));
    await page.send('1');
    assert.ok(page.frame().includes(`\x1b[${color}mupdate review@team: ${text}\x1b[39m`), page.frame());
    assert.doesNotMatch(page.frame(), /[{}]|undefined/);
  });
}

test('a failed change is told in the danger color', async (t) => {
  const plugins = [{ client: 'claude', id: 'review@team', scope: 'user', operations: ['update'] }];
  const onAction = async () => {
    throw new Error('policy denied');
  };
  const page = await open(t, renderNativePluginPage({ clients: ['claude'], plugins, onAction }));
  await page.send('1');
  assert.ok(page.frame().includes('\x1b[91mPlugin action failed: policy denied'), page.frame());
});

test('the offer that holds the focus is highlighted, and stays apart from the selected one', async (t) => {
  const rows = ['alpha', 'beta', 'gamma'].map((name) => ({
    key: name,
    name,
    offers: [{ plugin: { client: 'claude', id: `${name}@team` } }],
  }));
  const table = h(OfferTable, { rows, selected: rows[0], label: ({ name }) => name, onSelect() {} });
  const page = await open(t, h(Frame, { page: 'marketplace' }, table));
  const [selected, focused] = ['\x1b[44m', '\x1b[46m'];
  const highlight = () =>
    rows.map(({ name }) =>
      page.row(name).includes(focused) ? 'focus' : page.row(name).includes(selected) ? 'selected' : '',
    );
  assert.deepEqual(highlight(), ['selected', '', '']);
  await page.send('\t');
  assert.deepEqual(highlight(), ['focus', '', '']);
  assert.match(page.row('alpha'), /› alpha/);
  await page.send('\t');
  assert.deepEqual(highlight(), ['selected', 'focus', '']);
  await page.send('\t');
  assert.deepEqual(highlight(), ['selected', '', 'focus']);
});
