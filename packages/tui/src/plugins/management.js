import { Box } from 'ink';
import { createElement as h, useEffect, useId, useState } from 'react';

import { SortControl } from '../catalogs/facet-menu.js';
import { PageShortcuts } from '../dashboard/chrome.js';
import { SelectionDetails } from '../dashboard/details.js';
import { Busy } from '../dashboard/dialog.js';
import { ActionStop, ListStop } from '../dashboard/focus.js';
import { useWithoutGuide } from '../dashboard/ownership.js';
import { Box as DashboardBox, DashboardOverlay, Field, usePageTopChange } from '../dashboard/primitives.js';
import { Workspace } from '../dashboard/workspace.js';
import { ActionPane, BrowserToolbar, MarketTable, rowsAbove, useBrowserKeys, useListing } from './browser.js';
import { ContributePlugin } from './contribute.js';
import { useSelectedRow } from './installed.js';
import { ChangeMarketplace, RegisterMarketplace } from './market-actions.js';
import {
  arrangeMarketplaces,
  groupMarketplaces,
  missingClients,
  registrationState,
  removableRegistrations,
} from './market-list.js';
import { ActionFailure, OfferIssues } from './offer-actions.js';
import { emptyText, listingIssues, marketLabel } from './offer-list.js';
import { clientName, loadingInterval } from './texts.js';

const orders = [
  { value: 'marketplace', label: 'Marketplace' },
  { value: 'clients', label: 'Clients' },
];
// The kind and the name of the marketplace, its state, its source, its catalogs and its clients.
const detailRows = 14;

function MarketDetails({ group }) {
  const { name, source, catalogs, registrations } = group;
  const holders = registrations.map((market) =>
    market.name === name ? clientName(market.client) : marketLabel(market),
  );
  return h(SelectionDetails, {
    kind: 'marketplace',
    name,
    description: registrationState(group),
    joined: true,
    fields: [
      { label: 'SOURCE', value: source },
      { label: 'CATALOGS', value: catalogs.join(', ') },
      { label: 'CLIENTS', value: holders.length ? holders : 'No clients' },
    ],
  });
}

// What can be done with a marketplace, in the order of the buttons. The keys follow another one.
function marketActions(group, act) {
  if (!group) return {};
  const { registrations, target } = group;
  const missing = missingClients(group);
  const removable = removableRegistrations(group);
  const all = {
    add: missing.length > 0 && {
      label: 'Add to clients…',
      shortcut: '+',
      onActivate: () => act({ kind: 'register', target, available: missing }),
    },
    refresh: registrations.length > 0 && {
      label: 'Refresh registration',
      onActivate: () => act({ kind: 'refresh', registrations }),
    },
    remove: removable.length > 0 && {
      label: 'Remove registration',
      tone: 'danger',
      onActivate: () => act({ kind: 'remove', registrations: removable }),
    },
    contribute: registrations.length > 0 && {
      label: 'Contribute plugin',
      shortcut: 'c',
      onActivate: () => act({ kind: 'contribute', registrations }),
    },
  };
  return Object.fromEntries(Object.entries(all).filter(([, action]) => action));
}

function shortcutGroups({ add, refresh, remove, contribute }) {
  return {
    Actions: [
      refresh && 'R refresh',
      contribute && 'C contribute',
      'A register',
      add && '+ add to clients',
      remove && 'Delete remove',
      'Shift+R reload',
    ],
    Filters: ['/ search'],
    Navigation: ['I Catalog', 'M Marketplace', '↑↓ navigate', 'Esc back', 'Q quit'],
  };
}

const nothing = { inventory: { clients: [], marketplaces: [] }, offers: [], unavailable: [] };

// The marketplaces that the catalogs name, read again with every listing.
function useDiscovered(discoverSources, listed) {
  const [state, setState] = useState({ sources: [] });
  useEffect(() => {
    if (!listed) return;
    let open = true;
    const settle = (next) => {
      if (open) setState(next);
    };
    discoverSources().then(
      (sources) => settle({ sources }),
      (error) => settle({ sources: [], error }),
    );
    return () => {
      open = false;
    };
  }, [discoverSources, listed]);
  return state;
}

function useMarketList({ value, error }, discovered) {
  const [filter, setFilter] = useState({ query: '', sort: 'marketplace' });
  const [selected, select] = useState();
  const listed = value ?? nothing;
  const rows = arrangeMarketplaces(groupMarketplaces(listed.inventory.marketplaces, discovered.sources), filter);
  const group = useSelectedRow(rows, ({ key }) => key, selected);
  const change = (changes, fromFirst) => {
    setFilter({ ...filter, ...changes });
    select(fromFirst ? undefined : group?.key);
  };
  const problems = [error, discovered.error].filter(Boolean).map(({ message }) => message);
  return { filter, change, rows, group, select, issues: [...problems, ...listingIssues(listed)] };
}

const covers = {
  issues: ({ issues, onClose }) => h(OfferIssues, { issues, onClose }),
  failure: ({ message, onClose }) => h(ActionFailure, { message, onClose }),
  reloading: () => h(Busy, { interval: loadingInterval }, 'Reloading native clients…'),
  register: (props) => h(RegisterMarketplace, props),
  refresh: (props) => h(ChangeMarketplace, props),
  remove: (props) => h(ChangeMarketplace, props),
  contribute: ({ registrations, contributions, onClose }) =>
    h(ContributePlugin, { registrations, actions: contributions, onClose }),
};

function filterRow({ query, sort }, change) {
  return h(
    Box,
    { gap: 1, flexShrink: 0 },
    h(Field, { label: 'Search', slash: true, value: query, onChange: (value) => change({ query: value }, true) }),
    h(SortControl, { value: sort, options: orders, alone: true, onChange: (value) => change({ sort: value }) }),
  );
}

// The marketplaces registered in the clients, and the ones that the catalogs name.
export function ManageMarketplaces({ listing, discoverSources, refreshPlugins, onBack, ...ports }) {
  useWithoutGuide();
  const read = useListing(listing, refreshPlugins);
  const { filter, change, rows, group, select, issues } = useMarketList(
    read,
    useDiscovered(discoverSources, read.value),
  );
  const [cover, setCover] = useState(null);
  const listId = useId();
  const act = (next) => {
    // The list can change under the dialog: the selection stays on this marketplace.
    select(group?.key);
    setCover(next);
  };
  const close = () => setCover(null);
  const actions = marketActions(group, act);
  const reload = () => {
    act({ kind: 'reloading' });
    read.reload().then(close, ({ message }) => setCover({ kind: 'failure', message }));
  };
  useBrowserKeys({
    onBack,
    press: (input, key) => {
      if (input === 'r') actions.refresh?.onActivate();
      else if (key.delete) actions.remove?.onActivate();
    },
  });
  usePageTopChange(rowsAbove);
  const onChanged = () => read.reload().catch((error) => error);
  return h(
    DashboardBox,
    { inventory: true },
    filterRow(filter, change),
    h(BrowserToolbar, {
      onBack,
      register: () => act({ kind: 'register' }),
      loading: read.loading || cover?.kind === 'reloading',
      reload,
      reloadKey: 'R',
      issues,
      openIssues: () => act({ kind: 'issues', issues }),
    }),
    h(
      Workspace,
      { inventory: true, joined: true, bounded: true },
      h(MarketTable, {
        title: 'MANAGE MARKETPLACES',
        heading: 'MARKETPLACE',
        rows,
        selected: group,
        marketsOf: ({ registrations }) => registrations,
        onSelect: select,
        empty: emptyText({ loading: read.loading, filtered: Boolean(filter.query), issues }),
      }),
      h(
        ActionPane,
        { scrollKey: group?.key, actions: Object.values(actions), priorityRows: detailRows },
        group && h(MarketDetails, { group }),
      ),
    ),
    h(PageShortcuts, { groups: shortcutGroups(actions), compact: true, steady: true }),
    h(ActionStop),
    h(ListStop, { id: listId }),
    cover && h(DashboardOverlay, null, covers[cover.kind]({ ...ports, ...cover, onChanged, onClose: close })),
  );
}
