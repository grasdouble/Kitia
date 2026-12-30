import { createElement as h, useMemo, useRef } from 'react';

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

// What the user chose on the Installed screen. The dashboard keeps it while other pages are visited.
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

function matchesInventoryFacets(resource, { kind, catalog, license }, matchesLicense) {
  return (
    (!kind || resource.kind === kind) &&
    (!catalog || resource.catalog === catalog) &&
    (!license || matchesLicense(resource, license))
  );
}

// As in the legacy terminal, each facet offers only what the other facets leave listed. Cycling through the
// catalogs follows the kind alone.
function narrowedFacets(resources, { filter, showUnmanaged }, matchesLicense) {
  const listed = resources.filter((resource) => showUnmanaged || resource.managed);
  const offered = (field, others) =>
    facetOptions(
      listed.filter((resource) => matchesInventoryFacets(resource, others, matchesLicense)),
      field,
    );
  // A license written in an unusual way is offered as it can be matched.
  const matched = (license) => listed.some((resource) => matchesLicense(resource, license));
  return {
    kind: offered('kind', { ...filter, kind: '' }),
    catalog: offered('catalog', { ...filter, catalog: '' }),
    license: offered('license', { ...filter, license: '' }).filter(matched),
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

function orderedRows(rows, sort) {
  rows.sort(defaultOrder);
  if (sort === 'kind') rows.sort(kindOrder);
  if (sort === 'name') rows.sort(idOrder);
  return rows;
}

function filterResources(resources, { scope, filter, showUnmanaged }, matchesLicense) {
  const terms = filter.query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const rows = resources.filter(
    (resource) =>
      (showUnmanaged || resource.managed) &&
      matchesInventoryFacets(resource, filter, matchesLicense) &&
      matchesSearch(resource, scope, terms),
  );
  return orderedRows(rows, filter.sort);
}

function resourceStatus(resource) {
  return resource.updateAvailable ? 'Update available' : resource.status;
}

// As in the legacy terminal, the other scope starts from no search, filter, sort or selection.
function scopeSwitch({ scope, switchScope }, setView) {
  return (next) => {
    if (next === scope) return;
    setView((value) => ({ ...value, filter: emptyFilter, selected: undefined }));
    switchScope(next);
  };
}

// The selected row. One that is gone leaves the selection to the row that takes its place.
function useSelectedResource(visible, selected) {
  const position = useRef(0);
  const index = visible.findIndex(({ key }) => key === selected);
  if (index >= 0 || !selected) position.current = Math.max(0, index);
  return visible[Math.min(position.current, Math.max(0, visible.length - 1))];
}

// `presentInventory` shows the resources in the way of the host, which the filters, the order and the search follow.
// `matchesLicense` tells whether a resource has the chosen license.
export function createInstalledDashboardView({ InventoryScreen, presentInventory, matchesLicense }) {
  return function InstalledDashboard(props) {
    const [view, setView] = props.view;
    const current = useMemo(() => presentInventory(props.current, props.other), [props.current, props.other]);
    const resources = current?.resources ?? [];
    const visible = filterResources(resources, { ...view, scope: props.scope }, matchesLicense);
    return h(InventoryScreen, {
      ...props,
      current,
      view,
      setView,
      setFilter: (update) => setView((value) => ({ ...value, filter: update(value.filter) })),
      select: (selected) => setView((value) => ({ ...value, selected })),
      switchScope: scopeSwitch(props, setView),
      scopes: scopeChoices,
      orders: orderChoices,
      facets: narrowedFacets(resources, view, matchesLicense),
      resources,
      visible,
      resource: useSelectedResource(visible, view.selected),
      updates: resources.filter((item) => item.kind === 'skill' && item.updateAvailable),
    });
  };
}
