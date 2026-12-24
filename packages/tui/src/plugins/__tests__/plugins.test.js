import assert from 'node:assert/strict';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';

import { createMarketplaceDashboard } from '@grasdouble/kitia-react-ui/dashboard';
import { render } from 'ink';
import { createElement as h } from 'react';

import { waitForOutput } from '../../__tests__/wait-for-output.js';
import * as primitives from '../../dashboard/primitives.js';
import { DetailsPane, Workspace } from '../../dashboard/workspace.js';
import {
  listNativeMarketplaces,
  registerNativeMarketplaceCommand,
  refreshNativeMarketplaceCommand,
  removeNativeMarketplaceCommand,
  renderNativeMarketplaces,
  renderNativePluginPage,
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
  stdout.columns = 140;
  stdout.rows = 50;
  stdout.isTTY = true;
  const stderr = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  const browseCalls = [];
  const registration = {
    client: 'claude',
    registrationId: 'reg-c',
    recognizedId: 'vendor:tools',
    name: 'Tools',
    source: 'https://github.com/acme/tools',
  };
  const instance = render(
    renderNativeMarketplaces({
      title: 'Marketplaces',
      clients: ['claude', 'copilot', 'omp'],
      data: {
        registrations: [registration],
        discovered: [
          { recognizedId: 'vendor:tools', name: 'Tools', catalog: 'team' },
          {
            recognizedId: 'vendor:new',
            name: 'New',
            catalog: 'team',
            source: 'https://github.com/acme/new',
          },
        ],
        unavailable: [{ client: 'copilot' }],
        empty: ['omp'],
      },
      load: async () => ({
        registrations: [registration],
        discovered: [
          { recognizedId: 'vendor:tools', name: 'Tools', catalog: 'team' },
          {
            recognizedId: 'vendor:new',
            name: 'New',
            catalog: 'team',
            source: 'https://github.com/acme/new',
          },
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
  // Outside the dashboard frame the panes are as tall as their table: page through the Details pane.
  const readDetails = async () => {
    for (let page = 0; page < 8; page += 1) {
      stdin.write('\u001b[6~');
      await instance.waitUntilRenderFlush();
    }
  };
  try {
    await instance.waitUntilRenderFlush();
    await readDetails();
    stdin.write('\u001b[B');
    await instance.waitUntilRenderFlush();
    await readDetails();
    stdin.write('1');
    await instance.waitUntilRenderFlush();
    await new Promise((resolve) => setImmediate(resolve));
    await instance.waitUntilRenderFlush();
    assert.deepEqual(browseCalls, [['vendor:tools', [registration]]]);
    const frame = output.replace(/\u001b\[[0-9;]*m/g, '');
    assert.match(frame, /MANAGE MARKETPLACES/);
    assert.match(frame, /DETAILS/);
    assert.match(frame, /Native marketplace offers/);
    assert.match(frame, /Review Tools/);
    assert.match(frame, /Oh My Pi: Empty/);
    assert.match(frame, /Copilot: Unavailable · offline/);
    assert.match(frame, /Search:/);
    assert.match(frame, /Tools · team · Claude/);
    assert.match(frame, /https:\/\/github\.com\/acme\/tools/);
    assert.match(frame, /New · team · unregistered/);
    assert.match(frame, /https:\/\/github\.com\/acme\/new/);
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

test('native marketplace registration form confirms a raw source for selected clients', async () => {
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
  const stderr = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  const registered = [];
  const data = { registrations: [], discovered: [], unavailable: [], empty: ['claude'] };
  const instance = render(
    renderNativeMarketplaces({
      clients: ['claude'],
      data,
      async load() {
        return data;
      },
      async register(source, clients) {
        registered.push([source, clients]);
        return [{ client: 'claude', ok: true }];
      },
      async refresh() {},
      async remove() {},
      async browse() {},
      confirmMutations: true,
    }),
    { stdin, stdout, stderr, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );
  try {
    await instance.waitUntilRenderFlush();
    stdin.write('a');
    await instance.waitUntilRenderFlush();
    assert.match(output.replace(/\u001b\[[0-9;]*m/g, ''), /Register marketplace/);
    stdin.write('https://example.test/team');
    await instance.waitUntilRenderFlush();
    stdin.write('\t');
    await instance.waitUntilRenderFlush();
    stdin.write('1');
    await instance.waitUntilRenderFlush();
    stdin.write('\r');
    await instance.waitUntilRenderFlush();
    await new Promise((resolve) => setImmediate(resolve));
    await instance.waitUntilRenderFlush();
    assert.deepEqual(registered, []);
    stdin.write('y');
    await instance.waitUntilRenderFlush();
    await new Promise((resolve) => setImmediate(resolve));
    await instance.waitUntilRenderFlush();
    assert.deepEqual(registered, [['https://example.test/team', ['claude']]]);
  } finally {
    instance.unmount();
  }
});

test('registration source typing owns the dialog shortcuts, such as q', async () => {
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
  const stderr = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  const registered = [];
  const data = { registrations: [], discovered: [], unavailable: [], empty: ['claude'] };
  const marketplaces = renderNativeMarketplaces({
    clients: ['claude'],
    data,
    async load() {
      return data;
    },
    async register(source, clients) {
      registered.push([source, clients]);
      return [{ client: 'claude', ok: true }];
    },
    async refresh() {},
    async remove() {},
    async browse() {},
    confirmMutations: true,
  });
  const instance = render(h(primitives.Frame, {}, marketplaces), {
    stdin,
    stdout,
    stderr,
    interactive: true,
    patchConsole: false,
    exitOnCtrlC: false,
  });
  try {
    await instance.waitUntilRenderFlush();
    stdin.write('a');
    await instance.waitUntilRenderFlush();
    assert.match(output.replace(/\u001b\[[0-9;]*m/g, ''), /Register marketplace/);
    for (const character of 'https://example.test/quality') {
      stdin.write(character);
      await instance.waitUntilRenderFlush();
    }
    stdin.write('\t');
    await instance.waitUntilRenderFlush();
    stdin.write('1');
    await instance.waitUntilRenderFlush();
    stdin.write('\r');
    await instance.waitUntilRenderFlush();
    await new Promise((resolve) => setImmediate(resolve));
    await instance.waitUntilRenderFlush();
    assert.deepEqual(registered, []);
    stdin.write('y');
    await instance.waitUntilRenderFlush();
    await new Promise((resolve) => setImmediate(resolve));
    await instance.waitUntilRenderFlush();
    assert.deepEqual(registered, [['https://example.test/quality', ['claude']]]);
  } finally {
    instance.unmount();
  }
});

test('marketplace offers expose a separate details and scoped native install path', async () => {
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
  const stderr = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  const registration = {
    client: 'claude',
    registrationId: 'claude-team',
    recognizedId: 'vendor:team',
    name: 'Team',
    source: 'demo/team',
  };
  const offer = {
    market: registration,
    plugin: {
      id: 'review@team',
      name: 'Review',
      client: 'claude',
      marketplace: 'Team',
      description: 'Review native changes',
      version: '1.2.0',
      provenance: 'demo/team',
    },
  };
  function OfferInstall({ offer: selected, scope }) {
    return h(
      primitives.Box,
      null,
      h(primitives.Heading, null, 'NATIVE INSTALL TARGETS'),
      h(primitives.Text, null, `${selected.plugin.id} · ${scope}`),
    );
  }
  const Marketplace = createMarketplaceDashboard(
    {
      ...primitives,
      Workspace,
      DetailsPane,
      NativeInventory: ({ plugins }) => h(primitives.Text, null, `${plugins.length} installed`),
      Manager: () => null,
      Contribution: () => null,
      MarketplacePanel: ({ children }) => h(primitives.Box, null, children),
      terminalLayout: true,
      OfferInstallFrame: ({ children, onClose }) =>
        h(primitives.DashboardOverlay, null, h(primitives.Dialog, { title: 'INSTALL OPTIONS', onClose }, children)),
    },
    {
      marketplaces: async () => ({ registrations: [registration], discovered: [], empty: [], unavailable: [] }),
      manager: {
        clients: ['claude'],
        browse: async () => ({}),
        register: async () => [],
        refresh: async () => {},
        remove: async () => {},
      },
      inventory: async () => ({ plugins: [], clients: [{ client: 'claude', issues: [] }] }),
      offers: async () => ({ offers: [offer], empty: [], unavailable: [] }),
      previewOffer: async () => ({ audit: { complete: true, findings: [] } }),
      OfferInstall,
    },
  );
  const dashboard = h(primitives.Frame, null, h(Marketplace, { scope: 'project', switchScope() {}, active: true }));
  const instance = render(dashboard, {
    stdin,
    stdout,
    stderr,
    interactive: true,
    patchConsole: false,
    exitOnCtrlC: false,
  });
  try {
    await instance.waitUntilRenderFlush();
    await new Promise((resolve) => setImmediate(resolve));
    await instance.waitUntilRenderFlush();
    stdin.write('a');
    await instance.waitUntilRenderFlush();
    await waitForOutput({ output: () => output }, /Review native changes/);
    await instance.waitUntilRenderFlush();
    assert.match(output.replace(/\u001b\[[0-9;]*m/g, ''), /MARKETPLACE OFFERS/);
    assert.match(output.replace(/\u001b\[[0-9;]*m/g, ''), /DETAILS/);
    assert.match(output.replace(/\u001b\[[0-9;]*m/g, ''), /Review native changes/);
    stdin.write('1');
    await instance.waitUntilRenderFlush();
    assert.doesNotMatch(output.replace(/\u001b\[[0-9;]*m/g, ''), /Install options|Install scope/);
    stdin.write('n');
    await instance.waitUntilRenderFlush();
    await new Promise((resolve) => setImmediate(resolve));
    await instance.waitUntilRenderFlush();
    const frame = output.replace(/\u001b\[[0-9;]*m/g, '');
    assert.match(frame, /Install options/);
    assert.match(frame, /Install scope/);
    assert.match(frame, /NATIVE INSTALL TARGETS/);
    assert.match(frame, /review@team · project/);
  } finally {
    instance.unmount();
  }
});

test('native plugin action requires consent and exact digest entry before retrying Claude', async () => {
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
  const stderr = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  const digest = 'f'.repeat(64);
  const calls = [];
  const instance = render(
    renderNativePluginPage({
      clients: [{ client: 'claude', issues: ['Marketplaces unavailable: offline'] }],
      plugins: [{ client: 'claude', id: 'review@team', scope: 'user', operations: ['update'] }],
      marketplaceClients: {
        claude: {
          async updatePlugin(...args) {
            calls.push(args);
            return args.at(-1) === digest
              ? { ok: true, message: 'updated' }
              : { ok: false, approval: { digest, command: 'claude plugin update review@team' } };
          },
        },
      },
    }),
    { stdin, stdout, stderr, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );
  try {
    await instance.waitUntilRenderFlush();
    assert.match(output, /Claude Code: Marketplaces unavailable: offline/);
    stdin.write('2');
    await instance.waitUntilRenderFlush();
    stdin.write('y');
    await instance.waitUntilRenderFlush();
    await new Promise((resolve) => setImmediate(resolve));
    await instance.waitUntilRenderFlush();
    assert.match(output.replace(/\u001b\[[0-9;]*m/g, ''), /Type this exact SHA-256 digest/);
    stdin.write(digest);
    await instance.waitUntilRenderFlush();
    stdin.write('\r');
    await instance.waitUntilRenderFlush();
    await new Promise((resolve) => setImmediate(resolve));
    await instance.waitUntilRenderFlush();
    assert.deepEqual(calls, [
      ['review@team', 'user', undefined],
      ['review@team', 'user', undefined, digest],
    ]);
    assert.match(output.replace(/\u001b\[[0-9;]*m/g, ''), /updated/);
  } finally {
    instance.unmount();
  }
});

test('TUI catalog package target selection persists checked client and default scope', async () => {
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
  const stderr = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  let applied;
  const group = {
    id: 'review@claude',
    name: 'Review',
    offers: [{ id: 'review@claude', name: 'Review', client: 'claude' }],
  };
  const instance = render(
    renderNativePluginPage({
      group,
      onInstall(_group, targets) {
        applied = targets;
      },
    }),
    { stdin, stdout, stderr, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );
  try {
    await instance.waitUntilRenderFlush();
    stdin.write('1');
    await instance.waitUntilRenderFlush();
    stdin.write('3');
    await instance.waitUntilRenderFlush();
    await new Promise((resolve) => setImmediate(resolve));
    await instance.waitUntilRenderFlush();
    assert.deepEqual(
      applied,
      [{ client: 'claude', id: 'review@claude', scope: 'user' }],
      output.replace(/\u001b\[[0-9;]*m/g, ''),
    );
    assert.match(output.replace(/\u001b\[[0-9;]*m/g, ''), /Install selected targets/);
  } finally {
    instance.unmount();
  }
});
