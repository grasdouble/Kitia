import { createElement as h, Fragment, useMemo, useState } from 'react';

import { useDashboardResource } from './state.js';

function marketContribution(registration) {
  return { kind: 'plugin', mode: 'add', client: registration.client, marketplace: registration.name };
}

function nativeScopeChoices(client) {
  const scopes = client === 'claude' ? ['user', 'project', 'local'] : ['user', 'project'];
  return scopes.map((value) => ({ value, label: value }));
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

function offerControls({ Box, Field, Select, Action }, offers, filters, setFilters, reload) {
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
    h(Action, { label: 'Reload offers', shortcut: 'r', onActivate: reload }),
  );
}

function createOffers({ Box, Text, Busy = Text, Heading, Action, Field, Select }, { OfferInstall, inventory }) {
  const SelectedOffer = createOfferSelection({ Text, OfferInstall, inventory });
  return function Offers({ loadOffers, onBack, scope, active }) {
    const [revision, advance] = useState(0);
    const result = useDashboardResource(loadOffers, revision);
    const [filters, setFilters] = useState({ query: '', client: '', marketplace: '', sort: '' });
    const [selected, setSelected] = useState();
    const [target, setTarget] = useState(scope);
    const [variant, setVariant] = useState();
    const allOffers = result.value?.offers ?? [];
    const groups = groupOffers(matchingOffers(allOffers, filters));
    const group = groups.find(({ key }) => key === selected) ?? groups[0];
    return h(
      Box,
      { active },
      h(Heading, null, 'Available plugin offers'),
      offerControls({ Box, Field, Select, Action }, allOffers, filters, setFilters, () => advance(revision + 1)),
      h(Action, { label: 'Back to Marketplace', onActivate: onBack }),
      result.loading ? h(Busy, { role: 'status' }, 'Loading plugin offers…') : null,
      result.error ? h(Text, { role: 'alert' }, result.error.message) : null,
      groups.map((item) =>
        h(Action, {
          key: item.key,
          selected: item === group,
          label: offerLabel(item),
          onActivate: () => setSelected(item.key),
        }),
      ),
      group
        ? offerDetails({ Box, Select }, { group, variant, setVariant, target, setTarget, SelectedOffer, active })
        : null,
    );
  };
}

function offerDetails({ Box, Select }, { group, variant, setVariant, target, setTarget, SelectedOffer, active }) {
  const { offers } = group;
  const offer = offers.find((item) => offerIdentity(item) === variant) ?? offers[0];
  const options = nativeScopeChoices(offer.plugin.client);
  const scope = options.some(({ value }) => value === target) ? target : 'project';
  return h(
    Box,
    null,
    offers.length > 1
      ? h(Select, {
          label: 'Plugin offer',
          options: offers.map((item) => ({
            value: offerIdentity(item),
            label: `${item.plugin.client} · ${item.market.name}`,
          })),
          value: offerIdentity(offer),
          onChange: setVariant,
        })
      : null,
    h(Select, { label: 'Install scope', options, value: scope, onChange: setTarget }),
    h(SelectedOffer, { key: `${offerIdentity(offer)}:${scope}`, offer, scope, active }),
  );
}

function inventoryScope({ scope }) {
  return scope === 'project' || scope === 'local' ? 'project' : 'user';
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

export function createMarketplaceDashboard(primitives, services) {
  const {
    Box,
    Heading,
    Text,
    Select,
    Action,
    NativeInventory,
    Manager,
    Contribution,
    MarketplacePanel = Fragment,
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
    };
    return h(
      Box,
      null,
      h(Heading, null, 'Marketplace'),
      h(Select, {
        label: 'Scope',
        options: nativeScopeChoices('copilot'),
        value: scope,
        onChange: switchScope,
      }),
      h(
        Box,
        { row: true },
        h(Action, { label: 'Installed plugins', shortcut: 'i', onActivate: () => setView('inventory') }),
        h(Action, { label: 'Add', shortcut: 'a', onActivate: () => setView('offers') }),
        h(Action, { label: 'Manage Marketplace', shortcut: 'g', onActivate: () => setView('management') }),
      ),
      h(
        MarketplacePanel,
        null,
        selection
          ? h(Contribution, { resource: selection, onBack: () => setSelection(null) })
          : marketplacePage({ Offers, Text, NativeInventory, Manager, Action, Box }, context),
      ),
    );
  };
}

function marketplacePage({ Offers, Text, NativeInventory, Manager, Action, Box }, props) {
  const { services, manager, scope, view, setView, active, marketplaces, installed, loadOffers, setSelection } = props;
  if (view === 'inventory') return installedPage(Text, NativeInventory, installed, services, scope, active);
  if (marketplaces.error) return h(Text, { role: 'alert' }, marketplaces.error.message);
  if (marketplaces.loading) return h(Text, { role: 'status' }, 'Loading marketplaces…');
  if (view === 'offers') return h(Offers, { loadOffers, scope, active, onBack: () => setView('inventory') });
  return h(
    Box,
    null,
    h(Manager, { ...manager, data: marketplaces.value, active }),
    marketplaces.value.registrations.map((registration) =>
      h(Action, {
        key: `${registration.client}:${registration.name}`,
        label: `Contribute plugin to ${registration.name} (${registration.client})`,
        onActivate: () => setSelection(marketContribution(registration)),
      }),
    ),
  );
}

function installedPage(Text, NativeInventory, installed, services, scope, active) {
  if (installed.error) return h(Text, { role: 'alert' }, installed.error.message);
  if (installed.loading) return h(Text, { role: 'status' }, 'Loading installed plugins…');
  return h(NativeInventory, {
    ...services.installed,
    ...filterInventory(installed.value, scope),
    key: scope,
    scope,
    active,
    load: async () => filterInventory(await services.inventory(scope), scope),
  });
}

function filterInventory(result, scope) {
  return { ...result, plugins: result.plugins.filter((plugin) => inventoryScope(plugin) === scope) };
}
