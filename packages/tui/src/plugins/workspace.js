import { Text, useFocusManager, useInput } from 'ink';
import { createElement as h, Fragment, useState } from 'react';

import { ShortcutPanel, useSpaciousDashboard } from '../dashboard/chrome.js';
import {
  Action,
  Box,
  Field,
  ScrollContent,
  Select,
  safeText,
  useDashboardActive,
  useNavigationBlocked,
} from '../dashboard/primitives.js';
import { TableColumns, TablePane } from '../dashboard/workspace.js';

const clientLabels = { claude: 'Claude', copilot: 'Copilot', omp: 'Oh My Pi' };

export function clientsColumn(value) {
  return { value, width: '30%' };
}

export function MarketplaceIssues({ issues }) {
  const [expanded, setExpanded] = useState(false);
  if (!issues.length) return null;
  return h(
    Fragment,
    null,
    h(Action, { label: `Client / marketplace issues (${issues.length})`, onActivate: () => setExpanded(!expanded) }),
    expanded &&
      h(
        ScrollContent,
        { maxHeight: 5 },
        issues.map((issue, index) => h(Text, { key: index }, safeText(issue))),
      ),
  );
}

function offerRow(row, selected, shortcut, label, onSelect, spacious) {
  const props = {
    key: row.key,
    selected,
    shortcut,
    fullWidth: true,
    label: label(row),
    onActivate: () => onSelect(row.key),
  };
  if (!spacious) return h(Action, props);
  const clients = [...new Set(row.offers.map(({ plugin }) => clientLabels[plugin.client] ?? plugin.client))];
  return h(Action, props, () =>
    h(TableColumns, {
      selected,
      cells: [{ value: `${selected ? '›' : ' '} ${row.name}` }, clientsColumn(clients.join(' / '))],
    }),
  );
}

export function OfferTable({ rows, selected, label, onSelect, loading }) {
  const spacious = useSpaciousDashboard();
  const active = useDashboardActive();
  const { activeId } = useFocusManager();
  const blocked = useNavigationBlocked();
  useInput(
    (_input, key) => {
      if (activeId || blocked() || key.shift || (!key.upArrow && !key.downArrow)) return;
      const index = rows.indexOf(selected) + (key.downArrow ? 1 : -1);
      if (rows[index]) onSelect(rows[index].key);
    },
    { isActive: active && rows.length > 1 },
  );
  return h(
    TablePane,
    { title: 'MARKETPLACE OFFERS', count: rows.length },
    h(TableColumns, { heading: true, cells: [{ value: '  PLUGIN' }, clientsColumn('CLIENTS')] }),
    ...rows.map((row, index) => offerRow(row, selected === row, String(index + 1), label, onSelect, spacious)),
    !rows.length && !loading ? h(Text, null, 'No offers match the current filters.') : null,
  );
}

const scopes = [
  { label: 'User', value: 'user' },
  { label: 'Project', value: 'project' },
];
const scopeKeys = ['1', '2'];
const pluginSort = [
  { label: 'Default', value: '' },
  { label: 'Name', value: 'name' },
];

export function MarketplaceFilterRow({ children }) {
  const spacious = useSpaciousDashboard();
  return h(Box, { row: true, maxWidth: spacious ? '75%' : undefined }, children);
}

export function InstalledPluginToolbar({
  scope,
  switchScope,
  add,
  manage,
  query,
  setQuery,
  sort,
  setSort,
  reload,
  clients,
}) {
  const incomplete = clients.some((client) => client.issues?.length);
  return h(
    Fragment,
    null,
    h(
      MarketplaceFilterRow,
      null,
      h(Field, { label: 'Search', value: query, onChange: setQuery }),
      h(Select, { label: 'Sort by', options: pluginSort, value: sort, onChange: setSort }),
    ),
    h(
      Box,
      { row: true, controls: 'toolbar' },
      reload && h(Action, { label: 'Refresh inventory', shortcut: 'r', onActivate: reload }),
      h(Action, { label: 'Add', shortcut: 'a', onActivate: add }),
      h(Action, { label: 'Manage Marketplace', shortcut: 'g', onActivate: manage }),
    ),
    h(
      Box,
      { row: true, controls: 'toolbar' },
      h(Select, { label: 'Scope', options: scopes, value: scope, onChange: switchScope, shortcuts: scopeKeys }),
    ),
    incomplete &&
      h(Text, { dimColor: true }, 'Native plugin inventory is incomplete. See the client diagnostics below.'),
  );
}

export function MarketplaceBack({ onBack }) {
  const active = useDashboardActive();
  const blocked = useNavigationBlocked();
  useInput(
    (_input, key) => {
      if (key.escape && !blocked()) onBack();
    },
    { isActive: active },
  );
  return null;
}

export function MarketplacePanel({ view, showShortcuts, children }) {
  const page = view === 'inventory' ? 'marketplace' : `marketplace-${view}`;
  return h(
    Box,
    { inventory: true },
    h(Box, { inventory: true }, children),
    showShortcuts && h(ShortcutPanel, { page }),
  );
}
