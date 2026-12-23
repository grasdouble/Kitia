import { createElement as h, Fragment, useMemo, useState } from 'react';

import { useDashboardResource } from './state.js';

function marketContribution(registration) {
  return { kind: 'plugin', mode: 'add', client: registration.client, marketplace: registration.name };
}

const scopeLabels = { user: 'User', project: 'Project', local: 'Local' };

function nativeScopeChoices(client, terminalLayout) {
  const scopes = client === 'claude' ? ['user', 'project', 'local'] : ['user', 'project'];
  return scopes.map((value) => ({ value, label: terminalLayout ? scopeLabels[value] : value }));
}

function offerIdentity({ market, plugin }) {
  return JSON.stringify([plugin.client, plugin.id, market.registrationId, market.source]);
}

function marketplaceIdentity(market) {
  const match = /^(?:https:\/\/github\.com\/)?([\w.-]+\/[\w.-]+?)(?:\.git)?\/?( # [^\s]+)?$/i.exec(market.source ?? '');
  if (match) return ['github', match[1].toLowerCase(), match[2]];
  if (/^(?:Local: )?(?:\/|[a-z]:[/\\])/i.test(market.source ?? '')) return ['local', market.source];
  return ['registration', market.client, market.registrationId, market.source];
}

function groupOffers(offers) {
  const groups = new Map();
  for (const offer of offers) {
    const name = offer.plugin.id.split('@')[0];
    const key = JSON.stringify([marketplaceIdentity(offer.market), name]);
    const group = groups.get(key);
    if (group) group.offers.push(offer);
    else groups.set(key, { key, name, offers: [offer] });
  }
  return [...groups.values()];
}

function offerLabel({ name, offers }) {
  if (offers.length === 1) return `${offers[0].plugin.id} · ${offers[0].plugin.client}`;
  return `${name} · ${offers[0].market.name} · ${offers.map(({ plugin }) => plugin.client).join(', ')}`;
}

const all = { value: '', label: 'All' };
const offerSort = [
  { value: '', label: 'Default' },
  { value: 'id', label: 'Name' },
  { value: 'marketplace', label: 'Marketplace' },
  { value: 'client', label: 'Client' },
];

function facetOptions(offers, field) {
  const values = new Set(offers.map(({ plugin }) => plugin[field]).filter(Boolean));
  return [all, ...[...values].sort().map((value) => ({ value, label: value }))];
}

function matchingOffers(offers, { query, client, marketplace, sort }) {
  const normalized = query.trim().toLocaleLowerCase();
  const matching = offers.filter(({ plugin }) => {
    if (client && plugin.client !== client) return false;
    if (marketplace && plugin.marketplace !== marketplace) return false;
    return !normalized || `${plugin.id} ${plugin.description ?? ''}`.toLocaleLowerCase().includes(normalized);
  });
  if (sort) matching.sort((left, right) => (left.plugin[sort] ?? '').localeCompare(right.plugin[sort] ?? ''));
  return matching;
}

function offerControls({ Box, Field, Select }, offers, filters, setFilters, trailing) {
  const set = (key) => (value) => setFilters((current) => ({ ...current, [key]: value }));
  return h(
    Box,
    { row: true },
    h(Field, { label: 'Search', value: filters.query, onChange: set('query') }),
    h(Select, {
      label: 'Client',
      options: facetOptions(offers, 'client'),
      value: filters.client,
      onChange: set('client'),
    }),
    h(Select, {
      label: 'Marketplace',
      options: facetOptions(offers, 'marketplace'),
      value: filters.marketplace,
      onChange: set('marketplace'),
    }),
    h(Select, { label: 'Sort by', options: offerSort, value: filters.sort, onChange: set('sort') }),
    trailing,
  );
}

function offerLoadingState(Text, Busy, result) {
  return [
    result.loading ? h(Busy, { role: 'status' }, 'Loading plugin offers…') : null,
    result.error ? h(Text, { role: 'alert' }, result.error.message) : null,
  ];
}

function offerGroupList({ Box, Heading, Text, Action, groups, group, loading, setSelected }) {
  return h(
    Box,
    { inventory: true, label: 'Marketplace offers' },
    h(Heading, null, `MARKETPLACE OFFERS · ${groups.length} results`),
    h(Text, null, 'PLUGIN                               CLIENTS'),
    groups.map((item, index) =>
      h(Action, {
        key: item.key,
        selected: item === group,
        fullWidth: true,
        shortcut: String(index + 1),
        label: offerLabel(item),
        onActivate: () => setSelected(item.key),
      }),
    ),
    !groups.length && !loading ? h(Text, null, 'No offers match the current filters.') : null,
  );
}

function offerDetailsPane({ DetailsPane, Text, OfferDetails, group, active, scope }) {
  return h(
    DetailsPane,
    { inventory: true },
    h(Text, { bold: true }, 'DETAILS'),
    group
      ? h(OfferDetails, { key: `${group.key}:${scope}`, group, active, scope })
      : h(Text, null, 'Select an offer to view its details.'),
  );
}

function offerIssuePanel(Box, Heading, Text, issues) {
  if (!issues.length) return null;
  return h(
    Box,
    null,
    h(Heading, null, `Client / marketplace issues (${issues.length})`),
    issues.map((issue) => h(Text, { key: issue }, issue)),
  );
}

function marketplaceOfferIssues(result) {
  return [
    ...(result.value?.empty ?? []).map(({ client, name }) => `${client}: ${name ?? 'No offers found'}`),
    ...(result.value?.unavailable ?? []).map(
      ({ client, name, error }) => `${client}: ${name ?? 'Unavailable'}${error ? ` · ${error.message ?? error}` : ''}`,
    ),
  ];
}

function offerToolbar(primitives, { allOffers, filters, setFilters, reload, onBack, issues }) {
  const { Box, Action, terminalLayout, MarketplaceIssues, MarketplaceBack } = primitives;
  const refresh = h(Action, {
    label: terminalLayout ? 'Reload list' : 'Reload offers',
    shortcut: 'r',
    onActivate: reload,
  });
  const back = h(Action, { label: 'Back to Marketplace', onActivate: onBack });
  if (!terminalLayout)
    return h(Fragment, null, offerControls(primitives, allOffers, filters, setFilters, refresh), back);
  return h(
    Fragment,
    null,
    MarketplaceBack ? h(MarketplaceBack, { onBack }) : null,
    offerControls(primitives, allOffers, filters, setFilters),
    h(
      Box,
      { row: true, controls: 'toolbar' },
      back,
      refresh,
      MarketplaceIssues ? h(MarketplaceIssues, { issues }) : null,
    ),
  );
}

function createOffers(primitives, services) {
  const { Box, Text, Busy = Text, Heading, Action, Enabled = Box, OfferTable, terminalLayout } = primitives;
  const SelectedOffer = createOfferSelection({
    Text,
    OfferInstall: services.OfferInstall,
    inventory: services.inventory,
  });
  const Workspace = primitives.Workspace ?? Box;
  const DetailsPane = primitives.DetailsPane ?? Box;
  const OfferDetails = createOfferDetails(primitives, services, SelectedOffer);
  return function Offers({ loadOffers, onBack, active, scope }) {
    const [revision, advance] = useState(0);
    const result = useDashboardResource(loadOffers, revision);
    const [filters, setFilters] = useState({ query: '', client: '', marketplace: '', sort: '' });
    const [selected, setSelected] = useState();
    const allOffers = result.value?.offers ?? [];
    const groups = groupOffers(matchingOffers(allOffers, filters));
    const group = groups.find(({ key }) => key === selected) ?? groups[0];
    const marketplaceIssues = marketplaceOfferIssues(result);
    return h(
      Box,
      { active, inventory: terminalLayout },
      terminalLayout ? null : h(Heading, null, 'Available plugin offers'),
      h(
        Enabled,
        { active, navigation: true },
        offerToolbar(primitives, {
          allOffers,
          filters,
          setFilters,
          reload: () => advance(revision + 1),
          onBack,
          issues: marketplaceIssues,
        }),
      ),
      ...offerLoadingState(Text, Busy, result),
      h(
        Workspace,
        { inventory: true, joined: terminalLayout },
        h(
          Enabled,
          { active, navigation: true },
          OfferTable
            ? h(OfferTable, {
                rows: groups,
                selected: group,
                label: offerLabel,
                onSelect: setSelected,
                loading: result.loading,
              })
            : offerGroupList({ Box, Heading, Text, Action, groups, group, loading: result.loading, setSelected }),
        ),
        offerDetailsPane({ DetailsPane, Text, OfferDetails, group, active, scope }),
      ),
      terminalLayout ? null : offerIssuePanel(Box, Heading, Text, marketplaceIssues),
    );
  };
}

function createOfferDetails(primitives, services, SelectedOffer) {
  const { Box, Text, Heading, Action, Select, terminalLayout } = primitives;
  const OfferInstallFrame = primitives.OfferInstallFrame ?? Box;
  return function OfferDetails({ group, active, scope: initialScope }) {
    const { offers } = group;
    const [variant, setVariant] = useState();
    const [target, setTarget] = useState(initialScope ?? 'user');
    const [installing, setInstalling] = useState(!terminalLayout);
    const [preview, setPreview] = useState(null);
    const [previewError, setPreviewError] = useState(null);
    const offer = offers.find((item) => offerIdentity(item) === variant) ?? offers[0];
    const { plugin, market } = offer;
    const scopeOptions = nativeScopeChoices(plugin.client, terminalLayout);
    const scope = scopeOptions.some(({ value }) => value === target) ? target : 'user';
    const inspect = async () => {
      setPreviewError(null);
      setPreview(null);
      try {
        setPreview(await services.previewOffer(offer));
      } catch (error) {
        setPreviewError(error);
      }
    };
    return h(
      Box,
      null,
      h(Text, { bold: true }, plugin.name ?? plugin.id),
      h(Text, null, plugin.description || 'No description available.'),
      h(Heading, null, 'CLIENT'),
      h(Text, null, offerClientLabel(plugin.client)),
      h(Heading, null, 'MARKETPLACE'),
      h(Text, null, market.name),
      h(Heading, null, 'SOURCE'),
      h(Text, null, market.source),
      offerVersion(Heading, Text, plugin.version),
      offerVariant(Select, offers, offer, setVariant),
      offerInstallControls({
        Box,
        OfferInstallFrame,
        Heading,
        Select,
        Action,
        SelectedOffer,
        installing,
        scopeOptions,
        scope,
        setTarget,
        startInstall: () => setInstalling(true),
        inspect,
        cancelInstall: () => setInstalling(false),
        offer,
        active,
      }),
      previewError ? h(Text, { role: 'alert' }, `Inspection failed: ${previewError.message}`) : null,
      offerPreview({ Box, Heading, Text, preview }),
    );
  };
}

function inventoryScope({ scope }) {
  return scope === 'project' || scope === 'local' ? 'project' : 'user';
}

function offerClientLabel(client) {
  return client === 'claude' ? 'Claude Code' : client === 'copilot' ? 'Copilot' : 'Oh My Pi';
}

function offerVersion(Heading, Text, version) {
  return version
    ? [h(Heading, { key: 'version-heading' }, 'VERSION'), h(Text, { key: 'version-value' }, version)]
    : null;
}

function offerVariant(Select, offers, offer, setVariant) {
  if (offers.length < 2) return null;
  return h(Select, {
    label: 'Plugin offer',
    options: offers.map((item) => ({
      value: offerIdentity(item),
      label: `${item.plugin.client} · ${item.market.name}`,
    })),
    value: offerIdentity(offer),
    onChange: setVariant,
  });
}

function offerInstallControls({
  Box,
  OfferInstallFrame,
  Heading,
  Select,
  Action,
  SelectedOffer,
  installing,
  scopeOptions,
  scope,
  setTarget,
  startInstall,
  inspect,
  cancelInstall,
  offer,
  active,
}) {
  if (!installing) {
    return h(
      Box,
      { row: true, controls: 'details' },
      h(Action, { label: 'Install plugin', shortcut: 'n', onActivate: startInstall }),
      h(Action, { label: 'Preview / audit', shortcut: 'p', onActivate: inspect }),
    );
  }
  return h(
    OfferInstallFrame,
    { onClose: cancelInstall },
    h(Heading, null, 'Install options'),
    h(Select, { label: 'Install scope', options: scopeOptions, value: scope, onChange: setTarget }),
    h(SelectedOffer, { key: `${offerIdentity(offer)}:${scope}`, offer, scope, active }),
    h(Action, { label: 'Cancel install', onActivate: cancelInstall }),
  );
}

function offerPreview({ Box, Heading, Text, preview }) {
  if (!preview) return null;
  return h(
    Box,
    null,
    h(Heading, null, 'Preview / audit'),
    h(Text, null, preview.audit?.complete ? 'Source inspection complete' : 'Source inspection incomplete'),
    ...(preview.audit?.findings ?? []).map((finding, index) =>
      h(
        Text,
        { key: `${finding.code ?? finding.path ?? 'finding'}-${index}` },
        `${finding.path ?? finding.code ?? 'source'} ${finding.message ?? finding.reason ?? ''}`,
      ),
    ),
  );
}

function createOfferSelection({ Text, OfferInstall, inventory }) {
  return function SelectedOffer({ offer, scope, active }) {
    const { plugin } = offer;
    const load = useMemo(
      () => async () => {
        const { plugins, clients } = await inventory(scope);
        const exact = plugins.find(
          (item) => item.id === plugin.id && item.client === plugin.client && item.scope === scope,
        );
        const selectedClient = clients?.find(({ client }) => client === plugin.client);
        const available = { ...plugin, sourceRepository: plugin.provenance, scope };
        if (selectedClient?.issues.some((issue) => issue.startsWith('Installed plugins unavailable'))) {
          available.operations = [];
        }
        return { plugins: [exact ?? available], clients: selectedClient ? [selectedClient] : [] };
      },
      [plugin, scope],
    );
    const result = useDashboardResource(load);
    if (result.loading) return h(Text, { role: 'status' }, 'Loading selected plugin…');
    if (result.error) return h(Text, { role: 'alert' }, result.error.message);
    return h(OfferInstall, { ...result.value, offer, scope, load, active });
  };
}

function marketplaceLoads(load) {
  let cached;
  function refresh() {
    const pending = Promise.resolve().then(load);
    cached = pending;
    void pending.catch(() => {
      if (cached === pending) cached = undefined;
    });
    return pending;
  }
  return { read: () => cached ?? refresh(), refresh };
}

function marketplaceToolbar(
  { Action, Box, Select, terminalLayout, TerminalManager },
  { view, setView, scope, switchScope },
) {
  if (TerminalManager || (terminalLayout && view !== 'inventory')) return null;
  return h(
    Fragment,
    null,
    h(Select, {
      label: 'Scope',
      options: nativeScopeChoices('copilot', terminalLayout),
      value: scope,
      onChange: switchScope,
    }),
    h(
      Box,
      { row: true },
      terminalLayout
        ? null
        : h(Action, { label: 'Installed plugins', shortcut: 'i', onActivate: () => setView('inventory') }),
      h(Action, {
        label: 'Add',
        shortcut: view === 'management' ? undefined : 'a',
        onActivate: () => setView('offers'),
      }),
      h(Action, { label: 'Manage Marketplace', shortcut: 'g', onActivate: () => setView('management') }),
    ),
  );
}

export function createMarketplaceDashboard(primitives, services) {
  const {
    Box,
    Heading,
    Text,
    Action,
    NativeInventory,
    Manager,
    Contribution,
    MarketplacePanel = Fragment,
    Enabled = Box,
    terminalLayout,
    TerminalManager = false,
  } = primitives;
  const Offers = createOffers(primitives, services);
  const { read, refresh } = marketplaceLoads(services.marketplaces);
  const manager = { ...services.manager, load: refresh };
  return function Marketplace({ scope, switchScope, active }) {
    const [view, setView] = useState('inventory');
    const [selection, setSelection] = useState(null);
    const marketplaces = useDashboardResource(read, view);
    const installed = useDashboardResource(services.inventory, scope);
    const registrations = marketplaces.value?.registrations;
    const loadOffers = useMemo(() => () => services.offers(registrations ?? []), [registrations]);
    const context = {
      services,
      manager,
      scope,
      view,
      setView,
      active,
      registrations,
      marketplaces,
      installed,
      loadOffers,
      setSelection,
      TerminalManager,
      inventoryControls: TerminalManager
        ? { switchScope, add: () => setView('offers'), manage: () => setView('management') }
        : undefined,
    };
    return h(
      Box,
      { inventory: terminalLayout },
      terminalLayout ? null : h(Heading, null, 'Marketplace'),
      h(
        Enabled,
        { active: active && !selection, navigation: true },
        marketplaceToolbar(primitives, { view, setView, scope, switchScope }),
      ),
      h(
        MarketplacePanel,
        terminalLayout ? { view, showShortcuts: !selection } : null,
        selection
          ? h(Contribution, { resource: selection, onBack: () => setSelection(null) })
          : marketplacePage({ Offers, Text, NativeInventory, Manager, Action, Box }, context),
      ),
    );
  };
}

function marketplacePage({ Offers, Text, NativeInventory, Manager, Action, Box }, props) {
  const { services, scope, view, setView, active, marketplaces, installed, loadOffers, inventoryControls } = props;
  if (view === 'inventory')
    return installedPage(Text, NativeInventory, installed, services, scope, active, inventoryControls);
  if (marketplaces.error) return h(Text, { role: 'alert' }, marketplaces.error.message);
  if (marketplaces.loading) return h(Text, { role: 'status' }, 'Loading marketplaces…');
  if (view === 'offers') return h(Offers, { loadOffers, active, scope, onBack: () => setView('inventory') });
  return marketplaceManagement({ Manager, Box, Action }, props);
}

function marketplaceManagement(
  { Manager, Box, Action },
  { manager, marketplaces, active, setView, setSelection, TerminalManager },
) {
  const marketplaceManager = {
    ...manager,
    browse: async () => setView('offers'),
    ...(TerminalManager
      ? {
          onBack: () => setView('inventory'),
          onContribute: (registration) => setSelection(marketContribution(registration)),
        }
      : {}),
  };
  return h(
    Box,
    { inventory: TerminalManager },
    h(Manager, { ...marketplaceManager, data: marketplaces.value, active }),
    TerminalManager
      ? null
      : marketplaces.value.registrations.map((registration) =>
          h(Action, {
            key: `${registration.client}:${registration.name}`,
            label: `Contribute plugin to ${registration.name} (${registration.client})`,
            onActivate: () => setSelection(marketContribution(registration)),
          }),
        ),
  );
}

function installedPage(Text, NativeInventory, installed, services, scope, active, dashboardControls) {
  if (installed.error) return h(Text, { role: 'alert' }, installed.error.message);
  if (installed.loading) return h(Text, { role: 'status' }, 'Loading installed plugins…');
  return h(NativeInventory, {
    ...services.installed,
    ...filterInventory(installed.value, scope),
    key: scope,
    scope,
    active,
    dashboardControls,
    load: async () => filterInventory(await services.inventory(scope), scope),
  });
}

function filterInventory(result, scope) {
  return { ...result, plugins: result.plugins.filter((plugin) => inventoryScope(plugin) === scope) };
}
