import { Box } from 'ink';
import { createElement as h, useId, useState } from 'react';

import { FilterControl, SortControl, useFacetMenu } from '../catalogs/facet-menu.js';
import { PageShortcuts } from '../dashboard/chrome.js';
import { SelectionDetails } from '../dashboard/details.js';
import { Busy } from '../dashboard/dialog.js';
import { ActionStop, ListStop } from '../dashboard/focus.js';
import { useWithoutGuide } from '../dashboard/ownership.js';
import { Box as DashboardBox, DashboardOverlay, Field, usePageTopChange } from '../dashboard/primitives.js';
import { DASHBOARD_THEME } from '../dashboard/theme.js';
import { Workspace } from '../dashboard/workspace.js';
import { ActionPane, BrowserToolbar, MarketTable, rowsAbove, useBrowserKeys, useListing } from './browser.js';
import { useSelectedRow } from './installed.js';
import { ActionFailure, InstallOffer, OfferIssues, PreviewOffer } from './offer-actions.js';
import {
  arrangeOffers,
  clientsOf,
  emptyText,
  installableOffers,
  listingIssues,
  marketplaceNames,
  previewableOffers,
} from './offer-list.js';
import { clientName, loadingInterval } from './texts.js';

const { semantic } = DASHBOARD_THEME;
const marketsOf = ({ offers }) => offers.map(({ market }) => market);

function OfferDetails({ group }) {
  const { market, plugin } = group.offers[0];
  const described = group.offers.find((offer) => offer.plugin.description);
  return h(SelectionDetails, {
    kind: 'plugin',
    name: group.name,
    description: described?.plugin.description ?? 'No description available.',
    joined: true,
    fields: [
      { label: 'CLIENT', value: clientsOf(marketsOf(group)).map(clientName).join(', ') },
      { label: 'MARKETPLACE', value: market.name },
      { label: 'SOURCE', value: plugin.provenance || market.source },
      { label: 'VERSION', value: plugin.version },
    ],
  });
}

const facets = [
  { label: 'Client', field: 'client', values: 'clients' },
  { label: 'Marketplace', field: 'marketplace', values: 'marketplaces' },
];
const orders = [
  { value: '', label: 'Default' },
  { value: 'name', label: 'Name' },
  { value: 'marketplace', label: 'Marketplace' },
  { value: 'clients', label: 'Clients' },
];
const everyOffer = { query: '', client: '', marketplace: '', sort: '' };

function filterRow(filter, change, menu) {
  return h(
    Box,
    { gap: 1, flexShrink: 0 },
    h(Field, { label: 'Search', slash: true, value: filter.query, onChange: (query) => change({ query }, true) }),
    facets.map((facet) => h(FilterControl, { key: facet.field, facet, value: filter[facet.field], open: menu.open })),
    h(SortControl, { value: filter.sort, options: orders, onChange: (sort) => change({ sort }) }),
  );
}

// The actions of the details, in the order of their buttons.
function offerActions(group, act) {
  if (!group) return [];
  return [
    installableOffers(group).length && {
      label: 'Install plugin',
      tone: 'primary',
      onActivate: () => act({ kind: 'install', group }),
    },
    previewableOffers(group).length && {
      label: 'Preview / audit',
      shortcut: 'p',
      onActivate: () => act({ kind: 'preview', group }),
    },
  ].filter(Boolean);
}

function shortcutGroups(group) {
  return {
    Actions: [
      group && installableOffers(group).length > 0 && 'Enter install',
      group && previewableOffers(group).length > 0 && 'P preview/audit',
      'Esc back',
      'R reload',
    ],
    Filters: ['/ search', 'Tab to Client / Marketplace'],
    Navigation: ['I Catalog', 'M Marketplace', '↑↓ navigate', 'Q quit'],
  };
}

const nothing = { inventory: { clients: [], marketplaces: [] }, offers: [], unavailable: [] };

function useOfferList({ value = nothing, error }) {
  const [filter, setFilter] = useState(everyOffer);
  const [selected, select] = useState();
  const { offers, inventory } = value;
  const markets = inventory.marketplaces;
  const names = marketplaceNames(markets);
  // A marketplace that is gone no longer filters.
  const applied = names.has(filter.marketplace) ? filter : { ...filter, marketplace: '' };
  const rows = arrangeOffers(offers, markets, applied);
  const group = useSelectedRow(rows, ({ key }) => key, selected);
  const change = (changes, fromFirst) => {
    setFilter({ ...applied, ...changes });
    select(fromFirst ? undefined : group?.key);
  };
  const issues = [...(error ? [error.message] : []), ...listingIssues(value)];
  const filtered = Boolean(applied.query || applied.client || applied.marketplace);
  return { filter: applied, change, rows, group, select, issues, markets, names, filtered };
}

const covers = {
  issues: ({ issues, onClose }) => h(OfferIssues, { issues, onClose }),
  failure: ({ message, onClose }) => h(ActionFailure, { message, onClose }),
  reloading: () => h(Busy, { interval: loadingInterval }, 'Reloading native clients…'),
  install: (props) => h(InstallOffer, props),
  preview: ({ group, onInspected, onClose, sourceInspection }) =>
    h(PreviewOffer, {
      group,
      inspectOffers: sourceInspection.inspectMarketplaceOffers,
      onInspected: (...inspected) => {
        onClose();
        onInspected(...inspected);
      },
      onClose,
    }),
};

// The offers of the marketplaces registered in the clients.
export function MarketplaceOffers({ listing, refreshPlugins, onBack, onInspected, ...ports }) {
  useWithoutGuide();
  const read = useListing(listing, refreshPlugins);
  const list = useOfferList(read);
  const [cover, setCover] = useState(null);
  const listId = useId();
  const close = () => setCover(null);
  const { filter, change, rows, group, issues, names } = list;
  const values = { clients: ['claude', 'copilot', 'omp'].map(clientName), marketplaces: [...names.keys()] };
  const menu = useFacetMenu(filter, values, ({ field }, value) => change({ [field]: value }, true));
  const actions = offerActions(group, setCover);
  const reload = () => {
    setCover({ kind: 'reloading' });
    read.reload().then(close, ({ message }) => setCover({ kind: 'failure', message }));
  };
  const install = actions.find(({ tone }) => tone === 'primary')?.onActivate;
  useBrowserKeys({
    menu,
    onBack,
    press: (_input, key, controlFocused) => {
      if (key.return && !controlFocused()) install?.();
    },
  });
  usePageTopChange(rowsAbove);
  const onChanged = () => read.reload().catch((error) => error);
  return h(
    DashboardBox,
    { inventory: true },
    filterRow(filter, change, menu),
    h(BrowserToolbar, {
      onBack,
      loading: read.loading || cover?.kind === 'reloading',
      reload,
      reloadKey: 'r',
      issues,
      openIssues: () => setCover({ kind: 'issues', issues }),
    }),
    h(
      Workspace,
      { inventory: true, joined: true, bounded: true },
      h(MarketTable, {
        title: 'MARKETPLACE OFFERS',
        heading: 'PLUGIN',
        rows,
        selected: group,
        marketsOf,
        tone: semantic.kind.plugin,
        onSelect: list.select,
        empty: emptyText({ ...read, ...list }),
      }),
      h(ActionPane, { scrollKey: group?.key, actions }, group && h(OfferDetails, { group })),
    ),
    h(PageShortcuts, { groups: shortcutGroups(group), compact: true, steady: true }),
    h(ActionStop),
    h(ListStop, { id: listId }),
    // Last, so that it is drawn over the page.
    menu.element,
    cover &&
      h(DashboardOverlay, null, covers[cover.kind]({ ...ports, ...cover, onChanged, onInspected, onClose: close })),
  );
}
