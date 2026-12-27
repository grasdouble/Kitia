import assert from 'node:assert/strict';
import test from 'node:test';

import { JSDOM } from 'jsdom';
import { act, createElement as h } from 'react';
import { createRoot } from 'react-dom/client';

import { createDashboard, createMarketplaceDashboard } from '../index.js';

const components = {
  Box: ({ children }) => h('section', null, children),
  Text: 'p',
  Heading: 'h2',
  Field: ({ label, value, onChange }) =>
    h('input', { 'aria-label': label, defaultValue: value, onInput: (event) => onChange(event.target.value) }),
  Select: ({ label, value, options, onChange }) =>
    h(
      'select',
      { 'aria-label': label, value, onChange: (event) => onChange(event.target.value) },
      options.map(({ value, label }) => h('option', { key: value, value }, label)),
    ),
  Action: ({ label, disabled, onActivate }) => h('button', { disabled, onClick: onActivate }, label),
  Enabled: ({ active, children }) => h('section', { inert: !active }, children),
  Dialog: ({ title, subtitle, closeLabel = 'Cancel', onClose, children }) =>
    h(
      'section',
      { role: 'dialog' },
      h('h2', null, title),
      subtitle,
      children,
      onClose && h('button', { onClick: onClose }, closeLabel),
    ),
  CatalogManager: ({ catalogs, onAddPreset }) =>
    h(
      'section',
      null,
      catalogs.map(({ name }) => name).join(', '),
      h('button', { onClick: () => onAddPreset('trusted') }, 'Use preset'),
    ),
  CatalogList: ({ resources, onSelect, onInstall }) =>
    resources.map((resource) =>
      h(
        'section',
        { key: resource.key },
        h('button', { onClick: () => onSelect(resource.key, resource) }, resource.name),
        h('button', { onClick: () => onInstall(resource) }, `Install ${resource.name}`),
      ),
    ),
  Inspection: ({ title, revisions, onRevisionSelect, files }) =>
    h(
      'section',
      null,
      title,
      files?.map(({ contents }) => contents).join(' '),
      revisions?.map(({ ref }) => h('button', { key: ref, onClick: () => onRevisionSelect(ref) }, `Revision ${ref}`)),
    ),
  Contribution: ({ resource, onBack }) =>
    h('button', { onClick: onBack }, `Back from ${resource.name ?? resource.marketplace}`),
};

async function host(t, Component, props) {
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
      (button) => !button.closest('[inert]') && button.textContent === label,
    );
    assert.equal(buttons.length, 1, JSON.stringify({ label, text: text() }));
    await act(async () => buttons[0].click());
  };
  const set = async (selector, value, type) => {
    const field = document.querySelector(selector);
    assert.ok(field, selector);
    field.value = value;
    await act(async () => field.dispatchEvent(new window.Event(type, { bubbles: true })));
  };
  await act(async () => root.render(h(Component, props)));
  return { text, click, set };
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

function workspaceFixture() {
  const requests = [];
  const installed = { project: [local], user: [managed] };
  const baseReview = (scope, resource, token) => ({
    token,
    scope,
    resource,
    paths: resource.paths ?? [],
    audit: { complete: true, findings: [] },
  });
  let stale = true;
  let accepted;
  return {
    requests,
    actions: {
      session: async () => ({ version: '1.2.3', roots: { project: '/project', user: '/user' }, firstRun: true }),
      inventory: async ({ scope }) => ({ resources: installed[scope], errors: [] }),
      migrations: async () => [{ label: 'Project', state: 'required' }],
      checkVersion: async () => ({ status: 'update', latest: '2.0.0', manager: 'npm' }),
      requestUpdate: async () => {
        throw new Error('Installer unavailable');
      },
      localInspection: async ({ id }) => ({ files: [{ contents: `Preview ${id}` }], audit: { complete: true } }),
      sourceInspection: async ({ ref = 'pin' }) => ({
        ref,
        files: [{ contents: `Source at ${ref}` }],
        audit: { complete: true },
      }),
      history: async () => [{ ref: 'old' }],
      browse: async () => ({ resources: [source], pluginGroups: [], errors: [] }),
      catalogs: async () => ({ catalogs: [{ name: requests.includes('trusted') ? 'Trusted preset' : 'Team' }] }),
      catalogPreset: async ({ id }) => {
        requests.push(id);
      },
      review: async (request) => {
        requests.push(request);
        return baseReview(request.scope, source, request.operation);
      },
      reviewRemoval: async ({ scope }) => baseReview(scope, local, 'initial'),
      confirmRemoval: async ({ token, confirmed }) => {
        assert.deepEqual({ token, confirmed }, { token: 'initial', confirmed: true });
        return baseReview('project', local, 'final');
      },
      apply: async ({ token, confirmed }) => {
        assert.equal(confirmed, true);
        if (token === 'final' && stale) {
          stale = false;
          throw new Error('Files changed; review again');
        }
        if (token === 'final') installed.project = [];
        if (token === 'install') {
          accepted = requests.findLast(({ operation }) => operation === 'install');
          installed[accepted.scope] = [
            ...installed[accepted.scope],
            { ...managed, key: 'new', name: 'New installation' },
          ];
        }
      },
      cancel: async ({ token }) => {
        requests.push(`cancel:${token}`);
      },
    },
  };
}

test('dashboard keeps scope, revisions, and reviewed changes distinct across guide and catalog navigation', async (t) => {
  const { actions, requests } = workspaceFixture();
  const Dashboard = createDashboard(components);
  const { text, click, set } = await host(t, Dashboard, { actions });
  assert.match(text(), /Getting started · 1 of 3/);
  assert.match(text(), /Project inventory requires attention/);
  await click('Next');
  await click('Next');
  await click('Finish guide');
  await click('Update');
  assert.match(text(), /Installer unavailable/);
  await click('Revisions');
  await click('Revision old');
  assert.match(text(), /Source at old/);
  await click('Install this revision');
  assert.match(text(), /Target: \/user/);
  await click('Cancel');
  await click('Hide unmanaged');
  await set('select[aria-label="Scope"]', 'project', 'change');
  assert.match(text(), /Project: 1 · User: 1 · Updates: 0.*No installed artifacts match/s);
  await click('Show unmanaged');
  await click('Preview / audit');
  assert.match(text(), /Preview local/);
  await click('Cancel');
  for (const [cancel, fail] of [
    [true, false],
    [false, true],
    [false, false],
  ]) {
    await click('Remove unmanaged');
    assert.match(text(), /Continue to final confirmation/);
    await click('Continue to final confirmation');
    assert.match(text(), /Permanently remove/);
    if (!cancel) await click('Permanently remove');
    if (fail) assert.match(text(), /Files changed; review again/);
    await click('Cancel');
  }
  assert.match(text(), /Project: 0 · User: 1/);
  assert.ok(requests.includes('cancel:final'));
  await click('Add');
  await click('Review source');
  await click('Preview / audit');
  assert.match(text(), /Source at pin/);
  await click('Cancel');
  await click('Install Review source');
  await set('[role="dialog"] select[aria-label="Scope"]', 'project', 'change');
  await click('claude');
  await click('Review installation');
  await click('Apply reviewed changes');
  await click('Cancel');
  assert.deepEqual(requests.find(({ operation }) => operation === 'install').destinations, ['standard', 'claude']);
  await click('Back to Catalog');
  assert.match(text(), /New installation/);
  await click('Manage Catalog');
  await click('Use preset');
  assert.match(text(), /Trusted preset/);
});

test('marketplace loads scoped installed plugins, browses registered offers and opens the contribution selector', async (t) => {
  const registration = { name: 'Team', registrationId: 'Team', client: 'claude', source: 'acme/team' };
  const copilotRegistration = {
    name: 'team',
    registrationId: 'team',
    client: 'copilot',
    source: 'https://github.com/acme/team.git',
  };
  let marketplaceReads = 0;
  const Marketplace = createMarketplaceDashboard(
    {
      ...components,
      terminalLayout: true,
      Manager: ({ data }) => h('h3', null, `Manage ${data.registrations[0].name}`),
      NativeInventory: ({ plugins }) => h('h3', null, `Installed ${plugins.map(({ id }) => id).join(', ')}`),
    },
    {
      marketplaces: async () => {
        marketplaceReads += 1;
        return { registrations: [registration, copilotRegistration] };
      },
      inventory: async () => ({
        plugins: [
          { id: 'project-plugin', scope: 'project' },
          { id: 'local-plugin', scope: 'local' },
          { id: 'managed-plugin', scope: 'managed' },
        ],
      }),
      offers: async (registrations) => {
        assert.deepEqual(registrations, [registration, copilotRegistration]);
        return {
          offers: [
            { market: registration, plugin: { id: 'review@team', client: 'claude', marketplace: 'team' } },
            { market: copilotRegistration, plugin: { id: 'review@team', client: 'copilot', marketplace: 'team' } },
            { market: copilotRegistration, plugin: { id: 'check@team', client: 'copilot', marketplace: 'team' } },
          ],
        };
      },
      OfferInstall: ({ offer, scope }) =>
        h('p', null, `Install ${offer.plugin.id} via ${offer.market.client} in ${scope}`),
    },
  );
  const { text, click, set } = await host(t, Marketplace, { scope: 'project', switchScope: () => {}, active: true });
  assert.match(text(), /Installed project-plugin, local-plugin/);
  assert.doesNotMatch(text(), /managed-plugin/);
  await click('Add');
  await click('review · Team · claude, copilot');
  assert.doesNotMatch(text(), /Install review@team via claude/);
  await click('Install plugin');
  assert.match(text(), /Install review@team via claude in project/);
  await set(
    'select[aria-label="Plugin offer"]',
    JSON.stringify(['copilot', 'review@team', 'team', copilotRegistration.source]),
    'change',
  );
  assert.match(text(), /Install review@team via copilot in project/);
  await set('select[aria-label="Client"]', 'copilot', 'change');
  assert.doesNotMatch(text(), /review · Team · claude, copilot|Install review@team via claude/);
  await click('check@team · copilot');
  assert.doesNotMatch(text(), /Install check@team via copilot/);
  await click('Install plugin');
  assert.match(text(), /Install check@team via copilot in project/);
  await click('Back to Marketplace');
  await click('Manage Marketplace');
  assert.match(text(), /Manage Team/);
  await click('Contribute plugin to Team (claude)');
  await click('Back from Team');
  assert.match(text(), /Manage Team/);
  assert.equal(marketplaceReads, 1);
});

test('an offer installs from its marketplace, not from the external source of its package', async (t) => {
  const market = { name: 'team', registrationId: 'team', client: 'copilot', source: 'github/awesome-copilot' };
  const plugin = {
    id: 'review@team',
    client: 'copilot',
    marketplace: 'team',
    provenance: 'https://github.com/other/review',
  };
  const Marketplace = createMarketplaceDashboard(
    { ...components, terminalLayout: true, NativeInventory: () => null },
    {
      marketplaces: async () => ({ registrations: [market] }),
      inventory: async () => ({ plugins: [] }),
      offers: async () => ({ offers: [{ market, plugin }] }),
      OfferInstall: ({ plugins }) => h('p', null, `Marketplace of the offer: ${plugins[0].sourceRepository}`),
    },
  );
  const { text, click } = await host(t, Marketplace, { scope: 'project', switchScope: () => {}, active: true });
  await click('Add');
  await click('Install plugin');
  assert.match(text(), /Marketplace of the offer: github\/awesome-copilot/);
});

test('inventory search matches every term, in any order, against the metadata of a resource', async (t) => {
  const { actions } = workspaceFixture();
  const issues = [{ code: 'UPDATE_AVAILABLE', paths: ['.agents/skills/review/SKILL.md'] }];
  const outdated = { ...managed, status: 'current', issues };
  const Dashboard = createDashboard(components);
  const { set } = await host(t, Dashboard, {
    actions: {
      ...actions,
      session: async () => ({ roots: {} }),
      inventory: async ({ scope }) => ({ resources: scope === 'user' ? [outdated, local] : [], errors: [] }),
    },
  });
  const found = async (query) => {
    await set('input[aria-label="Search"]', query, 'input');
    return [...document.querySelectorAll('button')]
      .map((button) => button.textContent)
      .filter((label) => label.includes(' · '))
      .map((label) => label.split(' · ')[0]);
  };

  assert.deepEqual(await found('  review   user '), ['Managed review', 'Local review']);
  assert.deepEqual(await found('available team'), ['Managed review']);
  assert.deepEqual(await found('skill unmanaged local'), ['Local review']);
  assert.deepEqual(await found('update_available skills/review'), ['Managed review']);
  assert.deepEqual(await found('review nothing'), []);
});

const latePreviews = {
  resolve: { files: [{ contents: 'Stale preview' }], audit: { complete: true } },
  reject: new Error('Stale failure'),
};

for (const [settle, value] of Object.entries(latePreviews)) {
  test(`a closed preview that ${settle}s late leaves the newer dialog in place`, async (t) => {
    const { actions } = workspaceFixture();
    const late = Promise.withResolvers();
    const Dashboard = createDashboard(components);
    const { text, click } = await host(t, Dashboard, {
      actions: { ...actions, session: async () => ({ roots: { user: '/user' } }), localInspection: () => late.promise },
    });
    await click('Later');
    await click('Preview / audit');
    await click('Cancel');
    await click('Update');
    assert.match(text(), /Apply reviewed changes/);
    await act(async () => late[settle](value));
    assert.match(text(), /Apply reviewed changes/);
    assert.doesNotMatch(text(), /Stale/);
  });
}

test('the final review names its source, revision, and target', async (t) => {
  const { actions } = workspaceFixture();
  const pinned = 'a'.repeat(40);
  const chosen = 'b'.repeat(40);
  const reviewed = { ...source, sourceRepository: 'org/tools', sourceRef: pinned };
  const Dashboard = createDashboard(components);
  const { text, click } = await host(t, Dashboard, {
    actions: {
      ...actions,
      session: async () => ({ roots: { user: '/home/sample' } }),
      history: async () => [{ ref: chosen }],
      review: async ({ scope, ref = pinned }) => ({
        token: 'reviewed',
        scope,
        ref,
        resource: reviewed,
        paths: managed.paths,
        audit: { complete: true, findings: [] },
      }),
    },
  });

  await click('Later');
  await click('Update');
  assert.match(text(), /Source: Team · skill:review · org\/tools/);
  assert.ok(text().includes(`Revision: ${pinned}`), text());
  assert.ok(text().includes('Target: /home/sample'), text());
  await click('Cancel');
  await click('Revisions');
  await click(`Revision ${chosen}`);
  await click('Install this revision');
  await click('Review installation');
  assert.ok(text().includes(`Selected revision: ${chosen} (catalog pin unchanged)`), text());
});
