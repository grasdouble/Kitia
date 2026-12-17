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
test('Browse groups same-source plugin targets, shows per-client state, and installs only the chosen client', async (t) => {
  const { runDashboard } = await import('../dashboard.mts');
  const input = Object.assign(new PassThrough(), { isTTY: true, setRawMode() {}, ref() {}, unref() {} });
  const output = Object.assign(new PassThrough(), { isTTY: true, columns: 120, rows: 35 });
  let rendered = '';
  output.on('data', (chunk) => {
    rendered += chunk;
  });
  const plugin = {
    kind: 'plugin',
    catalog: 'sample',
    repository: 'owner/plugins',
    ref: 'main',
    sourcePath: 'plugins/review',
    marketplace: 'team',
    client: 'claude',
    id: 'review@team',
    description: 'Review plugin',
  };
  const otherClient = { ...plugin, client: 'copilot' };
  const events = [];
  let inventories = 0;
  const preparedClients = [];
  const plugins = {
    inventory: async () => {
      inventories++;
      return {
        plugins: [
          {
            client: 'claude',
            id: plugin.id,
            marketplace: plugin.marketplace,
            scope: 'project',
            enabled: false,
            installed: true,
            operations: [],
          },
        ],
        marketplaces: [],
        clients: [
          { client: 'claude', issues: [] },
          { client: 'copilot', issues: [] },
        ],
      };
    },
    prepareCatalogInstall: async (selected, scope) => {
      preparedClients.push(selected.client);
      assert.equal(selected.id, plugin.id);
      assert.equal(selected.client, 'copilot');
      assert.equal(scope, 'user');
      const install = {
        review: { client: 'copilot', operation: 'install', target: plugin.id, provenance: 'team' },
        apply: async () => {
          events.push('install');
          return { result: { ok: true, message: 'Plugin installed' } };
        },
      };
      if (events.includes('register')) return install;
      return {
        review: {
          client: 'copilot',
          operation: 'marketplace-add',
          target: 'team',
          provenance: 'owner/plugins@main',
          notice: 'First-time marketplace registration',
        },
        apply: async () => {
          events.push('register');
          return {
            result: { ok: true, message: 'Marketplace registered' },
            next: install,
          };
        },
      };
    },
  };
  const done = runDashboard([], input, output, [], {
    plugins,
    catalogResources: [{ id: 'plain-skill', kind: 'skill', catalog: 'sample' }],
    loadCatalogPlugins: () => [plugin, otherClient],
  });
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
  input.write('b');
  const catalog = await wait('plain-skill');
  assert.match(catalog, /CATALOG RESOURCES/);
  assert.match(catalog, /plain-skill/);
  assert.match(catalog, /2 results/);
  const filteredAt = rendered.length;
  input.write('k');
  const filtered = await wait('Not installed', filteredAt);
  assert.match(filtered, /review/);
  assert.match(filtered, /Claude Code/);
  assert.match(filtered, /disabled/i);
  assert.match(filtered, /Not installed/);
  assert.doesNotMatch(filtered, /plain-skill/);
  input.write('\r');
  const installOptions = await wait('INSTALL OPTIONS');
  assert.doesNotMatch(installOptions, /Browse \/ Plugins/);
  const openedAt = rendered.length;
  input.write('\r');
  await wait('GitHub Copilot CLI', openedAt);
  const highlightAt = rendered.length;
  input.write('\u001b[B');
  await wait('› GitHub Copilot CLI', highlightAt);
  const targetSelectedAt = rendered.length;
  input.write('\r');
  await wait('User▾', targetSelectedAt);
  assert.deepEqual(preparedClients, [], 'selecting the client does not prepare an installation');
  const scopeFocusedAt = rendered.length;
  input.write('\t');
  await wait('› Scope', scopeFocusedAt);
  const focusedAt = rendered.length;
  input.write('\t');
  await wait('VALIDATE', focusedAt);
  input.write('\r');
  await wait('CONFIRM MARKETPLACE REGISTRATION');
  assert.deepEqual(preparedClients, ['copilot']);
  assert.deepEqual(events, []);
  input.write('y');
  const nextReview = await wait('CONFIRM INSTALL');
  assert.match(nextReview, /Marketplace registered/);
  assert.match(nextReview, /install: review@team/);
  assert.deepEqual(events, ['register']);
  const cancelledAt = rendered.length;
  input.write('\u001b');
  await wait('INSTALL OPTIONS', cancelledAt);
  assert.deepEqual(events, ['register'], 'cancelling install does not undo registration or install the plugin');
  const reviewedAgainAt = rendered.length;
  input.write('\r');
  await wait('CONFIRM INSTALL', reviewedAgainAt);
  input.write('y');
  await wait('Plugin installed');
  assert.deepEqual(events, ['register', 'install']);
  const closedAt = rendered.length;
  input.write('\r');
  await waitForDashboardFrame(
    output,
    () => rendered,
    (frame) => frame.includes('CATALOG RESOURCES') && frame.includes('review') && !frame.includes('PLUGIN INSTALLED'),
    'return to Browse with the plugin still selected',
    closedAt,
  );
  assert.ok(inventories >= 2, 'Browse refreshes native installation status after writes');
  input.write('q');
  assert.equal(await done, true);
});
test('Browse declares Copilot project activation only through the reviewed app capability', async (t) => {
  const { runDashboard } = await import('../dashboard.mts');
  const input = Object.assign(new PassThrough(), { isTTY: true, setRawMode() {}, ref() {}, unref() {} });
  const output = Object.assign(new PassThrough(), { isTTY: true, columns: 120, rows: 35 });
  let rendered = '';
  output.on('data', (chunk) => {
    rendered += chunk;
  });
  const plugin = {
    kind: 'plugin',
    catalog: 'sample',
    repository: 'owner/plugins',
    ref: 'main',
    sourcePath: 'plugins/review',
    marketplace: 'team',
    client: 'copilot',
    id: 'review@team',
    description: 'Review plugin',
  };
  const events = [];
  const done = runDashboard([], input, output, [], {
    plugins: {
      inventory: async () => ({ plugins: [], marketplaces: [], clients: [{ client: 'copilot', issues: [] }] }),
      prepareCatalogInstall: async (selected, scope) => {
        assert.equal(selected.id, plugin.id);
        assert.equal(scope, 'project');
        return {
          review: {
            client: 'copilot',
            operation: 'install',
            target: plugin.id,
            scope: 'project',
            provenance: 'team',
            projectSettings: '/fixture/repo/.github/copilot/settings.json',
            notice: 'Copilot reads this declaration at the next session.',
          },
          apply: async () => {
            events.push('declare');
            return { result: { ok: true, message: 'Project declaration written.' } };
          },
        };
      },
    },
    loadCatalogPlugins: () => [plugin],
  });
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
  input.write('b');
  await wait('Not installed');
  input.write('\r');
  await wait('INSTALL OPTIONS');
  input.write('\r');
  await wait('✓ User');
  input.write('\u001b[B');
  await wait('› Project');
  const projectChosenAt = rendered.length;
  input.write('\r');
  await wait('Project▾', projectChosenAt);
  const scopeSelectedAt = rendered.length;
  input.write('\t');
  await wait('VALIDATE', scopeSelectedAt);
  input.write('\r');
  const review = await wait('CONFIRM PROJECT ACTIVATION');
  assert.match(review, /\.github\/copilot\/settings\.json/);
  assert.match(review, /next session/);
  assert.deepEqual(events, [], 'reviewing the declaration does not mutate native plugin state');
  input.write('y');
  const declared = await wait('PROJECT ACTIVATION DECLARED');
  assert.match(declared, /Project declaration written/);
  assert.doesNotMatch(declared, /PLUGIN INSTALLED/);
  assert.deepEqual(events, ['declare'], 'only the prepared app capability applies the repository declaration');
  input.write('q');
  assert.equal(await done, true);
});
test('Browse previews the pinned and selected historical plugin revisions without a client choice', async (t) => {
  const { runDashboard } = await import('../dashboard.mts');
  const input = Object.assign(new PassThrough(), { isTTY: true, setRawMode() {}, ref() {}, unref() {} });
  const output = Object.assign(new PassThrough(), { isTTY: true, columns: 120, rows: 35 });
  let rendered = '';
  output.on('data', (chunk) => {
    rendered += chunk;
  });
  const plugin = {
    kind: 'plugin',
    catalog: 'sample',
    repository: 'owner/plugins',
    ref: 'main',
    sourcePath: 'plugins/review',
    marketplace: 'team',
    client: 'claude',
    id: 'review@team',
    description: 'Review plugin',
  };
  const otherClient = { ...plugin, client: 'copilot', marketplace: 'copilot-team', id: 'review@copilot-team' };
  const selectors = [];
  const revisionSelectors = [];
  const done = runDashboard([], input, output, [], {
    plugins: {
      inventory: async () => ({
        plugins: [],
        marketplaces: [],
        clients: [
          { client: 'claude', issues: [] },
          { client: 'copilot', issues: [] },
        ],
      }),
    },
    loadCatalogPlugins: () => [plugin, otherClient],
    listCatalogPluginRevisions: async (selector) => {
      revisionSelectors.push(selector);
      return [
        {
          sha: 'a'.repeat(40),
          prefix: 'aaaaaaaa',
          date: '2025-03-04T00:00:00Z',
          subject: 'Previous release',
          versions: ['1.2.0'],
        },
        {
          sha: 'b'.repeat(40),
          prefix: 'bbbbbbbb',
          date: '2025-02-01T00:00:00Z',
          subject: 'Older release',
          versions: ['1.1.0', '1.0.4'],
        },
      ];
    },
    previewPlugin: async (selector) => {
      selectors.push(selector);
      return {
        origin: 'source',
        root: 'review',
        files: [],
        treeEntries: [
          { path: 'README.md', type: 'file' },
          { path: 'assets', type: 'directory' },
          { path: 'assets/plugin.bin', type: 'file' },
        ],
        audit: {
          findings: [],
          coverage: {
            analyzed: 0,
            discovered: 1,
            complete: false,
            skipped: [{ path: 'assets/plugin.bin', reason: 'binary' }],
          },
        },
      };
    },
  });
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
  input.write('b');
  await wait('review');
  input.write('p');
  const report = await wait('AUDIT REPORT');
  assert.doesNotMatch(rendered, /Choose plugin client/);
  assert.match(report, /assets\/plugin\.bin/);
  assert.match(report, /Audit coverage: 0\/1 files analyzed/);
  assert.deepEqual(selectors, [{ catalog: 'sample', id: 'review', ref: 'main', sourcePath: 'plugins/review' }]);
  const closedAt = rendered.length;
  input.write('\u001b');
  await wait('CATALOG RESOURCES', closedAt);
  input.write('v');
  const revisions = await wait('PLUGIN REVISIONS');
  assert.match(revisions, /Previous release/);
  assert.match(revisions, /1\.2\.0/);
  assert.match(revisions, /aaaaaaaa/);
  assert.deepEqual(revisionSelectors, [{ catalog: 'sample', id: 'review', ref: 'main', sourcePath: 'plugins/review' }]);
  const selectedAt = rendered.length;
  input.write('\u001b[B');
  await wait('› 2025-02-01', selectedAt);
  const previewedAt = rendered.length;
  input.write('\r');
  const historicalReport = await wait('AUDIT REPORT', previewedAt);
  assert.match(historicalReport, /AUDIT REPORT/);
  assert.deepEqual(selectors[1], {
    catalog: 'sample',
    id: 'review',
    ref: 'main',
    sourcePath: 'plugins/review',
    revision: 'b'.repeat(40),
  });
  assert.doesNotMatch(historicalReport, /Choose plugin client/);
  const historicalClosedAt = rendered.length;
  input.write('\u001b');
  await wait('CATALOG RESOURCES', historicalClosedAt);
  input.write('q');
  assert.equal(await done, true);
});
