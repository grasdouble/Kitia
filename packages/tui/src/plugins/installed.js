import { Box, Text, useFocusManager, useInput } from 'ink';
import { createElement as h, useId, useRef, useState } from 'react';

import { SortControl } from '../catalogs/facet-menu.js';
import { PageShortcuts } from '../dashboard/chrome.js';
import { SelectionDetails } from '../dashboard/details.js';
import { ActionStop, ListStop, useActionsFocused } from '../dashboard/focus.js';
import { useKeyboardOwners } from '../dashboard/ownership.js';
import {
  Action,
  Box as DashboardBox,
  DashboardOverlay,
  Field,
  Select,
  useDashboardActive,
  usePageTopChange,
} from '../dashboard/primitives.js';
import { safeText } from '../dashboard/safe-text.js';
import { DASHBOARD_THEME } from '../dashboard/theme.js';
import { DetailsPane, resourceColumns, ResourceList, TableRow, Workspace } from '../dashboard/workspace.js';
import { ManagePlugin, scopeLabel } from './manage.js';
import { clientName } from './texts.js';

const { semantic } = DASHBOARD_THEME;

const scopes = [
  { label: 'User', value: 'user' },
  { label: 'Project', value: 'project' },
];
const orders = [
  { label: 'Default', value: '' },
  { label: 'Name', value: 'name' },
  // Every row is a plugin, so their names decide too.
  { label: 'Kind', value: 'kind' },
];

const pluginKey = ({ client, id, scope }) => JSON.stringify([client, id, scope]);
const pluginLabel = ({ id, client }) => `${id} [${client}]`;

function activation({ enabled }) {
  if (enabled === undefined) return undefined;
  return enabled ? 'Enabled' : 'Disabled';
}

// Copilot has one copy of a plugin for all the projects. What a project declares is not one more installation.
function installedCopies(plugins) {
  return plugins
    .filter(({ status }) => status !== 'Project declaration')
    .map((plugin) => (plugin.client === 'copilot' ? { ...plugin, scope: undefined } : plugin));
}

const inventoryScope = ({ scope }) => (scope === 'project' || scope === 'local' ? 'project' : 'user');

function matches(plugin, words) {
  const { id, client, marketplace, version, description, status } = plugin;
  const searchable = ['plugin', id, client, clientName(client), marketplace, scopeLabel(plugin), version];
  const text = [...searchable, description, status, activation(plugin)].filter(Boolean).join(' ').toLocaleLowerCase();
  return words.every((word) => text.includes(word));
}

// The plugins listed for a scope, a query and an order.
export function visiblePlugins(plugins, scope, { query, sort }) {
  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const listed = installedCopies(plugins).filter(
    (plugin) => inventoryScope(plugin) === scope && matches(plugin, words),
  );
  return sort ? listed.sort((left, right) => left.id.localeCompare(right.id)) : listed;
}

function isIncomplete(inventory) {
  if (inventory === undefined) return false;
  return !inventory?.clients.every(({ issues }) =>
    issues.every((issue) => !issue.startsWith('Installed plugins unavailable:')),
  );
}

function detailFields(plugin) {
  return [
    { label: 'CLIENT', value: clientName(plugin.client) },
    { label: 'SCOPE', value: scopeLabel(plugin) ?? 'Not reported' },
    { label: 'VERSION', value: plugin.version },
    { label: 'MARKETPLACE', value: plugin.marketplace },
    { label: 'ACTIVATION', value: activation(plugin) ?? 'Not reported' },
    { label: 'STATUS', value: plugin.status },
  ];
}

function PluginDetails({ plugin }) {
  if (!plugin) return h(Text, { color: semantic.muted }, 'No resources found.');
  return h(SelectionDetails, {
    kind: 'plugin',
    name: plugin.id,
    description: plugin.description || 'Native plugin installed by the client.',
    fields: detailFields(plugin),
  });
}

function toolbar({ refreshPlugins, openOffers, openManager }) {
  return h(
    DashboardBox,
    { row: true, controls: 'toolbar', flush: true },
    h(Action, { label: 'Refresh inventory', shortcut: 'r', onActivate: refreshPlugins }),
    h(Action, { label: 'Add', shortcut: 'a', onActivate: openOffers }),
    h(Action, { label: 'Manage Marketplace', shortcut: 'g', onActivate: openManager }),
  );
}

const sortFocus = 'plugin-order';

function filters({ filter }, setFilter) {
  return h(
    Box,
    { gap: 1, flexShrink: 0 },
    h(Field, {
      label: 'Search',
      rests: true,
      value: filter.query,
      onChange: (query) => setFilter({ query }, true),
    }),
    h(SortControl, {
      id: sortFocus,
      options: orders,
      value: filter.sort,
      alone: true,
      onChange: (sort) => setFilter({ sort }),
    }),
  );
}

function shortcutGroups(plugin) {
  return {
    Actions: ['A Add', 'G Manage Marketplace', 'R refresh inventory', plugin && 'Enter manage plugin'],
    Filters: ['F filter'],
    Display: ['? guide', 'D details'],
    Navigation: ['I Catalog', 'M Marketplace', '1 User / 2 Project', '←/→ scope', '↑↓ navigate', 'Q quit'],
  };
}

// The selected row. One that is gone leaves the selection to the row that takes its place.
export function useSelectedRow(rows, keyOf, selected) {
  const position = useRef(0);
  const index = rows.findIndex((row) => keyOf(row) === selected);
  if (index >= 0 || !selected) position.current = Math.max(0, index);
  return rows[Math.min(position.current, Math.max(0, rows.length - 1))];
}

function useInstalledKeys({ toggleDetails, manage }) {
  const owners = useKeyboardOwners();
  const onActions = useActionsFocused();
  const { activeId } = useFocusManager();
  useInput(
    (input, key) => {
      if (owners?.size || key.ctrl) return;
      if (input.toLocaleLowerCase() === 'd') toggleDetails();
      // As in the legacy TUI, only the order and the actions take Enter for themselves.
      else if (key.return && !onActions && activeId !== sortFocus) manage?.();
    },
    { isActive: useDashboardActive() },
  );
}

// Rows above the list: the title, the tabs, the filters, the actions and the scope, then the action on the selection
// while the details that hold it are hidden.
const rowsAbove = 18;
const actionRows = 3;

const toolbarRow = { row: true, controls: 'toolbar', flush: true };

function PageControls({ view, setFilter, scope, switchScope, selectionAction, ...actions }) {
  // Tab reaches the scope before the filters and actions drawn above it.
  return h(
    Box,
    { flexDirection: 'column-reverse', flexShrink: 0 },
    h(
      DashboardBox,
      toolbarRow,
      h(Select, { label: 'Scope', options: scopes, value: scope, onChange: switchScope, shortcuts: ['1', '2'] }),
    ),
    h(
      Box,
      { flexDirection: 'column' },
      filters(view, setFilter),
      toolbar(actions),
      selectionAction && h(DashboardBox, toolbarRow, selectionAction),
    ),
  );
}

function InventoryNotice({ inventory }) {
  if (!isIncomplete(inventory)) return null;
  const notice = 'Native plugin inventory is incomplete. Open Marketplace (M) for details.';
  return h(Box, { marginTop: 1, flexShrink: 0 }, h(Text, { color: semantic.warning }, notice));
}

function PluginList({ plugins, selected, onSelect }) {
  return h(
    ResourceList,
    { title: 'PLUGINS', empty: 'No matching resources.', columns: resourceColumns(plugins.map(pluginLabel)) },
    plugins.map((plugin) =>
      h(TableRow, {
        key: pluginKey(plugin),
        values: [safeText(pluginLabel(plugin)), 'plugin', activation(plugin) ?? 'Installed'],
        tone: semantic.kind.plugin,
        selected: plugin === selected,
        onActivate: () => onSelect(pluginKey(plugin)),
      }),
    ),
  );
}

function usePluginSelection(inventory, scope, view, setView) {
  const plugins = visiblePlugins(inventory?.plugins ?? [], scope, view.filter);
  const plugin = useSelectedRow(plugins, pluginKey, view.selectedPlugin);
  const key = plugin && pluginKey(plugin);
  return {
    plugins,
    plugin,
    select: (selectedPlugin) => setView((value) => ({ ...value, selectedPlugin })),
    // As in the legacy TUI, a new query starts from its first result, and another order keeps the selection.
    setFilter: (changes, fromFirst) =>
      setView((value) => ({
        ...value,
        filter: { ...value.filter, ...changes },
        selectedPlugin: fromFirst ? undefined : key,
      })),
  };
}

function PluginPane({ plugin, action }) {
  const footer = action && h(DashboardBox, { controls: 'details' }, action);
  const scrollKey = plugin && pluginKey(plugin);
  return h(DetailsPane, { inventory: true, scrollKey, footer }, h(PluginDetails, { plugin }));
}

// The installed plugins of the clients. `view` is the one of the installed resources, so that both pages share the query,
// the order and the details, as in the legacy TUI. `inventory` is undefined until it is read, and null when it cannot be.
export function InstalledPlugins({ inventory, scope, view, setView, marketplaceClients, ...props }) {
  const listId = useId();
  const [managed, manage] = useState(null);
  const { plugins, plugin, select, setFilter } = usePluginSelection(inventory, scope, view, setView);
  const open = plugin && (() => manage(plugin));
  useInstalledKeys({
    toggleDetails: () => setView((value) => ({ ...value, showDetails: !value.showDetails })),
    manage: open,
  });
  const button = open ? h(Action, { label: 'Manage plugin', onActivate: open }) : null;
  const selectionAction = view.showDetails ? null : button;
  usePageTopChange(rowsAbove + (selectionAction ? actionRows : 0));
  return h(
    DashboardBox,
    { inventory: true },
    h(PageControls, { ...props, view, setFilter, scope, selectionAction }),
    h(InventoryNotice, { inventory }),
    h(
      Workspace,
      { inventory: true, joined: true, bounded: true },
      h(PluginList, { plugins, selected: plugin, onSelect: select }),
      view.showDetails ? h(PluginPane, { plugin, action: button }) : null,
    ),
    h(PageShortcuts, { groups: shortcutGroups(plugin) }),
    h(ActionStop),
    h(ListStop, { id: listId }),
    managed &&
      h(
        DashboardOverlay,
        null,
        h(ManagePlugin, {
          plugin: managed,
          marketplaceClients,
          onChanged: props.refreshPlugins,
          onClose: () => manage(null),
        }),
      ),
  );
}
