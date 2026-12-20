'use strict';

const assert = require('node:assert/strict');
const { PassThrough } = require('node:stream');
const { test } = require('node:test');
const { waitForDashboardFrame } = require('./dashboard-frames.js');

test('dashboard tabs keep search beside sorting and retain the selected row when the order changes', async (t) => {
  const { runDashboard } = await import('../dashboard.mts');
  const input = Object.assign(new PassThrough(), { isTTY: true, setRawMode() {}, ref() {}, unref() {} });
  const output = Object.assign(new PassThrough(), { isTTY: true, columns: 160, rows: 44 });
  let rendered = '';
  output.on('data', (chunk) => {
    rendered += chunk;
  });
  const resources = [
    { id: 'zeta', kind: 'agent', catalog: 'z-catalog' },
    { id: 'beta', kind: 'instruction', catalog: 'a-catalog' },
    { id: 'alpha', kind: 'skill', catalog: 'm-catalog' },
  ];
  const marketplaces = [
    { client: 'omp', name: 'a-market', source: 'acme/a-market' },
    { client: 'claude', name: 'z-market', source: 'acme/z-market' },
    { client: 'copilot', name: 'm-market', source: 'acme/m-market' },
  ];
  const done = runDashboard(
    resources.map((resource) => ({ ...resource, scope: 'project', status: 'current', managed: true })),
    input,
    output,
    [],
    {
      catalogResources: resources,
      plugins: {
        inventory: async () => ({ plugins: [], clients: [], marketplaces }),
        browseRegistered: async (markets) => ({
          issues: [],
          offers: markets.map((market) => ({
            market,
            plugin: { id: `${resources[marketplaces.indexOf(market)].id}@${market.name}`, operations: [] },
          })),
        }),
      },
    },
  );
  t.after(async () => {
    input.destroy();
    await done;
    output.destroy();
  });
  const wait = (title, mode, start = 0) =>
    waitForDashboardFrame(
      output,
      () => rendered,
      (frame) =>
        frame.includes(title) &&
        frame.includes('3 results') &&
        frame.split('\n').some((line) => line.includes('Search resources…') && line.includes(`│ ${mode} `)),
      `${title}: ${mode}`,
      start,
    );
  async function checkModes(tab, title, modes, orders) {
    const start = tab ? rendered.length : 0;
    if (tab === 'm') {
      input.write('m');
      await waitForDashboardFrame(
        output,
        () => rendered,
        (frame) => frame.includes('PLUGINS'),
        'Marketplace tab',
        start,
      );
      input.write('a');
    } else if (tab) input.write(tab);
    let frame = await wait(title, 'Default', start);
    const lines = frame.split('\n');
    const y = lines.findIndex((line) => line.includes('Sort by'));
    const x = lines[y].indexOf('Sort by') + 2;
    let at = rendered.length;
    input.write(`\u001b[<0;${x};${y + 1}M\u001b[<0;${x};${y + 1}m`);
    for (const [index, mode] of modes.entries()) {
      if (index) {
        at = rendered.length;
        input.write('\r');
      }
      frame = await wait(title, mode, at);
      const table = frame.slice(frame.indexOf(title));
      assert.deepEqual(
        [...table.matchAll(/^ *│[ ›]+(alpha|beta|zeta)\s+\S+/gm)].map((match) => match[1]),
        orders[index],
      );
      assert.match(table, /› +zeta\s/);
    }
  }
  await waitForDashboardFrame(
    output,
    () => rendered,
    (frame) => frame.includes('│› User │'),
    'initial Inventory',
  );
  await checkModes(
    '2',
    'INSTALLED RESOURCES',
    ['Name', 'Kind'],
    [
      ['alpha', 'beta', 'zeta'],
      ['zeta', 'beta', 'alpha'],
    ],
  );
  await checkModes(
    'a',
    'ADD FROM CATALOG',
    ['Name', 'Catalog'],
    [
      ['alpha', 'beta', 'zeta'],
      ['beta', 'alpha', 'zeta'],
    ],
  );
  await checkModes(
    'm',
    'MARKETPLACE OFFERS',
    ['Name', 'Marketplace', 'Clients'],
    [
      ['alpha', 'beta', 'zeta'],
      ['zeta', 'alpha', 'beta'],
      ['beta', 'alpha', 'zeta'],
    ],
  );
});

test('Marketplace reuses an in-progress or loaded listing until an explicit reload succeeds', async (t) => {
  const { runDashboard } = await import('../dashboard.mts');
  const input = Object.assign(new PassThrough(), { isTTY: true, setRawMode() {}, ref() {}, unref() {} });
  const output = Object.assign(new PassThrough(), { isTTY: true, columns: 120, rows: 35 });
  let rendered = '';
  output.on('data', (chunk) => {
    rendered += chunk;
  });
  const started = Promise.withResolvers();
  const finish = Promise.withResolvers();
  const reloadStarted = Promise.withResolvers();
  const finishReload = Promise.withResolvers();
  const market = { client: 'claude', name: 'team', source: 'acme/team' };
  let name = 'original-offer';
  let reads = 0;
  let fail = false;
  const done = runDashboard([], input, output, [], {
    catalogResources: [{ id: 'catalog-only', kind: 'skill', catalog: 'sample' }],
    plugins: {
      inventory: async () => ({ plugins: [], clients: [], marketplaces: [market] }),
      browseRegistered: async () => {
        const id = `${name}@team`;
        const currentRead = ++reads;
        if (currentRead === 1) {
          started.resolve();
          await finish.promise;
        } else if (currentRead === 2) {
          reloadStarted.resolve();
          await finishReload.promise;
        }
        if (fail) throw new Error('Native marketplace unavailable');
        return { offers: [{ market, plugin: { id, operations: [] } }], issues: [] };
      },
    },
  });
  t.after(async () => {
    finish.resolve();
    input.destroy();
    await done;
    output.destroy();
  });
  const wait = (text, start = 0) =>
    waitForDashboardFrame(
      output,
      () => rendered,
      typeof text === 'string' ? (frame) => frame.includes(text) : text,
      String(text),
      start,
    );
  const press = (key, text) => {
    const start = rendered.length;
    input.write(key);
    return wait(text, start);
  };
  await wait('INSTALLED RESOURCES');
  await press('m', 'PLUGINS');
  await press('a', 'Reading native marketplaces…');
  await started.promise;
  await press('i', 'INSTALLED RESOURCES');
  await press('a', 'ADD FROM CATALOG');
  await press('m', 'PLUGINS');
  await press('a', 'Reading native marketplaces…');
  finish.resolve();
  await wait('original-offer');
  assert.equal(reads, 1, 'switching tabs during the first read shares the same native request');

  name = 'refreshed-offer';
  await press('i', 'INSTALLED RESOURCES');
  await press('m', 'PLUGINS');
  const cached = await press('a', 'original-offer');
  assert.doesNotMatch(cached, /refreshed-offer|Reading native marketplaces/);
  assert.equal(reads, 1);

  const reloading = await press('r', (frame) => frame.includes('LOADING') && frame.includes('Reload list'));
  assert.match(reloading, /Reload list/);
  await reloadStarted.promise;
  finishReload.resolve();
  await wait('refreshed-offer');
  assert.equal(reads, 2);
  fail = true;
  await press('r', 'Native marketplace unavailable');
  await press('\u001b', (frame) => frame.includes('refreshed-offer') && !frame.includes('MARKETPLACE ACTION FAILED'));
  await press('i', 'INSTALLED RESOURCES');
  await press('m', 'PLUGINS');
  await press('a', 'refreshed-offer');
  assert.equal(reads, 3, 'a failed reload retains the last successful listing');
  input.write('q');
  assert.equal(await done, true);
});

test('installed marketplace offers keep installed clients in grouped details', async (t) => {
  const { runDashboard } = await import('../dashboard.mts');
  const input = Object.assign(new PassThrough(), { isTTY: true, setRawMode() {}, ref() {}, unref() {} });
  const output = Object.assign(new PassThrough(), { isTTY: true, columns: 160, rows: 46 });
  let rendered = '';
  output.on('data', (chunk) => {
    rendered += chunk;
  });
  const marketplace = { name: 'ai-kit-test', source: 'https://github.com/grasdouble/AI-Kit-Test' };
  const done = runDashboard([], input, output, [], {
    plugins: {
      inventory: async () => ({
        clients: [],
        marketplaces: [
          { ...marketplace, client: 'claude' },
          { ...marketplace, client: 'copilot' },
        ],
        plugins: [
          {
            client: 'claude',
            id: 'example-all@ai-kit-test',
            marketplace: marketplace.name,
            installed: true,
            enabled: true,
            version: '1.1.0',
            operations: ['enable', 'disable'],
          },
        ],
      }),
      browseRegistered: async (markets) => ({
        issues: [],
        offers: markets
          .filter(({ client }) => client === 'copilot')
          .map((market) => ({
            market,
            plugin: {
              client: market.client,
              id: 'example-all@ai-kit-test',
              marketplace: market.name,
              provenance: market.source,
              version: '1.1.0',
              installed: false,
              operations: ['install'],
            },
          })),
      }),
    },
  });
  t.after(async () => {
    input.destroy();
    await done;
    output.destroy();
  });
  const wait = (text, start = 0) =>
    waitForDashboardFrame(
      output,
      () => rendered,
      (frame) => frame.includes(text),
      text,
      start,
    );
  await wait('INSTALLED RESOURCES');
  let at = rendered.length;
  input.write('m');
  await wait('PLUGINS', at);
  at = rendered.length;
  input.write('a');
  const offers = await waitForDashboardFrame(
    output,
    () => rendered,
    (frame) =>
      frame.includes('MARKETPLACE OFFERS') &&
      frame.includes('example-all') &&
      frame.includes('VERSION') &&
      frame.includes('GitHub Copilot CLI'),
    'grouped installed marketplace offer',
    at,
  );
  assert.match(offers, /example-all\s+Claude\/Copilot/);
  const details = offers.slice(offers.indexOf('DETAILS'));
  assert.match(details, /CLIENT/);
  assert.match(details, /Claude Code/);
  assert.match(details, /GitHub Copilot CLI/);
  assert.equal((details.match(/MARKETPLACE/g) ?? []).length, 1);
  assert.equal((details.match(/SOURCE/g) ?? []).length, 1);
  assert.equal((details.match(/VERSION/g) ?? []).length, 1);
  assert.match(details, /Install plugin/);
  input.write('q');
});

test('installed marketplace plugins share the Marketplace tab with native offers', async (t) => {
  const { runDashboard } = await import('../dashboard.mts');
  const input = Object.assign(new PassThrough(), { isTTY: true, setRawMode() {}, ref() {}, unref() {} });
  const output = Object.assign(new PassThrough(), { isTTY: true, columns: 120, rows: 35 });
  let rendered = '';
  output.on('data', (chunk) => {
    rendered += chunk;
  });
  const done = runDashboard(
    [{ id: 'resource-skill', kind: 'skill', catalog: 'sample', scope: 'user', status: 'current', managed: true }],
    input,
    output,
    [],
    {
      plugins: {
        inventory: async () => ({
          plugins: [
            {
              client: 'claude',
              id: 'review@team',
              marketplace: 'team',
              scope: 'user',
              enabled: true,
              installed: true,
              operations: ['disable'],
            },
          ],
          marketplaces: [],
          clients: [{ client: 'claude', issues: [] }],
        }),
        browseRegistered: async () => ({ offers: [], issues: [] }),
        prepare: async (request) => ({
          review: { ...request, provenance: 'team' },
          apply: async () => ({ result: { ok: true, message: 'Plugin disabled' } }),
        }),
      },
    },
  );
  t.after(async () => {
    input.destroy();
    await done;
    output.destroy();
  });
  const wait = (text, start = 0) =>
    waitForDashboardFrame(
      output,
      () => rendered,
      (frame) => frame.includes(text),
      text,
      start,
    );
  const inventory = await wait('INSTALLED RESOURCES');
  assert.match(inventory, /resource-skill/);
  assert.doesNotMatch(inventory, /review@team/);
  let at = rendered.length;
  input.write('m');
  const pluginInventory = await wait('PLUGINS', at);
  assert.match(pluginInventory, /review@team/);
  assert.match(pluginInventory, /Enter manage plugin/);
  assert.match(pluginInventory, /Add/);
  assert.match(pluginInventory, /Manage Marketplace/);
  assert.doesNotMatch(pluginInventory, /resource-skill/);
  at = rendered.length;
  input.write('g');
  const management = await wait('MANAGE MARKETPLACES', at);
  assert.match(management, /Back to Marketplace/);
  at = rendered.length;
  input.write('\u001b');
  const returnedToPlugins = await wait('PLUGINS', at);
  assert.match(returnedToPlugins, /Manage Marketplace/);
  at = rendered.length;
  input.write('a');
  await wait('MARKETPLACE OFFERS', at);
  at = rendered.length;
  input.write('\u001b');
  await wait('PLUGINS', at);
  at = rendered.length;
  input.write('a');
  await wait('MARKETPLACE OFFERS', at);
  at = rendered.length;
  input.write('i');
  const catalog = await wait('INSTALLED RESOURCES', at);
  assert.match(catalog, /resource-skill/);
  at = rendered.length;
  input.write('m');
  await wait('PLUGINS', at);
  at = rendered.length;
  input.write('\r');
  const options = await wait('MANAGE PLUGIN', at);
  assert.match(options, /team/);
  input.write('q');
});

test('Marketplace filters registered offers, separates administration, and reviews the selected installation', async (t) => {
  const { runDashboard } = await import('../dashboard.mts');
  const input = Object.assign(new PassThrough(), { isTTY: true, setRawMode() {}, ref() {}, unref() {} });
  const output = Object.assign(new PassThrough(), { isTTY: true, columns: 120, rows: 35 });
  let rendered = '';
  output.on('data', (chunk) => {
    rendered += chunk;
  });
  const events = [];
  const marketplace = (name, client) => ({ name, client, source: `owner/${name}` });
  const inventory = {
    plugins: [],
    clients: [],
    marketplaces: [
      marketplace('alpha', 'claude'),
      marketplace('team', 'copilot'),
      marketplace('extras', 'copilot'),
      marketplace('offline', 'claude'),
    ],
  };
  const plugin = {
    id: 'review@team',
    client: 'copilot',
    marketplace: 'team',
    operations: ['install'],
    installed: false,
    description: 'Reviews pull requests.',
  };
  const done = runDashboard([], input, output, [], {
    catalogResources: [{ id: 'catalog-only-skill', kind: 'skill', catalog: 'sample' }],
    userCatalogs: [{ name: 'sample', repository: 'owner/sample' }],
    plugins: {
      inventory: async () => inventory,
      browseRegistered: async (markets) => {
        const offers = [];
        for (const market of markets) {
          const { client, name } = market;
          events.push(['browse', client, name]);
          if (name !== 'offline') {
            offers.push({
              market,
              plugin: name === 'team' ? plugin : { ...plugin, client, id: `${name}-tool@${name}` },
            });
          }
        }
        return { offers, issues: ['Claude Code · offline: Fixture marketplace unavailable'] };
      },
      previewMarketplaceOffers: async ([offer]) => {
        const {
          market: { client, name },
          plugin: { id },
        } = offer;
        events.push(['preview', client, name, id]);
        if (name !== 'team') throw new Error('No verified package path for this offer.');
        return {
          kind: 'preview',
          offer,
          issues: [],
          inspection: {
            origin: 'source',
            root: 'owner/team/plugins/review@fixture',
            files: [{ path: 'README.md', content: 'Review package source.' }],
            treeEntries: [{ path: 'README.md', type: 'file' }],
            audit: { findings: [], coverage: { analyzed: 1, discovered: 1, complete: true, skipped: [] } },
          },
        };
      },
      prepare: async (request) => {
        events.push(['prepare', request]);
        return {
          review: {
            ...request,
            provenance: 'owner/team',
            notice: Array.from({ length: 20 }, (_, i) => `Review detail ${i + 1}`).join('\n'),
          },
          apply: async () => {
            events.push(['apply']);
            return { result: { ok: true, message: 'Fixture installed the offer' } };
          },
        };
      },
    },
  });
  t.after(async () => {
    input.destroy();
    await done;
    output.destroy();
  });
  const wait = (predicate, since = 0) => {
    const matches = typeof predicate === 'string' ? (frame) => frame.includes(predicate) : predicate;
    return waitForDashboardFrame(output, () => rendered, matches, String(predicate), since);
  };
  function click(frame, text, wheel = false) {
    const lines = frame.split(/\r?\n/);
    const y = lines.findIndex((line) => line.includes(text));
    assert.notEqual(y, -1, `visible mouse target: ${text}`);
    const x = lines[y].indexOf(text) + Math.ceil(text.length / 2);
    input.write(wheel ? `\u001b[<65;${x};${y + 1}M` : `\u001b[<0;${x};${y + 1}M\u001b[<0;${x};${y + 1}m`);
  }
  const inventoryFrame = await wait('INSTALLED RESOURCES');
  assert.match(inventoryFrame, /Marketplace/);
  let at = rendered.length;
  click(inventoryFrame, 'Marketplace');
  const installedPlugins = await wait((frame) => frame.includes('PLUGINS'), at);
  assert.match(installedPlugins, /Add/);
  assert.match(installedPlugins, /Manage Marketplace/);
  at = rendered.length;
  click(installedPlugins, 'Add');
  const offers = await wait((frame) => frame.includes('MARKETPLACE OFFERS') && frame.includes('3 results'), at);
  assert.match(offers, /Catalog 0.*Marketplace/);
  assert.match(offers, /Back to Marketplace/);
  assert.match(offers, /DETAILS/);
  assert.match(offers, /SHORTCUTS/);
  assert.match(offers, /alpha-tool/);
  assert.match(offers, /extras-tool/);
  assert.doesNotMatch(offers, /catalog-only-skill|Register marketplace|@alpha|@team|@extras/);
  const titleAt = offers.indexOf('MARKETPLACE OFFERS');
  assert.doesNotMatch(offers, /Manage Marketplace/);
  assert.ok(offers.indexOf('Install plugin') > titleAt);
  assert.ok(offers.indexOf('Preview / audit') > titleAt);
  assert.deepEqual(
    events
      .filter(([action]) => action === 'browse')
      .map(([, client, name]) => `${client}:${name}`)
      .sort(),
    ['claude:alpha', 'claude:offline', 'copilot:extras', 'copilot:team'],
  );
  at = rendered.length;
  input.write('p');
  const failure = await wait('No verified package path for this offer.', at);
  assert.match(failure, /MARKETPLACE ACTION FAILED/);
  at = rendered.length;
  input.write('\u001b');
  const afterFailure = await wait(
    (frame) => frame.includes('MARKETPLACE OFFERS') && !frame.includes('MARKETPLACE ACTION FAILED'),
    at,
  );
  at = rendered.length;
  click(afterFailure, 'All clients');
  const clients = await wait('✓ All clients', at);
  at = rendered.length;
  click(clients, 'GitHub Copilot CLI');
  const copilot = await wait((frame) => frame.includes('2 results') && !frame.includes('✓ All clients'), at);
  assert.doesNotMatch(copilot, /alpha-tool/);
  at = rendered.length;
  click(copilot, 'All marketplaces');
  const marketplaces = await wait('✓ All marketplaces', at);
  at = rendered.length;
  click(marketplaces, 'team');
  const filtered = await wait((frame) => frame.includes('1 results') && !frame.includes('✓ All marketplaces'), at);
  assert.match(filtered, /Reviews pull requests\./);
  assert.doesNotMatch(filtered, /extras-tool|review@team/);
  at = rendered.length;
  click(filtered, 'Search resources');
  await wait('› Search', at);
  at = rendered.length;
  input.write('review');
  await wait((frame) => frame.includes('review▏') && frame.includes('Reviews pull requests.'), at);
  at = rendered.length;
  input.write('\r');
  const searched = await wait((frame) => !frame.includes('review▏') && frame.includes('Reviews pull requests.'), at);
  at = rendered.length;
  click(searched, 'Preview / audit');
  const audit = await wait((frame) => frame.includes('AUDIT REPORT') && frame.includes('README.md'), at);
  assert.match(audit, /review@team/);
  assert.match(audit, /Audit coverage: 1\/1 files analyzed/);
  at = rendered.length;
  input.write('\u001b');
  const returned = await wait((frame) => frame.includes('MARKETPLACE OFFERS') && !frame.includes('AUDIT REPORT'), at);
  assert.match(returned, /review\s*│/);
  at = rendered.length;
  input.write('\u001b');
  await wait((frame) => frame.includes('PLUGINS'), at);
  at = rendered.length;
  input.write('g');
  const administration = await wait(
    (frame) => frame.includes('MANAGE MARKETPLACES') && frame.includes('4 results'),
    at,
  );
  assert.doesNotMatch(administration, /Reviews pull requests\.|Install plugin|Preview \/ audit/);
  const adminHeader = administration.indexOf('DETAILS');
  assert.match(administration.slice(0, adminHeader), /Reload list/);
  assert.ok(administration.indexOf('Refresh registration') > adminHeader);
  assert.ok(administration.indexOf('Remove registration') > adminHeader);
  assert.ok(administration.indexOf('Contribute plugin') > adminHeader);
  assert.match(administration, /Search +Sort by/);
  const sortValue = (frame, value) =>
    frame.split('\n').some((line) => line.includes('Search resources…') && line.includes(`│ ${value} `));
  assert.ok(sortValue(administration, 'Marketplace'));
  const marketplaceRows = (frame) => frame.match(/(?:alpha|extras|offline|team)\s+(?:Claude|Copilot)/g);
  assert.deepEqual(
    marketplaceRows(administration)?.map((row) => row.split(/\s+/)[0]),
    ['alpha', 'extras', 'offline', 'team'],
  );
  at = rendered.length;
  click(administration, 'extras');
  const extrasSelected = await wait('› extras', at);
  at = rendered.length;
  click(extrasSelected, 'Sort by');
  const clientSorted = await wait((frame) => sortValue(frame, 'Clients'), at);
  assert.deepEqual(
    marketplaceRows(clientSorted)?.map((row) => row.split(/\s+/)[0]),
    ['alpha', 'offline', 'extras', 'team'],
  );
  assert.match(clientSorted, /› extras/);
  at = rendered.length;
  input.write('\r');
  const nameSorted = await wait((frame) => sortValue(frame, 'Marketplace'), at);
  assert.match(nameSorted, /› extras/);
  at = rendered.length;
  click(nameSorted, 'alpha');
  const alphaSelected = await wait('› alpha', at);
  at = rendered.length;
  click(alphaSelected, 'Refresh registration');
  const refresh = await wait('CONFIRM REFRESH', at);
  assert.match(refresh, /marketplace-update: alpha/);
  at = rendered.length;
  input.write('\u001b');
  const afterRefresh = await wait(
    (frame) => frame.includes('MANAGE MARKETPLACES') && !frame.includes('CONFIRM REFRESH'),
    at,
  );
  at = rendered.length;
  click(afterRefresh, 'Contribute plugin');
  const contribution = await wait('Propose a new plugin', at);
  assert.match(contribution, /Propose a plugin update/);
  at = rendered.length;
  input.write('\u001b');
  const afterContribution = await wait(
    (frame) => frame.includes('MANAGE MARKETPLACES') && !frame.includes('CONTRIBUTE TO MARKETPLACE'),
    at,
  );
  at = rendered.length;
  click(afterContribution, 'Register marketplace');
  const register = await wait('REGISTER MARKETPLACE', at);
  assert.match(register, /MANAGE MARKETPLACES/);
  assert.match(register, /Marketplace URL, repository or directory/);
  for (const text of ['Register marketplace', 'MANAGE MARKETPLACES']) {
    const rowOf = (frame) => frame.split(/\r?\n/).findIndex((line) => line.includes(text));
    assert.notEqual(rowOf(afterContribution), -1, text);
    assert.equal(rowOf(register), rowOf(afterContribution), `${text} stays in place behind the form`);
  }
  at = rendered.length;
  click(register, 'CANCEL');
  const backToAdmin = await wait(
    (frame) => frame.includes('MANAGE MARKETPLACES') && !frame.includes('REGISTER MARKETPLACE'),
    at,
  );
  at = rendered.length;
  click(backToAdmin, 'Remove registration');
  const removal = await wait((frame) => frame.includes('CONFIRM REMOVE') || frame.includes('INSTALL OPTIONS'), at);
  assert.match(removal, /CONFIRM REMOVE/);
  assert.match(removal, /marketplace-remove: alpha/);
  at = rendered.length;
  input.write('\u001b');
  await wait((frame) => frame.includes('MANAGE MARKETPLACES') && !frame.includes('CONFIRM REMOVE'), at);
  at = rendered.length;
  input.write('\u001b');
  await wait((frame) => frame.includes('PLUGINS'), at);
  at = rendered.length;
  input.write('a');
  await wait((frame) => frame.includes('MARKETPLACE OFFERS') && frame.includes('3 results'), at);
  at = rendered.length;
  input.write('f');
  await wait('▏', at);
  at = rendered.length;
  input.write('review');
  await wait('review▏', at);
  at = rendered.length;
  input.write('\r');
  await wait('MARKETPLACE OFFERS', at);
  at = rendered.length;
  input.write('\u001b[B');
  const reopened = await wait((frame) => frame.includes('MARKETPLACE OFFERS') && frame.includes('› review'), at);
  assert.match(reopened, /Reviews pull requests\./);
  assert.match(reopened, /review\s*│/);
  at = rendered.length;
  output.columns = 66;
  output.rows = 23;
  output.emit('resize');
  const narrow = await wait(
    (frame) =>
      frame.includes('Install plugin') &&
      frame.includes('Preview / audit') &&
      frame.includes('3 results') &&
      /MARKETPLACE OFFERS[^\n]*\n[\s\S]*\n[^\n]*DETAILS/.test(frame),
    at,
  );
  assert.match(narrow, /DETAILS/);
  assert.ok(narrow.indexOf('Install plugin') > narrow.indexOf('DETAILS'));
  at = rendered.length;
  click(narrow, 'Install plugin');
  const scope = await wait('INSTALL OPTIONS', at);
  at = rendered.length;
  click(scope, 'User');
  let review = await wait('Page 1/', at);
  assert.match(review, /CONFIRM INSTALL/);
  assert.match(review, /review@team/);
  assert.doesNotMatch(review, /│ INSTALL │/);
  input.write('y');
  const last = Number(review.match(/Page 1\/(\d+)/)?.[1]);
  assert.ok(last > 1);
  for (let page = 2; page <= last; page++) {
    at = rendered.length;
    click(review, `Page ${page - 1}/${last}`, true);
    review = await wait(`Page ${page}/${last}`, at);
  }
  assert.deepEqual(
    events.filter(([action]) => action !== 'browse'),
    [
      ['preview', 'claude', 'alpha', 'alpha-tool@alpha'],
      ['preview', 'copilot', 'team', 'review@team'],
      ['prepare', { client: 'claude', operation: 'marketplace-update', target: 'alpha' }],
      ['prepare', { client: 'claude', operation: 'marketplace-remove', target: 'alpha' }],
      ['prepare', { client: 'copilot', operation: 'install', target: 'review@team', scope: 'user' }],
    ],
  );
  at = rendered.length;
  click(review, '│ INSTALL │');
  await wait('Fixture installed the offer', at);
  assert.deepEqual(
    events.filter(([action]) => action === 'apply'),
    [['apply']],
  );
  at = rendered.length;
  input.write('\r');
  const back = await wait(
    (frame) => frame.includes('MARKETPLACE OFFERS') && !frame.includes('MARKETPLACE ACTION COMPLETE'),
    at,
  );
  at = rendered.length;
  click(back, 'Catalog');
  const catalogHome = await wait((frame) => frame.includes('INSTALLED RESOURCES'), at);
  at = rendered.length;
  click(catalogHome, 'Add');
  const catalog = await wait((frame) => frame.includes('ADD FROM CATALOG') && frame.includes('catalog-only-skill'), at);
  assert.doesNotMatch(catalog, /Reviews pull requests\./);
  at = rendered.length;
  input.write('f');
  await wait('▏', at);
  at = rendered.length;
  input.write('catalog-only');
  await wait('catalog-only▏', at);
  at = rendered.length;
  input.write('\r');
  const filteredCatalog = await wait((frame) => frame.includes('catalog-only-skill') && !frame.includes('▏'), at);
  assert.match(filteredCatalog, /Back to Catalog/);
  assert.doesNotMatch(filteredCatalog, /Manage Catalog/);
  at = rendered.length;
  click(filteredCatalog, 'Back to Catalog');
  const catalogHomeAgain = await wait('INSTALLED RESOURCES', at);
  at = rendered.length;
  click(catalogHomeAgain, 'Manage Catalog');
  const catalogAdmin = await wait('CONNECTED CATALOGS 1', at);
  assert.doesNotMatch(catalogAdmin, /catalog-only-skill/);
  at = rendered.length;
  click(catalogAdmin, 'Back to Catalog');
  const catalogBack = await wait('INSTALLED RESOURCES', at);
  assert.doesNotMatch(catalogBack, /catalog-only-skill/);
  input.write('q');
  assert.equal(await done, true);
});

test('Marketplace confirms selected clients together, reports partial success, and groups equivalent sources', async (t) => {
  const { runDashboard } = await import('../dashboard.mts');
  const input = Object.assign(new PassThrough(), { isTTY: true, setRawMode() {}, ref() {}, unref() {} });
  const output = Object.assign(new PassThrough(), { isTTY: true, columns: 120, rows: 46 });
  let rendered = '';
  output.on('data', (chunk) => {
    rendered += chunk;
  });
  const registered = [
    { client: 'claude', name: 'team', source: 'Acme/Tooling' },
    { client: 'copilot', name: 'other', source: 'GitHub: acme/other' },
  ];
  const reviews = [];
  const applied = [];
  const previews = [];
  let differentPackages = false;
  let refuseOmp = true;
  const done = runDashboard([], input, output, [], {
    loadCatalogMarketplaces: () => [
      { name: 'tools-alias', catalog: 'tooling-catalog', repository: 'acme/tooling' },
      { name: 'z-discovered', catalog: 'fresh-catalog', repository: 'acme/fresh' },
    ],
    plugins: {
      inventory: async () => ({ clients: [], plugins: [], marketplaces: [...registered] }),
      browseRegistered: async (markets) => ({
        issues: [],
        offers: markets.map((market) => ({
          market,
          plugin: {
            client: market.client,
            id: `review@${market.name}`,
            marketplace: market.name,
            description: `${market.name} description`,
            operations: ['install'],
            version: market.client === 'claude' ? '1.0' : '2.0',
          },
        })),
      }),
      prepare: async (request) => {
        reviews.push(request);
        return {
          review: { ...request, provenance: request.target },
          apply: async () => {
            applied.push(request);
            if (request.client === 'omp' && refuseOmp) {
              refuseOmp = false;
              return { result: { ok: false, message: 'Fixture catalog unavailable' } };
            }
            if (request.operation === 'marketplace-add' && request.target === 'https://github.com/acme/fresh') {
              registered.push({ client: request.client, name: 'fresh-native', source: 'GitHub: ACME/fresh' });
            } else if (request.operation === 'marketplace-add') {
              registered.push({
                client: request.client,
                name: `team-${request.client}`,
                source:
                  request.client === 'copilot'
                    ? 'URL: https://github.com/acme/tooling'
                    : 'https://github.com/acme/tooling.git',
              });
            }
            return { result: { ok: true, message: `Applied for ${request.client}` } };
          },
        };
      },
      previewMarketplaceOffers: async (offers) => {
        const inspection = {
          origin: 'source',
          root: 'owner/team/plugins/review@fixture',
          files: [{ path: 'README.md', content: 'Review package source.' }],
          treeEntries: [{ path: 'README.md', type: 'file' }],
          audit: { findings: [], coverage: { analyzed: 1, discovered: 1, complete: true, skipped: [] } },
        };
        if (!differentPackages)
          return {
            kind: 'preview',
            offer: offers[0],
            inspection,
            issues: [{ market: offers[2].market, message: 'Fixture marketplace unavailable' }],
          };
        const variants = [
          {
            path: 'plugins/review',
            offers: offers
              .slice(0, 2)
              .map((offer) => ({ ...offer, path: 'plugins/review', manifest: '.claude-plugin/marketplace.json' })),
          },
          {
            path: 'plugins/review-omp',
            offers: [{ ...offers[2], path: 'plugins/review-omp', manifest: '.omp-plugin/marketplace.json' }],
          },
        ];
        return {
          kind: 'variants',
          issues: [],
          variants: variants.map(({ path, offers }) => ({
            path,
            offers,
            async inspect() {
              const { market, plugin } = offers[0];
              previews.push([market.client, market.name, plugin.id]);
              return { ...inspection, files: [{ path: 'README.md', content: 'Oh My Pi package source.' }] };
            },
          })),
        };
      },
    },
  });
  t.after(async () => {
    input.destroy();
    await done;
    output.destroy();
  });
  const wait = (predicate, start = 0) => {
    const matches = typeof predicate === 'string' ? (frame) => frame.includes(predicate) : predicate;
    return waitForDashboardFrame(output, () => rendered, matches, String(predicate), start);
  };
  const press = (key, predicate) => {
    const start = rendered.length;
    input.write(key);
    return wait(predicate, start);
  };
  function click(frame, text, predicate) {
    const lines = frame.split(/\r?\n/);
    const y = lines.findIndex((line) => line.includes(text));
    assert.notEqual(y, -1, `visible mouse target: ${text}`);
    const x = lines[y].indexOf(text) + Math.ceil(text.length / 2);
    return press(`\u001b[<0;${x};${y + 1}M\u001b[<0;${x};${y + 1}m`, predicate);
  }
  await wait('INSTALLED RESOURCES');
  await press('m', 'PLUGINS');
  const discovered = await press('g', (frame) => frame.includes('MANAGE MARKETPLACES') && frame.includes('› other'));
  assert.match(discovered, /3 results/);
  assert.match(discovered, /z-discovered\s+Not registered/);
  assert.doesNotMatch(discovered, /tools-alias/);
  const registeredDetails = await press(
    '\u001b[B',
    (frame) => frame.includes('› team') && frame.includes('Add to clients…'),
  );
  assert.match(registeredDetails, /tooling-catalog/);
  await press('a', 'Marketplace URL, repository or directory');
  await press('acme/new-market', 'acme/new-market▏');
  const registration = await press('\r', '[ ] Claude Code');
  const claude = await click(registration, '[ ] Claude Code', '[x] Claude Code');
  const reviewed = await click(
    claude,
    'Continue to review',
    (frame) => frame.includes('CONFIRM REGISTRATION') || frame.includes('INSTALL OPTIONS'),
  );
  assert.match(reviewed, /CONFIRM REGISTRATION/);
  assert.match(reviewed, /Claude Code/);
  assert.deepEqual(reviews.at(-1), { client: 'claude', operation: 'marketplace-add', target: 'acme/new-market' });
  assert.deepEqual(applied, []);
  const admin = await press(
    '\u001b',
    (frame) => frame.includes('MANAGE MARKETPLACES') && !frame.includes('CONFIRM REGISTRATION'),
  );
  const options = await click(admin, 'Add to clients…', (frame) => frame.includes('REGISTER MARKETPLACE'));
  assert.match(options, /\[ \] Oh My Pi/);
  assert.match(options, /https:\/\/github\.com\/acme\/tooling/);
  assert.doesNotMatch(options, /\[ \] Claude Code/);
  const one = await click(options, '[ ] GitHub Copilot CLI', '[x] GitHub Copilot CLI');
  const both = await click(one, '[ ] Oh My Pi', '[x] Oh My Pi');
  const confirmation = await click(both, 'Continue to review', 'CONFIRM REGISTRATION');
  assert.match(confirmation, /GitHub Copilot CLI/);
  assert.match(confirmation, /Oh My Pi/);
  assert.deepEqual(applied, []);
  const firstResult = await press('y', 'MARKETPLACE REGISTRATION RESULTS');
  assert.match(firstResult, /GitHub Copilot CLI — Registered: Applied for copilot/);
  assert.match(firstResult, /Oh My Pi — Failed: Fixture catalog unavailable/);
  assert.doesNotMatch(firstResult, /NEXT REGISTRATION/);
  assert.deepEqual(applied.map(({ client }) => client).sort(), ['copilot', 'omp']);
  const partial = await press(
    '\u001b',
    (frame) => frame.includes('MANAGE MARKETPLACES') && !frame.includes('MARKETPLACE REGISTRATION RESULTS'),
  );
  assert.match(partial, /3 results/);
  assert.match(partial, /team\s+Claude\/Copilot/);

  const remaining = await press('+', (frame) => frame.includes('REGISTER MARKETPLACE'));
  assert.match(remaining, /\[ \] Oh My Pi/);
  assert.doesNotMatch(remaining, /\[ \] GitHub Copilot CLI/);
  const chosen = await click(remaining, '[ ] Oh My Pi', '[x] Oh My Pi');
  await click(chosen, 'Continue to review', 'CONFIRM REGISTRATION');
  await press('y', 'Oh My Pi — Registered: Applied for omp');
  const complete = await press(
    '\r',
    (frame) => frame.includes('MANAGE MARKETPLACES') && !frame.includes('MARKETPLACE REGISTRATION RESULTS'),
  );
  assert.match(complete, /3 results/);
  assert.match(complete, /team\s+Claude\/Copilot\/OMP/);
  const details = complete.split('\n').flatMap((line) => {
    const cells = line.split('│');
    return cells.length === 4 ? [cells[2].trim()] : [];
  });
  assert.equal(details.filter((line) => line === 'CLIENTS').length, 1);
  const clientsShown = details.slice(details.indexOf('CLIENTS') + 1);
  assert.equal(clientsShown[0], 'Claude Code');
  assert.match(clientsShown.join(' '), /^Claude Code GitHub Copilot CLI · team-copilot Oh My Pi · team-omp\b/);
  assert.doesNotMatch(complete, /Add to clients…/);
  assert.deepEqual(applied.map(({ client, target, operation }) => [client, target, operation]).sort(), [
    ['copilot', 'https://github.com/acme/tooling', 'marketplace-add'],
    ['omp', 'https://github.com/acme/tooling', 'marketplace-add'],
    ['omp', 'https://github.com/acme/tooling', 'marketplace-add'],
  ]);

  await press('\u001b', (frame) => frame.includes('PLUGINS'));
  const list = await press('a', (frame) => frame.includes('MARKETPLACE OFFERS') && frame.includes('2 results'));
  assert.match(list, /2 results/);
  assert.match(list, /review\s+Claude\/Copilot\/OMP/);
  assert.match(list, /review\s+Copilot\b/);
  const same = await press(
    'p',
    (frame) => frame.includes('AUDIT REPORT') && frame.includes('Fixture marketplace unavailable'),
  );
  assert.doesNotMatch(same, /Choose a verified package source:/);
  await press('\u001b', (frame) => frame.includes('MARKETPLACE OFFERS') && !frame.includes('AUDIT REPORT'));
  differentPackages = true;
  const preview = await press('p', 'Choose a verified package source:');
  assert.match(preview, /plugins\/review-omp/);
  assert.match(preview, /\.omp-plugin\/marketplace\.json · Oh My Pi/);
  assert.match(preview, /\.claude-plugin\/marketplace\.json · GitHub Copilot CLI/);
  const inspected = await click(preview, 'plugins/review-omp', 'Oh My Pi package source.');
  assert.match(inspected, /review@team-omp/);
  assert.deepEqual(previews, [['omp', 'team-omp', 'review@team-omp']]);
  await press('\u001b', (frame) => frame.includes('MARKETPLACE OFFERS') && !frame.includes('AUDIT REPORT'));
  const install = await press('\r', 'Choose a client and its registration:');
  const scope = await click(install, 'GitHub Copilot CLI · team-copilot', 'INSTALL OPTIONS');
  const review = await click(scope, 'User', 'CONFIRM INSTALL');
  assert.match(review, /review@team-copilot/);
  assert.deepEqual(reviews.at(-1), {
    client: 'copilot',
    operation: 'install',
    target: 'review@team-copilot',
    scope: 'user',
  });
  assert.equal(applied.length, 3, 'registration and inspection must not install a plugin');
  await press('\u001b', (frame) => frame.includes('MARKETPLACE OFFERS') && !frame.includes('CONFIRM INSTALL'));
  await press('\u001b', (frame) => frame.includes('PLUGINS'));
  const management = await press('g', 'MANAGE MARKETPLACES');
  await click(management, 'team', (frame) => frame.includes('› team'));
  const ready = await press('\u001b[B', (frame) => frame.includes('› z-discovered') && frame.includes('fresh-catalog'));
  assert.doesNotMatch(ready, /Refresh registration|Remove registration|Contribute plugin/);
  const clients = await click(ready, 'Add to clients…', '[ ] Claude Code');
  assert.match(clients, /https:\/\/github\.com\/acme\/fresh/);
  const selected = await click(clients, '[ ] Claude Code', '[x] Claude Code');
  await click(selected, 'Continue to review', 'CONFIRM REGISTRATION');
  assert.equal(applied.length, 3, 'discovery and reviewing must not register the marketplace');
  await press('y', 'Claude Code — Registered: Applied for claude');
  const merged = await press('\r', (frame) => frame.includes('› fresh-native') && frame.includes('fresh-catalog'));
  assert.match(merged, /3 results/);
  assert.doesNotMatch(merged, /z-discovered|Not registered/);
  await press('\u001b', (frame) => frame.includes('PLUGINS'));
  await press('a', (frame) => frame.includes('MARKETPLACE OFFERS') && frame.includes('3 results'));
  input.write('q');
  assert.equal(await done, true);
});

test('installed plugin rows are filterable and manage the selected client and scope only', async (t) => {
  const { runDashboard } = await import('../dashboard.mts');
  const { createPluginManager } = require('../../application/plugins.ts');
  const input = Object.assign(new PassThrough(), { isTTY: true, setRawMode() {}, ref() {}, unref() {} });
  const output = Object.assign(new PassThrough(), { isTTY: true, columns: 120, rows: 35 });
  let rendered = '';
  output.on('data', (chunk) => {
    rendered += chunk;
  });
  const mutations = [];
  let enabled = false;
  const plugins = createPluginManager('/fixture', async (client, args) => {
    const result = (value) => ({ ok: true, stdout: JSON.stringify(value), stderr: '' });
    if (args[0] === 'list') {
      if (client === 'omp') return result({ npm: [{ name: 'openwiki', enabled: true }], marketplace: [] });
      if (client === 'copilot')
        return result([
          { name: 'review', marketplace: 'team', enabled: true },
          { name: 'computer-use', source: 'builtin', enabled: false },
        ]);
      return result([
        { id: 'review@team', scope: 'project', enabled },
        { id: 'bundled-tool@builtin', scope: 'user', enabled: true },
      ]);
    }
    if (args[0] === 'marketplace')
      return client === 'omp'
        ? { ok: true, stdout: 'No marketplaces configured', stderr: '' }
        : result([{ name: 'team', source: 'directory', path: '/fixture/.agents' }]);
    if (args.includes('--help')) return { ok: true, stdout: '--json --scope', stderr: '' };
    mutations.push([client, args]);
    enabled = true;
    return result({ outcome: 'ok', message: 'Native fixture enabled the plugin' });
  });
  const done = runDashboard(
    [{ id: 'plain-skill', kind: 'skill', scope: 'project', catalog: 'team' }],
    input,
    output,
    [],
    { plugins },
  );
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
  function click(frame, text, wheel) {
    const lines = frame.split(/\r?\n/);
    const row = lines.findIndex((line) => line.includes(text));
    assert.notEqual(row, -1, `visible mouse target: ${text}`);
    const x = lines[row].indexOf(text) + Math.ceil(text.length / 2);
    return input.write(wheel ? `\u001b[<65;${x};${row + 1}M` : `\u001b[<0;${x};${row + 1}M\u001b[<0;${x};${row + 1}m`);
  }
  const initialInventory = await wait('INSTALLED RESOURCES');
  assert.doesNotMatch(initialInventory, /plain-skill|review@team/);
  let at = rendered.length;
  input.write('2');
  const projectInventory = await wait('plain-skill', at);
  assert.doesNotMatch(projectInventory, /review@team/);
  at = rendered.length;
  input.write('m');
  const projectPlugins = await wait('review@team [claude]', at);
  assert.match(projectPlugins, /PLUGINS[^\n]*1 results/);
  assert.doesNotMatch(projectPlugins, /plain-skill/);
  const projectPluginRow = projectPlugins.split(/\r?\n/).find((line) => line.includes('review@team [claude]'));
  assert.match(projectPluginRow, /plugin\s+Disabled/);
  assert.doesNotMatch(projectPluginRow, /project|scope/i);
  assert.doesNotMatch(projectPlugins, /review@team \[copilot\]/);
  at = rendered.length;
  click(projectPlugins, 'User');
  const userPlugins = await wait('review@team [copilot]', at);
  assert.match(userPlugins, /│› User │/);
  assert.doesNotMatch(userPlugins, /review@team \[claude\]/);
  at = rendered.length;
  click(userPlugins, 'Project');
  const installed = await wait('review@team [claude]', at);
  const filtered = installed;
  assert.match(filtered, /Enter manage plugin/);
  assert.match(filtered, /PLUGINS[^\n]*1 results/);
  assert.doesNotMatch(filtered, /plain-skill/);

  const toolbar = (frame) => frame.split(/\r?\n/).filter((line) => /Search resources|Refresh inventory/.test(line));
  assert.equal(toolbar(filtered).length, 2);
  click(filtered, 'Manage plugin');
  const menu = await wait('MANAGE PLUGIN');
  assert.match(menu, /PLUGINS/);
  assert.match(menu, /Claude Code · project/);
  assert.deepEqual(toolbar(menu), toolbar(filtered));
  const menuAt = rendered.length;
  click(menu, 'Update▾');
  const openActions = await wait('✓ Update', menuAt);
  const dismissAt = rendered.length;
  click(openActions, 'Refresh inventory');
  const dismissed = await wait('Update▾', dismissAt);
  assert.doesNotMatch(dismissed, /✓ Update/);
  const reopenAt = rendered.length;
  click(dismissed, 'Update▾');
  const reopened = await wait('✓ Update', reopenAt);
  click(reopened, 'Enable');
  const selected = await wait('Enable▾');
  click(selected, ' REVIEW ');
  const review = await wait('CONFIRM ENABLE');
  assert.deepEqual(toolbar(review), toolbar(filtered));
  assert.match(review, /Client: Claude Code/);
  assert.match(review, /Scope: project/);
  assert.match(review, /Components: Unknown/);
  assert.deepEqual(mutations, []);
  const second = rendered.length;
  click(review, ' CANCEL ');
  const cancelled = await wait('MANAGE PLUGIN', second);
  assert.match(cancelled, /Enable▾/);
  assert.deepEqual(mutations, []);
  const resizeAt = rendered.length;
  output.rows = 23;
  output.emit('resize');
  await wait('MANAGE PLUGIN', resizeAt);
  const confirmAt = rendered.length;
  input.write('\r');
  let confirmed = await wait('Page 1/', confirmAt);
  assert.match(confirmed, /CONFIRM ENABLE/);
  assert.match(confirmed, /Refresh inventory/);
  assert.match(confirmed, /│ CANCEL │/);
  assert.doesNotMatch(confirmed, /│ ENABLE │/);
  input.write('y');
  const total = Number(confirmed.match(/Page 1\/(\d+)/)?.[1]);
  assert.ok(total > 1);
  for (let page = 2; page <= total; page += 1) {
    const scrollAt = rendered.length;
    click(confirmed, `Page ${page - 1}/${total}`, true);
    confirmed = await wait(`Page ${page}/${total}`, scrollAt);
  }
  assert.deepEqual(mutations, []);
  click(confirmed, '│ ENABLE │');
  await wait('Native fixture enabled the plugin');
  assert.deepEqual(mutations, [['claude', ['enable', 'review@team', '--scope', 'project', '--json']]]);
  const backAt = rendered.length;
  input.write('\u001b');
  await waitForDashboardFrame(
    output,
    () => rendered,
    (frame) => {
      const row = frame.split(/\r?\n/).find((line) => line.includes('review@team [claude]'));
      return (
        /PLUGINS[^\n]*1 results/.test(frame) &&
        row !== undefined &&
        /plugin\s+Enabled/.test(row) &&
        !frame.includes('PLUGIN ACTION COMPLETE')
      );
    },
    'updated Claude row in Plugins',
    backAt,
  );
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
  input.write('a');
  const catalog = await wait('plain-skill');
  assert.match(catalog, /ADD FROM CATALOG/);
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
    (frame) => frame.includes('ADD FROM CATALOG') && frame.includes('review') && !frame.includes('PLUGIN INSTALLED'),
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
  input.write('a');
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
  input.write('a');
  await wait('review');
  input.write('p');
  const report = await wait('AUDIT REPORT');
  assert.doesNotMatch(rendered, /Choose plugin client/);
  assert.match(report, /assets\/plugin\.bin/);
  assert.match(report, /Audit coverage: 0\/1 files analyzed/);
  assert.deepEqual(selectors, [{ catalog: 'sample', id: 'review', ref: 'main', sourcePath: 'plugins/review' }]);
  const closedAt = rendered.length;
  input.write('\u001b');
  await wait('ADD FROM CATALOG', closedAt);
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
  await wait('ADD FROM CATALOG', historicalClosedAt);
  input.write('q');
  assert.equal(await done, true);
});
