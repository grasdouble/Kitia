import assert from 'node:assert/strict';
import test from 'node:test';

import { JSDOM } from 'jsdom';
import { act, createElement as h } from 'react';
import { createRoot } from 'react-dom/client';

import { createDashboard } from '../index.js';

const names = (inventory) => inventory?.resources.map(({ id }) => id).join() ?? '';
const button = (label, onClick) => h('button', { key: label, onClick }, label);
const section = ({ children }) => h('section', null, children);

// A host that shows what each component is given, with a button for each thing the user can do there.
const components = {
  Box: section,
  Frame: section,
  Overlay: section,
  Text: 'p',
  Busy: 'p',
  Enabled: ({ active, children }) => h('section', { inert: !active }, children),
  Brand: ({ label }) => h('h1', null, label),
  DashboardTabs: ({ page, installed, onCatalog, onMarketplace, onGuide }) =>
    h(
      'nav',
      null,
      `on ${page}, ${installed} installed`,
      button('Catalog', onCatalog),
      button('Marketplace', onMarketplace),
      button('Guide', onGuide),
    ),
  Guide: ({ step, onStep, onClose }) =>
    h(
      'aside',
      null,
      `guide ${step + 1}`,
      button('Next', () => onStep(step + 1)),
      button('Finish', onClose),
    ),
  VersionNotice: ({ notice, requestUpdate, dismiss }) =>
    h('aside', null, `version ${notice.latest}`, button('Update Kitia', requestUpdate), button('Later', dismiss)),
  WorkspaceStop: ({ phase, error, outdated }) =>
    h('p', null, `stop: ${phase} ${error?.message ?? outdated?.map(({ label }) => label) ?? ''}`),
  presentInventory: (inventory) => inventory,
  InventoryScreen: ({ go, reload, setFilter, message, refreshError, operations, resource, visible, ...model }) =>
    h(
      'section',
      null,
      `${model.scope}: ${names(model.current)} / ${names(model.other)} ${refreshError?.message ?? ''} ${message}`,
      h('output', null, visible.map(({ name }) => name).join()),
      h('input', {
        onInput: ({ target }) => setFilter((filter) => ({ ...filter, query: target.value })),
      }),
      button('Add', () => go('browse')),
      button('Manage Catalog', () => go('catalogs')),
      button('Refresh', reload),
      button('Project', () => model.switchScope('project')),
      button('Preview', () => operations.preview(resource)),
      button('Revisions', () => operations.history(resource)),
      button('Uninstall', () => operations.change('uninstall', resource)),
    ),
  CatalogList: ({ resources, pluginInventory, operations, onInstall }) =>
    h(
      'section',
      null,
      `${resources[0].name}: ${pluginInventory?.clients}`,
      button('Install', () => onInstall(resources[0])),
      button('Browse revisions', () => operations.browseHistory(resources[0])),
      button('Plugin revisions', () => operations.browseHistory({ name: 'Kit', offers: [{ key: 'kit' }] })),
    ),
  CatalogManager: ({ catalogs, onAddPreset, onExportConfiguration, onCopyConfiguration, inventory }) =>
    h(
      'section',
      null,
      `catalogs: ${catalogs.map(({ name }) => name).join()} for ${inventory.user.length}`,
      button('Use preset', () => onAddPreset('trusted')),
      button('Export', async () => onCopyConfiguration(await onExportConfiguration())),
    ),
  Marketplace: () => h('p', null, 'marketplace'),
  SourcePreview: ({ dialog, onBack }) =>
    h(
      'aside',
      null,
      `${dialog.mode} preview: ${dialog.error?.message ?? dialog.inspection?.files[0].contents ?? 'loading'}`,
      button('Close', onBack),
    ),
  RevisionChooser: ({ revisions = [], updates, onSelect, onBack }) =>
    h(
      'aside',
      null,
      `revisions${updates ? ' to update' : ''}`,
      revisions.map(({ ref }) => button(ref, () => onSelect(ref))),
      button('Close', onBack),
    ),
  InstallOptions: ({ resource, ref = 'pin', initialScope, roots, onClose }) =>
    h('aside', null, `install ${resource.name}@${ref} in ${roots[initialScope]}`, button('Close', onClose)),
  ChangeDialog: ({ change: { operation, resource, payload }, onDone, onFailed, onClose }) =>
    h(
      'aside',
      null,
      `${operation} ${resource.name}@${payload.ref ?? 'latest'} from ${payload.id}`,
      button('Apply', () => onDone(`${operation} done`)),
      button('Fail', () => onFailed(`${operation} failed`)),
      button('Close', onClose),
    ),
  BulkUpdate: () => null,
  NativeInstall: () => null,
  Contribution: () => null,
  pluginInventory: async () => ({ clients: 'three clients' }),
};

async function host(t, actions, extra) {
  const dom = new JSDOM('<div id="root"></div>');
  const { window } = dom;
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT,
  };
  Object.assign(globalThis, { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true });
  const root = createRoot(document.querySelector('#root'));
  t.after(async () => {
    await act(() => root.unmount());
    window.close();
    Object.assign(globalThis, previous);
  });
  const text = () => document.body.textContent;
  const click = async (label) => {
    const buttons = [...document.querySelectorAll('button')].filter(
      (element) => !element.closest('[inert]') && element.textContent === label,
    );
    assert.equal(buttons.length, 1, JSON.stringify({ label, text: text() }));
    await act(async () => buttons[0].click());
  };
  const search = async (query) => {
    const field = document.querySelector('input');
    field.value = query;
    await act(async () => field.dispatchEvent(new window.Event('input', { bubbles: true })));
    return document.querySelector('output').textContent;
  };
  const Dashboard = createDashboard({ ...components, ...extra });
  await act(async () => root.render(h(Dashboard, { actions })));
  return { text, click, search };
}

const local = {
  key: 'local',
  kind: 'skill',
  id: 'local',
  name: 'Local review',
  catalog: '-',
  managed: false,
  status: 'unmanaged',
  paths: ['.agents/skills/local/SKILL.md'],
  issues: [],
};
const managed = {
  key: 'managed',
  kind: 'skill',
  id: 'review',
  name: 'Managed review',
  catalog: 'Team',
  description: 'Pinned resource',
  sourceKey: 'source',
  managed: true,
  updateAvailable: true,
  paths: ['.agents/skills/review/SKILL.md'],
  issues: [],
};
const source = { key: 'source', kind: 'skill', id: 'review', name: 'Review source', catalog: 'Team' };

function workspaceActions(changes) {
  const installed = { project: [local], user: [managed] };
  return {
    session: async () => ({ version: '1.2.3', roots: { project: '/project', user: '/user' }, firstRun: false }),
    inventory: async ({ scope }) => ({ resources: installed[scope] }),
    migrations: async () => [{ label: 'Home', state: 'current' }],
    availableVersion: async () => undefined,
    checkVersion: async () => ({ status: 'current' }),
    localInspection: async ({ id }) => ({ files: [{ contents: `files of ${id}` }] }),
    sourceInspection: async ({ id, ref }) => ({ files: [{ contents: `${id} at ${ref}` }] }),
    history: async () => [{ ref: 'old' }],
    browse: async () => ({ resources: [source], pluginGroups: [], catalogs: [] }),
    listedCatalogs: async () => undefined,
    catalogs: async () => ({ catalogs: [{ name: 'Team' }] }),
    ...changes,
  };
}

test('the first run opens the guide over the pages it presents, then goes back to the inventory', async (t) => {
  const actions = workspaceActions({ session: async () => ({ roots: {}, firstRun: true }) });
  const { text, click } = await host(t, actions);
  assert.match(text(), /on inventory, 2 installed[\s\S]*guide 1/);
  await click('Next');
  assert.match(text(), /on browse[\s\S]*Review source[\s\S]*guide 2/);
  await click('Next');
  assert.match(text(), /on catalogs[\s\S]*guide 3/);
  await click('Finish');
  assert.match(text(), /on inventory/);
  assert.doesNotMatch(text(), /guide/);
});

test('an update of Kitia that cannot start says why, and leaves the dashboard open', async (t) => {
  const actions = workspaceActions({
    checkVersion: async () => ({ status: 'update', latest: '2.0.0', manager: 'npm' }),
    requestUpdate: async () => {
      throw new Error('Installer unavailable');
    },
  });
  const { text, click } = await host(t, actions);
  assert.match(text(), /version 2\.0\.0/);
  await click('Update Kitia');
  assert.match(text(), /Installer unavailable/);
  assert.doesNotMatch(text(), /version 2\.0\.0/);
  await click('Add');
  assert.match(text(), /on browse/);
});

test('inventory search matches every term, in any order, against the metadata of a resource', async (t) => {
  const issues = [{ code: 'UPDATE_AVAILABLE', paths: ['.agents/skills/review/SKILL.md'] }];
  const outdated = { ...managed, status: 'current', issues };
  const actions = workspaceActions({
    inventory: async ({ scope }) => ({ resources: scope === 'user' ? [outdated, local] : [] }),
  });
  const { search } = await host(t, actions);
  // Unmanaged copies come first.
  assert.equal(await search('  review   user '), 'Local review,Managed review');
  assert.equal(await search('available team'), 'Managed review');
  assert.equal(await search('skill unmanaged local'), 'Local review');
  assert.equal(await search('update_available skills/review'), 'Managed review');
  assert.equal(await search('review nothing'), '');
});

const latePreviews = {
  resolve: { files: [{ contents: 'Stale preview' }] },
  reject: new Error('Stale failure'),
};

for (const [settle, value] of Object.entries(latePreviews)) {
  test(`a closed preview that ${settle}s late leaves the newer dialog in place`, async (t) => {
    const late = Promise.withResolvers();
    const { text, click } = await host(t, workspaceActions({ localInspection: () => late.promise }));
    await click('Preview');
    assert.match(text(), /local preview: loading/);
    await click('Close');
    await click('Uninstall');
    await act(async () => late[settle](value));
    assert.match(text(), /uninstall Managed review@latest from managed/);
    assert.doesNotMatch(text(), /Stale/);
  });
}

test('a chosen revision updates the installed copy, installs the resource or previews the plugin', async (t) => {
  const { text, click } = await host(t, workspaceActions());
  await click('Revisions');
  assert.match(text(), /revisions to update/);
  await click('old');
  assert.match(text(), /update Managed review@old from source/);
  await click('Close');
  await click('Add');
  await click('Browse revisions');
  assert.doesNotMatch(text(), /to update/);
  await click('old');
  assert.match(text(), /install Review source@old in \/user/);
  await click('Close');
  await click('Plugin revisions');
  await click('old');
  assert.match(text(), /source preview: kit at old/);
});

test('a change waits for the resources to be read again before it is told, and a failure keeps its dialog', async (t) => {
  let reread;
  const { inventory } = workspaceActions();
  const { text, click } = await host(
    t,
    workspaceActions({
      inventory: async (request) => {
        await reread?.promise;
        return inventory(request);
      },
    }),
  );
  await click('Uninstall');
  await click('Fail');
  assert.match(text(), /uninstall failed[\s\S]*uninstall Managed review/);
  reread = Promise.withResolvers();
  await click('Apply');
  assert.doesNotMatch(text(), /uninstall done/);
  assert.match(text(), /uninstall Managed review/);
  await act(async () => reread.resolve());
  assert.match(text(), /uninstall done/);
  assert.doesNotMatch(text(), /uninstall Managed review/);
});

test('a change of the catalogs reads them again, with the tallies of the installed resources', async (t) => {
  const added = [];
  const actions = workspaceActions({
    catalogs: async () => ({ catalogs: [{ name: 'Team' }, ...added], installedCountUnavailableScopes: ['project'] }),
    catalogPreset: async ({ id }) => added.push({ name: id }),
  });
  const { text, click } = await host(t, actions);
  await click('Manage Catalog');
  assert.match(text(), /catalogs: Team for 1/);
  assert.match(text(), /counts are partial: could not read the Project installation inventory/);
  await click('Use preset');
  assert.match(text(), /catalogs: Team,trusted for 1/);
});

test('the catalogs and the plugin clients are read with the workspace, before Add opens', async (t) => {
  const read = [];
  const { browse } = workspaceActions();
  const actions = workspaceActions({
    browse: () => {
      read.push('catalogs');
      return browse();
    },
  });
  const pluginInventory = async () => {
    read.push('plugins');
    return { clients: 'three clients' };
  };
  const page = await host(t, actions, { pluginInventory });
  assert.deepEqual(read, ['catalogs', 'plugins']);
  await page.click('Add');
  assert.match(page.text(), /Review source: three clients/);
  assert.equal(read.length, 2);
});

test('the dashboard waits for its first workspace, and keeps it while a refresh runs or fails', async (t) => {
  const reads = [];
  const { browse } = workspaceActions();
  const page = await host(
    t,
    workspaceActions({
      browse: () => {
        const read = Promise.withResolvers();
        reads.push(read);
        return read.promise;
      },
    }),
  );
  const settle = (index, method, value) => act(async () => reads[index][method](value));
  assert.match(page.text(), /stop: loading/);
  await settle(0, 'resolve', await browse());
  assert.doesNotMatch(page.text(), /stop:/);
  assert.match(page.text(), /user: review \/ local/);
  // Both scopes are read already.
  await page.click('Project');
  assert.match(page.text(), /project: local \/ review/);
  assert.equal(reads.length, 1);

  await page.click('Refresh');
  assert.match(page.text(), /project: local \/ review[\s\S]*stop: refreshing/);
  await settle(1, 'reject', new Error('Bad catalogs'));
  assert.doesNotMatch(page.text(), /stop:/);
  assert.match(page.text(), /project: local \/ review Bad catalogs/);
});

test('the dashboard stops when its first workspace fails', async (t) => {
  const browse = async () => {
    throw new Error('Bad catalogs');
  };
  const failed = await host(t, workspaceActions({ browse }));
  assert.match(failed.text(), /stop: failed Bad catalogs/);
});

test('the dashboard stops when an inventory needs a migration', async (t) => {
  const migrations = async () => [{ label: 'Home', state: 'required' }];
  const outdated = await host(t, workspaceActions({ migrations }));
  assert.match(outdated.text(), /stop: outdated Home/);
});

test('an exported catalog configuration is copied by the host', async (t) => {
  const copied = [];
  const actions = workspaceActions({
    catalogExport: async () => 'the configuration',
    copyText: async (text) => copied.push(text),
  });
  const { click } = await host(t, actions);
  await click('Manage Catalog');
  await click('Export');
  assert.deepEqual(copied, ['the configuration']);
});
