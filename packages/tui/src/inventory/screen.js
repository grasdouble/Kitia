import { Box, Text, useInput } from 'ink';
import { createElement as h, useId } from 'react';

import { FilterControl, handleMenuInput, SortControl, useFacetMenu } from '../catalogs/facet-menu.js';
import { InventorySummary, PageShortcuts } from '../dashboard/chrome.js';
import { SelectionDetails } from '../dashboard/details.js';
import { ActionStop, ListStop } from '../dashboard/focus.js';
import { wrapText } from '../dashboard/layout.js';
import { useKeyboardOwners } from '../dashboard/ownership.js';
import {
  Action,
  Box as DashboardBox,
  Field,
  Select,
  useDashboardActive,
  usePageTopChange,
} from '../dashboard/primitives.js';
import { safeText } from '../dashboard/safe-text.js';
import { useTerminalSize } from '../dashboard/size-gate.js';
import { DASHBOARD_THEME } from '../dashboard/theme.js';
import { DetailsPane, resourceColumns, ResourceList, TableRow, Workspace } from '../dashboard/workspace.js';
import { unlabelled } from './catalog-labels.js';
import { entryPaths } from './entries.js';
import { catalogFailure, inventoryFailure } from './failures.js';

const { semantic } = DASHBOARD_THEME;

// In the legacy order. `values` names the option list and, in the plural, the facet.
const facetControls = [
  { label: 'Kind', field: 'kind', values: 'kinds', key: 'k' },
  { label: 'Catalog', field: 'catalog', values: 'catalogs', key: 'c' },
  { label: 'License', field: 'license', values: 'licenses', key: 'l' },
];

const destinations = [
  ['Standard', ['.agents/skills/']],
  ['GitHub Copilot', ['.github/', '.copilot/']],
  ['Claude Code', ['.claude/']],
  ['Mistral Vibe', ['.vibe/']],
];

const issueLabels = {
  UPDATE_AVAILABLE: 'Update available',
  UPDATE_STATUS_UNKNOWN: 'Update status unknown — refresh catalogs or update manually',
};

function installedFor({ paths }) {
  return destinations
    .filter(([, prefixes]) => paths.some((path) => prefixes.some((prefix) => path.startsWith(prefix))))
    .map(([label]) => label)
    .join(' · ');
}

function issueLine({ code, paths }) {
  return `${issueLabels[code] ?? code}${paths?.length ? `: ${paths.join(', ')}` : ''}`;
}

function statusLabel({ updateAvailable, status }) {
  return updateAvailable ? 'Update available' : `${status[0].toUpperCase()}${status.slice(1)}`;
}

function detailFields(resource, message) {
  const { catalog, licenseSpdx, licenseStatus, sourceRef, paths, issues, managed, sourceRepository } = resource;
  // Only text when the host tells that GitHub has no such repository, as for a sample.
  const source = sourceRepository && `https://github.com/${sourceRepository}`;
  return [
    { label: 'CATALOG', value: catalog !== '-' && catalog },
    { label: 'LICENSE', value: licenseSpdx || licenseStatus },
    { label: 'INSTALLED REVISION', value: sourceRef?.slice(0, 7) },
    { label: 'INSTALLED FOR', value: installedFor(resource) },
    { label: 'INSTALLED PATH', value: entryPaths(resource).join(' · ') },
    { label: 'ISSUES', value: issues.map(issueLine).join(' · ') },
    { label: 'NOTE', value: !managed && 'Not managed by Kitia; removal requires two confirmations.' },
    { label: 'SOURCE', value: source, href: resource.sourceUnpublished ? undefined : source },
    { label: 'SOURCE PATH', value: resource.sourcePath },
    { label: 'MESSAGE', value: message },
  ];
}

// As in the legacy TUI, an unmanaged copy without a description of its own is described by its paths.
function descriptionOf({ description, managed, paths }) {
  return description || (managed ? 'No description available.' : paths.join(', '));
}

function resourceDetails(resource, message) {
  return h(SelectionDetails, {
    kind: resource.kind,
    name: resource.id,
    description: descriptionOf(resource),
    fields: detailFields(resource, message),
  });
}

function emptyDetails(resources, warnings) {
  if (warnings.length) return 'No resource selected; see scan warnings above.';
  return resources.length ? 'No matching resource selected.' : 'No resources found.';
}

function resourceActions(resource, operations) {
  const run = (applies, action) => (applies ? () => action(unlabelled(resource)) : undefined);
  const unmanaged = resource?.managed === false;
  return [
    [
      'update',
      'Update resource',
      'u',
      run(resource?.updateAvailable, (item) => operations.change('update', item)),
      'primary',
    ],
    ['remove', unmanaged ? 'Remove' : 'Uninstall', undefined, removal(resource, operations), 'danger'],
    ['preview', 'Preview / audit', 'p', run(resource, operations.preview)],
    ['contribute', unmanaged ? 'Contribute' : 'Propose local changes', undefined, run(resource, operations.contribute)],
    ['revision', 'Revisions', 'v', run(resource?.sourceKey, operations.history)],
  ];
}

function removal(resource, operations) {
  if (!resource) return undefined;
  return () => operations.change(resource.managed ? 'uninstall' : 'remove', unlabelled(resource));
}

function actionButtons({ resource, operations }) {
  return resourceActions(resource, operations)
    .filter(([, , , onActivate]) => onActivate)
    .map(([id, label, shortcut, onActivate, tone]) => h(Action, { key: id, label, shortcut, tone, onActivate }));
}

function detailsPane(model, warnings) {
  const { resource, resources, message } = model;
  return h(
    DetailsPane,
    {
      inventory: true,
      footer: h(DashboardBox, { controls: 'details' }, actionButtons(model)),
      scrollKey: resource?.key,
    },
    resource
      ? resourceDetails(resource, message)
      : h(Text, { color: semantic.muted }, emptyDetails(resources, warnings)),
  );
}

// What could not be read: the inventory of the scope, then the catalogs.
function warningLines({ scope, error, migrationError, current }) {
  const { code, message } = error ? inventoryFailure(error) : {};
  return [
    ...(error ? [`${scope.toUpperCase()} · ${code}: ${message}`] : []),
    ...(migrationError ? [`INVENTORY · ${migrationError.message}`] : []),
    ...(current?.unavailable ?? []).map(catalogFailure),
  ];
}

// The facet menu, and the keys of the screen that belong to no control.
function useInventoryKeys({ view, setView, setFilter, select, facets, resource, operations, active }) {
  const values = { kinds: facets.kind, catalogs: facets.catalog, licenses: facets.license };
  // As in the legacy TUI, a new query or facet value starts from its first result.
  const filterBy = (field, value) => {
    setFilter((filter) => ({ ...filter, [field]: value }));
    select(undefined);
  };
  const choose = ({ field }, value) => filterBy(field, value);
  const menu = useFacetMenu(view.filter, values, choose);
  const owners = useKeyboardOwners();
  const cycle = (facet) => {
    const choices = ['', ...(facet.field === 'catalog' ? facets.cycledCatalog : values[facet.values])];
    choose(facet, choices[(choices.indexOf(view.filter[facet.field]) + 1) % choices.length]);
  };
  // Delete removes; Backspace edits the query while there is one.
  const erase = (key) => {
    const { query } = view.filter;
    if (key.backspace && query) return filterBy('query', query.slice(0, -1));
    removal(resource, operations)?.();
  };
  useInput(
    (typed, key) => {
      if (menu.input) return handleMenuInput(typed, key, menu.input);
      if (owners?.size || key.ctrl) return;
      const input = typed.toLocaleLowerCase();
      if (input === 'd') return setView((current) => ({ ...current, showDetails: !current.showDetails }));
      if (key.delete || key.backspace) return erase(key);
      const facet = facetControls.find((entry) => entry.key === input);
      if (facet) cycle(facet);
    },
    { isActive: active },
  );
  return { menu, filterBy };
}

function filterRow({ view, orders }, { menu, filterBy }) {
  return h(
    Box,
    { gap: 1 },
    h(Field, { label: 'Search', value: view.filter.query, onChange: (query) => filterBy('query', query) }),
    facetControls.map((facet) =>
      h(FilterControl, { key: facet.field, facet, value: view.filter[facet.field], open: menu.open }),
    ),
    h(SortControl, { value: view.filter.sort, options: orders, onChange: (sort) => filterBy('sort', sort) }),
  );
}

function toolbarRow({ reload, go, operations, updates }) {
  return h(
    DashboardBox,
    { row: true, controls: 'toolbar', flush: true },
    h(Action, { label: 'Refresh inventory', shortcut: 'r', onActivate: reload }),
    h(Action, {
      label: `Update all (${updates.length})`,
      shortcut: 'U',
      disabled: !updates.length,
      onActivate: () => operations.bulk(updates.map(unlabelled)),
    }),
    h(Action, { label: 'Add', shortcut: 'a', onActivate: () => go('browse') }),
    h(Action, { label: 'Manage Catalog', shortcut: 'g', onActivate: () => go('catalogs') }),
  );
}

// The actions on the selection, while the details that hold them are hidden.
function selectionRow(model) {
  const buttons = model.view.showDetails ? [] : actionButtons(model);
  return buttons.length ? h(DashboardBox, { row: true, controls: 'toolbar', flush: true }, buttons) : null;
}

function scopeRow({ scope, switchScope, scopes, view, setView }) {
  return h(
    DashboardBox,
    { row: true, controls: 'toolbar', flush: true, gap: 1 },
    h(Select, { label: 'Scope', options: scopes, value: scope, onChange: switchScope, shortcuts: ['1', '2'] }),
    h(Action, {
      label: view.showUnmanaged ? 'Hide unmanaged' : 'Show unmanaged',
      shortcut: 'h',
      standalone: true,
      onActivate: () => setView((current) => ({ ...current, showUnmanaged: !current.showUnmanaged })),
    }),
  );
}

const colored = (lines, color) => lines.map((text) => ({ text, color }));

// What the last update of every skill did in this scope, then what could not be read, between two blank rows.
function Notices({ scope, refreshError, updateNotice, warnings }) {
  const { columns } = useTerminalSize();
  const updated = updateNotice?.scope === scope ? updateNotice : { messages: [], failures: [] };
  const refreshed = refreshError ? [`Could not refresh inventory: ${refreshError.message}`] : [];
  const lines = [
    ...colored(refreshed, semantic.danger),
    ...colored(updated.messages, semantic.primary),
    ...colored(updated.failures, semantic.danger),
    ...colored(warnings, semantic.warning),
  ].flatMap(({ text, color }) => wrapText(safeText(text), columns).map((line) => ({ line, color })));
  if (!lines.length) return null;
  return h(
    Box,
    { flexDirection: 'column', flexShrink: 0, marginTop: 1 },
    lines.map(({ line, color }, index) => h(Text, { key: index, color }, line)),
  );
}

function removalHint(resource) {
  if (resource) return resource.managed ? 'Delete uninstall' : 'Delete remove';
}

function shortcutGroups({ resource, resources, updates, operations }) {
  const offered = new Set(
    resourceActions(resource, operations)
      .filter(([, , , onActivate]) => onActivate)
      .map(([id]) => id),
  );
  const listed = resources.length > 0;
  return {
    Actions: [
      'A Add',
      'G Manage Catalog',
      'R refresh inventory',
      updates.length > 0 && 'Shift+U update all',
      'H unmanaged',
      offered.has('preview') && 'P preview',
      offered.has('revision') && 'V revisions',
      offered.has('update') && 'U update',
      removalHint(resource),
    ],
    Filters: ['F filter', listed && 'C catalog', 'K kind', listed && 'L license'],
    Display: ['? guide', 'D details'],
    Navigation: ['I Catalog', 'M Marketplace', '1 User / 2 Project', '←/→ scope', '↑↓ navigate', 'Q quit'],
  };
}

// Rows above the list: the title, the tabs, the tallies, the filters, the actions and the scope.
const rowsAbove = 23;
const actionRows = 3;

export function InventoryScreen(model) {
  const { scope, current, other, visible, resource, select, view, refreshError, updateNotice } = model;
  const active = useDashboardActive();
  const listId = useId();
  const keys = useInventoryKeys({ ...model, active });
  const warnings = warningLines(model);
  const actions = selectionRow(model);
  usePageTopChange(rowsAbove + (actions ? actionRows : 0));
  const [project, user] = scope === 'project' ? [current, other] : [other, current];
  return h(
    DashboardBox,
    { inventory: true },
    h(InventorySummary, { project: project?.resources, user: user?.resources }),
    // Tab reaches the scope before the filters and actions drawn above it.
    h(
      Box,
      { flexDirection: 'column-reverse', flexShrink: 0 },
      scopeRow(model),
      h(Box, { flexDirection: 'column' }, filterRow(model, keys), toolbarRow(model), actions),
    ),
    h(Notices, { scope, refreshError, updateNotice, warnings }),
    h(
      Workspace,
      { inventory: true, joined: true, bounded: true },
      h(
        ResourceList,
        {
          empty: 'No matching resources.',
          columns: resourceColumns(visible.map(({ id }) => id)),
        },
        visible.map((item) =>
          h(TableRow, {
            key: item.key,
            values: [item.id, item.kind, statusLabel(item)],
            tone: semantic.kind[item.kind],
            selected: item === resource,
            onActivate: () => select(item.key),
          }),
        ),
      ),
      view.showDetails ? detailsPane(model, warnings) : null,
    ),
    h(PageShortcuts, { groups: shortcutGroups(model) }),
    h(ActionStop),
    h(ListStop, { id: listId }),
    keys.menu.element,
  );
}
