import { createElement as h, Fragment, useState } from 'react';

const scopeChoices = [
  { value: 'user', label: 'User' },
  { value: 'project', label: 'Project' },
];
const orderChoices = [
  { value: '', label: 'Default' },
  { value: 'name', label: 'Name' },
  { value: 'kind', label: 'Kind' },
];

function selectionOptions(values) {
  return [
    { value: '', label: 'All' },
    ...[...new Set(values.filter(Boolean))].sort().map((value) => ({ value, label: value })),
  ];
}

function matchesInventoryFacets(resource, kind, catalog, license) {
  return (
    (!kind || resource.kind === kind) &&
    (!catalog || resource.catalog === catalog) &&
    (!license || [resource.licenseStatus, resource.licenseSpdx].includes(license))
  );
}

function filterResources(resources, { query, kind, catalog, license, sort, showUnmanaged }) {
  const text = query.toLowerCase();
  const rows = resources.filter(
    (resource) =>
      (showUnmanaged || resource.managed) &&
      matchesInventoryFacets(resource, kind, catalog, license) &&
      `${resource.name} ${resource.id} ${resource.description ?? ''}`.toLowerCase().includes(text),
  );
  if (sort) rows.sort((a, b) => a[sort].localeCompare(b[sort]));
  return rows;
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

function details({ Box, Heading, Text, Action }, resource, actions) {
  if (!resource) return null;
  return h(
    Box,
    { label: 'Details' },
    h(Heading, null, 'Details'),
    h(Text, null, `${resource.name} · ${resource.kind} · ${resourceStatus(resource)}`),
    h(Text, null, resource.description ?? ''),
    h(Text, null, `Catalog: ${resource.catalog}`),
    h(Text, null, `Paths: ${resource.paths.join(', ')}`),
    resource.issues.map(({ code }) => h(Text, { key: code }, code)),
    h(
      Box,
      { row: true },
      selectedActions(resource, actions).map(([label, onActivate, shortcut]) =>
        h(Action, { key: label, label, onActivate, shortcut }),
      ),
    ),
  );
}

function inventoryFilters({ Field, Select }, resources, filter, setFilter) {
  const withValue = (name) => (value) => setFilter((current) => ({ ...current, [name]: value }));
  return [
    h(Field, { key: 'query', label: 'Search', value: filter.query, onChange: withValue('query') }),
    h(Select, {
      key: 'kind',
      label: 'Kind',
      value: filter.kind,
      options: selectionOptions(resources.map(({ kind }) => kind)),
      onChange: withValue('kind'),
    }),
    h(Select, {
      key: 'catalog',
      label: 'Catalog',
      value: filter.catalog,
      options: selectionOptions(resources.map(({ catalog }) => catalog)),
      onChange: withValue('catalog'),
    }),
    h(Select, {
      key: 'license',
      label: 'License',
      value: filter.license,
      options: selectionOptions(resources.flatMap(({ licenseSpdx, licenseStatus }) => [licenseSpdx, licenseStatus])),
      onChange: withValue('license'),
    }),
    h(Select, {
      key: 'sort',
      label: 'Sort by',
      value: filter.sort,
      options: orderChoices,
      onChange: withValue('sort'),
    }),
  ];
}

const emptyFilter = { query: '', kind: '', catalog: '', license: '', sort: '' };

function summary({ project = '…', user = '…' }, updates) {
  return `Project: ${project} · User: ${user} · Updates: ${updates}`;
}

function inventoryResult(Text, Busy, current, loading, visible) {
  const state = loading ? h(Busy, { role: 'status' }, 'Loading inventory…') : null;
  const empty = !loading && !visible.length ? h(Text, null, 'No installed artifacts match.') : null;
  return [current?.errors.map((error) => h(Text, { key: error, role: 'alert' }, error)), state, empty];
}

export function createInstalledDashboardView(primitives) {
  const { Box, Heading, Text, Busy = Text, Select, Action } = primitives;
  const {
    Workspace = Fragment,
    ResourceList = Box,
    ResourceRow,
    DetailsPane,
  } = primitives.InventoryLayout ?? primitives;
  return function InstalledDashboard({ current, other, scope, switchScope, refresh, go, operations, loading }) {
    const [filter, setFilter] = useState(emptyFilter);
    const [showUnmanaged, setShowUnmanaged] = useState(true);
    const [selected, select] = useState();
    const resources = current?.resources ?? [];
    const visible = filterResources(resources, { ...filter, showUnmanaged });
    const resource = visible.find(({ key }) => key === selected) ?? visible[0];
    const updates = resources.filter((item) => item.kind === 'skill' && item.updateAvailable);
    const totals = { [scope]: resources.length, [scope === 'project' ? 'user' : 'project']: other?.resources.length };
    return h(
      Box,
      null,
      h(Heading, null, 'Inventory'),
      h(Text, null, summary(totals, updates.length)),
      h(Box, { row: true }, inventoryFilters(primitives, resources, filter, setFilter)),
      h(
        Box,
        { row: true },
        h(Action, { label: 'Clear filters', onActivate: () => setFilter(emptyFilter) }),
        h(Action, { label: 'Refresh inventory', shortcut: 'r', onActivate: refresh }),
        h(Action, {
          label: showUnmanaged ? 'Hide unmanaged' : 'Show unmanaged',
          shortcut: 'h',
          onActivate: () => setShowUnmanaged((value) => !value),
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
      ...inventoryResult(Text, Busy, current, loading, visible),
      h(
        Workspace,
        null,
        h(
          ResourceList,
          { label: 'Installed artifacts', className: 'dashboard-resource-list' },
          visible.map((item) =>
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
          ),
        ),
        resource && DetailsPane
          ? h(
              DetailsPane,
              { className: 'dashboard-resource-details', label: 'Details' },
              details(primitives, resource, operations),
            )
          : details(primitives, resource, operations),
      ),
    );
  };
}
