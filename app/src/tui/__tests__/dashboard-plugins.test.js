'use strict';

const assert = require('node:assert/strict');
const { PassThrough } = require('node:stream');
const { test } = require('node:test');
const { waitForDashboardFrame } = require('./dashboard-frames.js');

test('dashboard confirms activation on the selected native scope and leaves other clients alone', async (t) => {
  const { runDashboard } = await import('../dashboard.mts');
  const { createPluginManager } = require('../../application/plugins.ts');
  const input = Object.assign(new PassThrough(), { isTTY: true, setRawMode() {}, ref() {}, unref() {} });
  const output = Object.assign(new PassThrough(), { isTTY: true, columns: 120, rows: 35 });
  let rendered = '';
  output.on('data', (chunk) => {
    rendered += chunk;
  });
  const mutations = [];
  const plugins = createPluginManager('/fixture', async (client, args) => {
    const result = (value) => ({ ok: true, stdout: JSON.stringify(value), stderr: '' });
    if (args[0] === 'list') {
      if (client === 'omp') return result({ npm: [], marketplace: [] });
      if (client === 'copilot') return result([{ name: 'review', marketplace: 'team', enabled: true }]);
      return result([{ id: 'review@team', scope: 'project', enabled: false }]);
    }
    if (args[0] === 'marketplace')
      return client === 'omp'
        ? { ok: true, stdout: 'No marketplaces configured', stderr: '' }
        : result([{ name: 'team', source: 'directory', path: '/fixture/.agents' }]);
    if (args.includes('--help')) return { ok: true, stdout: '--json --scope', stderr: '' };
    mutations.push([client, args]);
    return result({ outcome: 'ok', message: 'Native fixture enabled the plugin' });
  });
  const done = runDashboard([], input, output, [], { plugins });
  t.after(async () => {
    input.destroy();
    await done;
    output.destroy();
  });
  const wait = (text, start) =>
    waitForDashboardFrame(
      output,
      () => rendered,
      (frame) => frame.includes(text),
      text,
      start,
    );
  await wait('Plugins (G)');
  input.write('g');
  await wait('GitHub Copilot CLI · review@team');
  input.write('e');
  const review = await wait('Y Confirm');
  assert.match(review, /Client: Claude Code/);
  assert.match(review, /Scope: project/);
  assert.match(review, /Components: Unknown/);
  assert.deepEqual(mutations, []);
  const second = rendered.length;
  input.write('\u001b');
  await wait('GitHub Copilot CLI · review@team', second);
  assert.deepEqual(mutations, []);
  input.write('e');
  await wait('Y Confirm');
  input.write('y');
  await wait('Native fixture enabled the plugin');
  assert.deepEqual(mutations, [['claude', ['enable', 'review@team', '--scope', 'project', '--json']]]);
  input.write('q');
  assert.equal(await done, true);
});
