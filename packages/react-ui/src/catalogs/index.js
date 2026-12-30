import { createElement } from 'react';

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

function matchesResource(resource, filters, hasLicense) {
  return matchesKindCatalog(resource, filters) && matchesTagStatus(resource, filters) && hasLicense(resource);
}

function matchesOfferGroup(group, filters, hasLicense) {
  return (
    (!filters.kind || filters.kind === 'plugin') &&
    group.offers.some(
      (offer) =>
        (!filters.catalog || offer.catalog === filters.catalog) &&
        (!filters.tag || (offer.tags ?? []).includes(filters.tag)) &&
        (!filters.status || offer.status === filters.status) &&
        hasLicense(offer),
    )
  );
}

export const catalogSortChoices = [
  { value: '', label: 'Default' },
  { value: 'name', label: 'Name' },
  { value: 'catalog', label: 'Catalog' },
];

// `matchesLicense` tells whether a resource or an offer has the chosen license.
export function createCatalogList(primitives, matchesLicense) {
  const { Layout, Controls, Filter, Facet, Sort, Option } = primitives;

  return function CatalogList({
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
    selected,
    arrange,
  }) {
    const { catalogs, kinds, licenses, tags, statuses } = catalogFacetOptions(resources, pluginGroups);
    const filters = {
      catalog: catalogFilter,
      kind: kindFilter,
      license: licenseFilter,
      tag: tagFilter,
      status: statusFilter,
    };
    const hasLicense = (resource) => !licenseFilter || matchesLicense(resource, licenseFilter);
    const rows = [
      ...resources
        .filter((resource) => matchesResource(resource, filters, hasLicense))
        .map((resource) => ({ id: resource.id, resource })),
      ...pluginGroups
        .filter((group) => matchesOfferGroup(group, filters, hasLicense))
        .map((group) => ({ id: group.id, resource: group })),
    ];

    return createElement(Layout, {
      controls: createElement(
        Controls,
        null,
        createElement(Filter, { value: filter, onChange: onFilterChange }),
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
        createElement(Sort, { value: sort, options: catalogSortChoices, onChange: onSortChange }),
      ),
      options: arrange(rows, { filter, sort }).map(({ id, resource }) =>
        createElement(Option, {
          key: JSON.stringify([resource.kind, resource.catalog, id]),
          resource,
          selected: resource === selected,
          onSelect: () => onSelect(id, resource),
          onInstall: onInstall && (canInstall?.(resource) ?? true) ? () => onInstall(resource) : undefined,
        }),
      ),
    });
  };
}
