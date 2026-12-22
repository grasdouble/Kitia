import assert from 'node:assert/strict';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';

import { render } from 'ink';

import {
  listNativeMarketplaces,
  registerNativeMarketplaceCommand,
  refreshNativeMarketplaceCommand,
  removeNativeMarketplaceCommand,
  renderNativeMarketplaces,
} from '../index.js';

test('TUI marketplace operations use loaded registrations, report partial outcomes, and mutate one exact client', async () => {
  const calls = [];
  const marketplaceClients = Object.fromEntries(
    ['claude', 'copilot', 'omp'].map((client) => [
      client,
      {
        async listMarketplaces() {
          calls.push(['list', client]);
          return client === 'copilot' ? [] : [{ client, name: `${client} source`, registrationId: `${client}-1` }];
        },
        async register(source) {
          calls.push(['register', client, source.id]);
          if (client === 'omp') throw Error('offline');
          return { registrationId: `${client}-new` };
        },
        async refresh(id) {
          calls.push(['refresh', client, id]);
          return 'refreshed';
        },
        async remove(id) {
          calls.push(['remove', client, id]);
          return 'removed';
        },
      },
    ]),
  );
  const listed = await listNativeMarketplaces(['claude', 'copilot', 'omp'], {
    marketplaceClients,
    async discoverSources() {
      return [{ recognizedId: 'vendor:new', name: 'New', catalog: 'team' }];
    },
  });
  assert.deepEqual(listed.empty, ['copilot']);
  assert.deepEqual(listed.discovered, [{ recognizedId: 'vendor:new', name: 'New', catalog: 'team' }]);
  assert.deepEqual(
    listed.registrations.map(({ client }) => client),
    ['claude', 'omp'],
  );
  const results = await registerNativeMarketplaceCommand({ id: 'vendor:tools' }, ['claude', 'omp'], {
    marketplaceClients,
  });
  assert.deepEqual(
    results.map(({ ok }) => ok),
    [true, false],
  );
  await refreshNativeMarketplaceCommand('omp', 'omp-1', { marketplaceClients });
  await removeNativeMarketplaceCommand('claude', 'claude-1', { marketplaceClients });
  assert.deepEqual(calls.slice(-2), [
    ['refresh', 'omp', 'omp-1'],
    ['remove', 'claude', 'claude-1'],
  ]);
});

test('TUI marketplace screen shows the same grouped source states and action placement as Web', async () => {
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
  stdout.columns = 100;
  stdout.rows = 30;
  stdout.isTTY = true;
  const stderr = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  const browseCalls = [];
  const registration = { client: 'claude', registrationId: 'reg-c', recognizedId: 'vendor:tools', name: 'Tools' };
  const instance = render(
    renderNativeMarketplaces({
      title: 'Marketplaces',
      clients: ['claude', 'copilot', 'omp'],
      data: {
        registrations: [registration],
        discovered: [
          { recognizedId: 'vendor:tools', name: 'Tools', catalog: 'team' },
          { recognizedId: 'vendor:new', name: 'New', catalog: 'team' },
        ],
        unavailable: [{ client: 'copilot' }],
        empty: ['omp'],
      },
      load: async () => ({
        registrations: [registration],
        discovered: [
          { recognizedId: 'vendor:tools', name: 'Tools', catalog: 'team' },
          { recognizedId: 'vendor:new', name: 'New', catalog: 'team' },
        ],
        unavailable: [{ client: 'copilot' }],
        empty: ['omp'],
      }),
      register() {},
      refresh() {},
      remove() {},
      async browse(sourceId, registrations) {
        browseCalls.push([sourceId, registrations]);
        return {
          offers: [{ id: 'Review@Tools', name: 'Review Tools' }],
          empty: [{ client: 'omp', name: 'Empty' }],
          unavailable: [{ client: 'copilot', name: 'Unavailable', error: 'offline' }],
        };
      },
    }),
    { stdin, stdout, stderr, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );
  try {
    await instance.waitUntilRenderFlush();
    stdin.write('6');
    await instance.waitUntilRenderFlush();
    await new Promise((resolve) => setImmediate(resolve));
    await instance.waitUntilRenderFlush();
    assert.deepEqual(browseCalls, [['vendor:tools', [registration]]]);
    const frame = output.replace(/\u001b\[[0-9;]*m/g, '');
    assert.match(frame, /Native marketplace offers/);
    assert.match(frame, /Review Tools/);
    assert.match(frame, /Oh My Pi: Empty/);
    assert.match(frame, /Copilot: Unavailable · offline/);
    assert.match(frame, /Search:/);
    assert.match(frame, /Tools · team · Claude/);
    assert.match(frame, /New · team · unregistered/);
    assert.match(frame, /Reload marketplaces: L/);
    assert.match(frame, /\[\s\] Claude/);
    assert.match(frame, /Register selected clients/);
    assert.ok(frame.indexOf('Search:') < frame.indexOf('Sort by:'));
    assert.ok(frame.indexOf('Sort by:') < frame.indexOf('Reload marketplaces: L'));
    assert.match(frame, /Copilot unavailable/);
    assert.match(frame, /Oh My Pi has no registered marketplaces/);
  } finally {
    instance.unmount();
  }
});
