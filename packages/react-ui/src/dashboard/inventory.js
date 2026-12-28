import { createElement as h, Fragment, useMemo, useRef, useState } from 'react';

const scopeChoices = [
  { value: 'user', label: 'User' },
  { value: 'project', label: 'Project' },
];
const orderChoices = [
  { value: '', label: 'Default' },
  { value: 'name', label: 'Name' },
  { value: 'kind', label: 'Kind' },
];

const emptyFilter = { query: '', kind: '', catalog: '', license: '', sort: '' };

// What the user chose on the Installed screen. A terminal keeps it while other pages are visited.
export const initialInventoryView = { filter: emptyFilter, showUnmanaged: true, showDetails: true };

function uniqueValues(values) {
  return [...new Set(values.filter(Boolean))].sort();
}

const facetValues = {
  kind: ({ kind }) => kind,
  catalog: ({ catalog }) => catalog,
  license: ({ licenseSpdx, licenseStatus }) => [licenseSpdx, licenseStatus],
};

function facetOptions(resources, field) {
  return uniqueValues(resources.flatMap(facetValues[field]));
}

function inventoryFacets(resources) {
  return {
    kind: facetOptions(resources, 'kind'),
    catalog: facetOptions(resources, 'catalog'),
    license: facetOptions(resources, 'license'),
  };
}

function selectionOptions(values) {
  return [{ value: '', label: 'All' }, ...values.map((value) => ({ value, label: value }))];
}

function matchesInventoryFacets(resource, { kind, catalog, license }) {
  return (
    (!kind || resource.kind === kind) &&
    (!catalog || resource.catalog === catalog) &&
    (!license || [resource.licenseStatus, resource.licenseSpdx].includes(license))
  );
}

// As in the legacy terminal, each facet offers only what the other facets leave listed. Cycling through the
// catalogs follows the kind alone.
function narrowedFacets(resources, { filter, showUnmanaged }) {
  const listed = resources.filter((resource) => showUnmanaged || resource.managed);
  const offered = (field, others) =>
    facetOptions(
      listed.filter((resource) => matchesInventoryFacets(resource, others)),
      field,
    );
  return {
    kind: offered('kind', { ...filter, kind: '' }),
    catalog: offered('catalog', { ...filter, catalog: '' }),
    license: offered('license', { ...filter, license: '' }),
    cycledCatalog: offered('catalog', { kind: filter.kind }),
  };
}

function matchesSearch(resource, scope, terms) {
  const searchable = [
    scope,
    resource.catalog,
    resource.kind,
    resource.id,
    resource.name,
    resource.status,
    resourceStatus(resource),
    resource.description,
    ...resource.issues.flatMap(({ code, paths = [] }) => [code, ...paths]),
  ]
    .filter(Boolean)
    .join(' ')
    .toLocaleLowerCase();
  return terms.every((term) => searchable.includes(term));
}

// The legacy terminal order: by catalog, which puts unmanaged copies ("-") first, then by kind and identifier.
function defaultOrder(a, b) {
  return a.catalog.localeCompare(b.catalog) || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id);
}

function kindOrder(a, b) {
  return a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id);
}

function idOrder(a, b) {
  return a.id.localeCompare(b.id);
}

function terminalOrder(rows, sort) {
  rows.sort(defaultOrder);
  if (sort === 'kind') rows.sort(kindOrder);
  if (sort === 'name') rows.sort(idOrder);
  return rows;
}

// The browser keeps the order of the inventory until the user sorts it.
function browserOrder(rows, sort) {
  if (sort) rows.sort((a, b) => a[sort].localeCompare(b[sort]));
  return rows;
}

function filterResources(resources, { scope, filter, showUnmanaged, order }) {
  const terms = filter.query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const rows = resources.filter(
    (resource) =>
      (showUnmanaged || resource.managed) &&
      matchesInventoryFacets(resource, filter) &&
      matchesSearch(resource, scope, terms),
  );
  return order(rows, filter.sort);
}

function selectedActions(resource, { preview, history, change, contribute }) {
  const actions = [
    ['Preview / audit', () => preview(resource), 'p'],
    ['Revisions', resource.sourceKey && (() => history(resource)), 'v'],
    ['Update', resource.updateAvailable && (() => change('update', resource)), 'u'],
    [
      resource.managed ? 'Uninstall' : 'Remove unmanaged',
      () => change(resource.managed ? 'uninstall' : 'remove', resource),
      'd',
    ],
    [resource.managed ? 'Propose local changes' : 'Contribute', contribute && (() => contribute(resource)), 'c'],
  ];
  return actions.filter(([, activate]) => activate);
}

function resourceStatus(resource) {
  return resource.updateAvailable ? 'Update available' : resource.status;
}

const clientLabels = new Map([
  ['.agents', 'Standard'],
  ['.claude', 'Claude'],
  ['.copilot', 'Copilot'],
  ['.github', 'Copilot'],
  ['.vibe', 'Mistral Vibe'],
]);

function installedFor({ paths }) {
  const clients = paths.map((path) => clientLabels.get(path.split('/', 1)[0])).filter(Boolean);
  return [...new Set(clients)].sort().join(', ');
}

function detailActions({ Box, Action }, resource, actions) {
  return h(
    Box,
    { row: true },
    selectedActions(resource, actions).map(([label, onActivate, shortcut]) =>
      h(Action, { key: label, label, onActivate, shortcut }),
    ),
  );
}

function details(primitives, resource, actions) {
  const { Box, Heading, Text } = primitives;
  return h(
    Box,
    { label: 'Details' },
    h(Heading, null, 'Details'),
    h(Text, null, `${resource.name} · ${resource.kind} · ${resourceStatus(resource)}`),
    h(Text, null, resource.description ?? ''),
    h(Text, null, `Catalog: ${resource.catalog}`),
    h(Heading, null, 'INSTALLED FOR'),
    h(Text, null, installedFor(resource)),
    h(Heading, null, 'INSTALLED PATH'),
    h(Text, null, `Paths: ${resource.paths.join(', ')}`),
    resource.managed ? null : h(Text, null, 'Removal requires two confirmations.'),
    resource.issues.map(({ code }) => h(Text, { key: code }, code)),
    detailActions(primitives, resource, actions),
  );
}

function detailsPane(primitives, resource, actions) {
  const { DetailsPane } = primitives;
  if (!resource || !DetailsPane) return resource ? details(primitives, resource, actions) : null;
  return h(
    DetailsPane,
    { className: 'dashboard-resource-details', label: 'Details' },
    details(primitives, resource, actions),
  );
}

function inventoryFilters({ Field, Select }, { facets, view, setFilter }) {
  const withValue = (name) => (value) => setFilter((current) => ({ ...current, [name]: value }));
  const choice = (label, name, options) =>
    h(Select, { key: name, label, value: view.filter[name], options, onChange: withValue(name) });
  return [
    h(Field, { key: 'query', label: 'Search', value: view.filter.query, onChange: withValue('query') }),
    choice('Kind', 'kind', selectionOptions(facets.kind)),
    choice('Catalog', 'catalog', selectionOptions(facets.catalog)),
    choice('License', 'license', selectionOptions(facets.license)),
    choice('Sort by', 'sort', orderChoices),
  ];
}

function inventorySummary(Text, { scope, resources, other, updates }) {
  const [project, user] = scope === 'project' ? [resources, other?.resources] : [other?.resources, resources];
  return h(
    Text,
    null,
    `Project: ${project?.length ?? '…'} · User: ${user?.length ?? '…'} · Updates: ${updates.length}`,
  );
}

function inventoryResult(Text, Busy, { current, loading, visible }) {
  const state = loading ? h(Busy, { role: 'status' }, 'Loading inventory…') : null;
  const empty = !loading && !visible.length ? h(Text, null, 'No installed artifacts match.') : null;
  return [current?.errors.map((error) => h(Text, { key: error, role: 'alert' }, error)), state, empty];
}

function resourceRows({ Action, ResourceRow }, { visible, resource, select }) {
  return visible.map((item) =>
    ResourceRow
      ? h(ResourceRow, {
          key: item.key,
          name: item.name,
          kind: item.kind,
          status: resourceStatus(item),
          selected: item === resource,
          onActivate: () => select(item.key),
        })
      : h(Action, {
          key: item.key,
          label: `${item.name} · ${item.kind} · ${resourceStatus(item)}`,
          selected: item === resource,
          onActivate: () => select(item.key),
        }),
  );
}

function createInstalledLayout(primitives) {
  const { Box, Heading, Text, Busy = Text, Select, Action, Workspace = Fragment, ResourceList = Box } = primitives;
  const workspaceProps = Workspace === Fragment ? null : { inventory: true };
  return function InstalledLayout(model) {
    const { scope, switchScope, refresh, go, operations, view, setView, setFilter, updates, resource } = model;
    return h(
      Box,
      { inventory: true },
      h(Heading, null, 'Inventory'),
      inventorySummary(Text, model),
      h(Box, { row: true, controls: 'filters' }, inventoryFilters(primitives, model)),
      h(
        Box,
        { row: true, controls: 'actions' },
        h(Action, { label: 'Clear filters', onActivate: () => setFilter(() => emptyFilter) }),
        h(Action, { label: 'Refresh inventory', shortcut: 'r', onActivate: refresh }),
        h(Action, {
          label: view.showUnmanaged ? 'Hide unmanaged' : 'Show unmanaged',
          shortcut: 'h',
          onActivate: () => setView((value) => ({ ...value, showUnmanaged: !value.showUnmanaged })),
        }),
        h(Action, { label: 'Add', shortcut: 'a', onActivate: () => go('browse') }),
        h(Action, { label: 'Manage Catalog', shortcut: 'g', onActivate: () => go('catalogs') }),
        h(Action, {
          label: `Update all (${updates.length})`,
          shortcut: 'U',
          disabled: !updates.length,
          onActivate: () => operations.bulk(updates),
        }),
      ),
      h(Select, { label: 'Scope', options: scopeChoices, value: scope, onChange: switchScope, shortcuts: ['1', '2'] }),
      ...inventoryResult(Text, Busy, model),
      h(
        Workspace,
        workspaceProps,
        h(
          ResourceList,
          { label: 'Installed artifacts', className: 'dashboard-resource-list' },
          resourceRows(primitives, model),
        ),
        detailsPane(primitives, resource, operations),
      ),
    );
  };
}

// As in the legacy terminal, the other scope starts from no search, filter, sort or selection.
function scopeSwitch({ scope, switchScope }, setView) {
  return (next) => {
    if (next === scope) return;
    setView((value) => ({ ...value, filter: emptyFilter, selected: undefined }));
    switchScope(next);
  };
}

// The selected row. In a terminal, one that is gone leaves the selection to the row that takes its place.
function useSelectedResource(visible, selected, terminal) {
  const position = useRef(0);
  const index = visible.findIndex(({ key }) => key === selected);
  if (index >= 0 || !selected) position.current = Math.max(0, index);
  return visible[terminal ? Math.min(position.current, Math.max(0, visible.length - 1)) : Math.max(0, index)];
}

// The terminal dashboard supplies its own `InventoryScreen`; both layouts draw the same state.
export function createInstalledDashboardView(primitives) {
  const Layout = primitives.InventoryScreen ?? createInstalledLayout(primitives);
  const terminal = primitives.terminalLayout === true;
  const order = terminal ? terminalOrder : browserOrder;
  // A client may show resources in its own way, which the filters, order and search then follow.
  const presentInventory = primitives.presentInventory ?? ((inventory) => inventory);
  return function InstalledDashboard(props) {
    const local = useState(initialInventoryView);
    const [view, setView] = terminal ? props.view : local;
    const current = useMemo(() => presentInventory(props.current, props.other), [props.current, props.other]);
    const resources = current?.resources ?? [];
    const visible = filterResources(resources, { ...view, scope: props.scope, order });
    const resource = useSelectedResource(visible, view.selected, terminal);
    return h(Layout, {
      ...props,
      current,
      view,
      setView,
      setFilter: (update) => setView((value) => ({ ...value, filter: update(value.filter) })),
      select: (selected) => setView((value) => ({ ...value, selected })),
      switchScope: terminal ? scopeSwitch(props, setView) : props.switchScope,
      scopes: scopeChoices,
      orders: orderChoices,
      facets: terminal ? narrowedFacets(resources, view) : inventoryFacets(resources),
      resources,
      visible,
      resource,
      updates: resources.filter((item) => item.kind === 'skill' && item.updateAvailable),
    });
  };
}
