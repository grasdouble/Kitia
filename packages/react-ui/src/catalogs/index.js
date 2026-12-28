import { createElement, Fragment, useId } from 'react';

function resourceLabel(resource) {
  return `${resource.name} · ${resource.kind} · ${resource.catalog}`;
}

function pluginLabel(group) {
  const clients = group.offers.map(({ client }) => client).join(', ');
  return `${group.name} · plugin · ${clients}`;
}

function matches(label, filter) {
  return label.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase());
}

function licenseValues(resource) {
  return [resource.licenseStatus, resource.licenseSpdx].filter((value) => typeof value === 'string' && value);
}

function uniqueSorted(values) {
  return [...new Set(values.filter(Boolean))].sort((left, right) => left.localeCompare(right));
}

export function catalogLicenseOptions(resources, pluginGroups) {
  return uniqueSorted([
    ...resources.flatMap(licenseValues),
    ...pluginGroups.flatMap(({ offers }) => offers.flatMap(licenseValues)),
  ]);
}

function offerValues(pluginGroups, field) {
  return pluginGroups.flatMap(({ offers }) => offers.map((offer) => offer[field]));
}

function tagValues(resources, pluginGroups) {
  return [
    ...resources.flatMap((resource) => resource.tags ?? []),
    ...pluginGroups.flatMap(({ offers }) => offers.flatMap((offer) => offer.tags ?? [])),
  ];
}

export function catalogFacetOptions(resources, pluginGroups) {
  return {
    catalogs: uniqueSorted([...resources.map(({ catalog }) => catalog), ...offerValues(pluginGroups, 'catalog')]),
    kinds: uniqueSorted([...resources.map(({ kind }) => kind), ...(pluginGroups.length ? ['plugin'] : [])]),
    licenses: catalogLicenseOptions(resources, pluginGroups),
    tags: uniqueSorted(tagValues(resources, pluginGroups)),
    statuses: uniqueSorted([...resources.map(({ status }) => status), ...offerValues(pluginGroups, 'status')]),
  };
}

function matchesLicense(resource, filter) {
  return !filter || licenseValues(resource).includes(filter);
}

function matchesKindCatalog(resource, filters) {
  return (
    (!filters.kind || resource.kind === filters.kind) && (!filters.catalog || resource.catalog === filters.catalog)
  );
}

function matchesTagStatus(resource, filters) {
  return (
    (!filters.tag || (resource.tags ?? []).includes(filters.tag)) &&
    (!filters.status || resource.status === filters.status)
  );
}

function matchesResource(resource, filters) {
  return (
    matchesKindCatalog(resource, filters) &&
    matchesTagStatus(resource, filters) &&
    matchesLicense(resource, filters.license)
  );
}

function matchesOfferGroup(group, filters) {
  return (
    (!filters.kind || filters.kind === 'plugin') &&
    group.offers.some(
      (offer) =>
        (!filters.catalog || offer.catalog === filters.catalog) &&
        (!filters.tag || (offer.tags ?? []).includes(filters.tag)) &&
        (!filters.status || offer.status === filters.status) &&
        matchesLicense(offer, filters.license),
    )
  );
}

export const catalogSortChoices = [
  { value: '', label: 'Default' },
  { value: 'name', label: 'Name' },
  { value: 'catalog', label: 'Catalog' },
];

function rowCatalog({ resource }) {
  return resource.catalog ?? resource.offers[0]?.catalog ?? '';
}

function orderCatalogRows(rows, sort) {
  if (sort === 'name') rows.sort((a, b) => a.resource.name.localeCompare(b.resource.name));
  if (sort === 'catalog') rows.sort((a, b) => rowCatalog(a).localeCompare(rowCatalog(b)));
  return rows;
}

// The rows with the text of the filter in their label. A client may search and order them in its own way.
function arrangeRows(rows, { filter, sort }) {
  return orderCatalogRows(
    rows.filter(({ label }) => matches(label, filter)),
    sort,
  );
}

function defaultLayout(Section, props, heading, controls, list) {
  return createElement(Section, props, heading, controls, list);
}

export function createCatalogList(primitives) {
  const { Section = Fragment, Heading = Fragment, Filter, Facet, Sort, List = Fragment, Option } = primitives;
  const Controls = primitives.Controls ?? Fragment;
  const renderLayout = primitives.renderLayout ?? defaultLayout;

  return function CatalogList({
    title,
    className,
    filter,
    onFilterChange,
    catalogFilter = '',
    kindFilter = '',
    licenseFilter = '',
    tagFilter = '',
    statusFilter = '',
    onCatalogFilterChange,
    onKindFilterChange,
    onLicenseFilterChange,
    onTagFilterChange,
    onStatusFilterChange,
    sort = '',
    onSortChange,
    resources,
    pluginGroups,
    onSelect,
    onInstall,
    canInstall,
    getInstalledStatus,
    selected,
    arrange = arrangeRows,
  }) {
    const id = useId();
    const { catalogs, kinds, licenses, tags, statuses } = catalogFacetOptions(resources, pluginGroups);
    const filters = {
      catalog: catalogFilter,
      kind: kindFilter,
      license: licenseFilter,
      tag: tagFilter,
      status: statusFilter,
    };
    const rows = [
      ...resources
        .filter((resource) => matchesResource(resource, filters))
        .map((resource) => ({ id: resource.id, label: resourceLabel(resource), resource })),
      ...pluginGroups
        .filter((group) => matchesOfferGroup(group, filters))
        .map((group) => ({ id: group.id, label: pluginLabel(group), resource: group })),
    ];

    return renderLayout(
      Section,
      { 'aria-labelledby': `${id}-heading`, className },
      createElement(Heading, { id: `${id}-heading`, children: title }),
      createElement(
        Controls,
        null,
        createElement(Filter, { id: `${id}-filter`, value: filter, onChange: onFilterChange }),
        createElement(Facet, {
          label: 'Catalog',
          value: catalogFilter,
          options: catalogs,
          onChange: onCatalogFilterChange,
        }),
        createElement(Facet, {
          label: 'Kind',
          value: kindFilter,
          options: kinds,
          onChange: onKindFilterChange,
        }),
        createElement(Facet, {
          label: 'License',
          value: licenseFilter,
          options: licenses,
          onChange: onLicenseFilterChange,
        }),
        createElement(Facet, {
          label: 'Tag',
          value: tagFilter,
          options: tags,
          onChange: onTagFilterChange,
        }),
        createElement(Facet, {
          label: 'Status',
          value: statusFilter,
          options: statuses,
          onChange: onStatusFilterChange,
        }),
        Sort ? createElement(Sort, { value: sort, options: catalogSortChoices, onChange: onSortChange }) : null,
      ),
      createElement(
        List,
        null,
        arrange(rows, { filter, sort }).map(({ id: rowId, label, resource }) =>
          createElement(Option, {
            key: JSON.stringify([resource.kind, resource.catalog, rowId]),
            id: rowId,
            label,
            resource,
            installed: getInstalledStatus?.(resource) ?? resource.installed ?? false,
            selected: resource === selected,
            onSelect: () => onSelect(rowId, resource),
            onInstall: onInstall && (canInstall?.(resource) ?? true) ? () => onInstall(resource) : undefined,
          }),
        ),
      ),
    );
  };
}
