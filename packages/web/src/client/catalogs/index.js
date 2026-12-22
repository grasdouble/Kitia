import { createCatalogList } from '@grasdouble/kitia-react-ui/catalogs';
import { createElement, useState } from 'react';

import { renderCatalogInstallationAction } from '../installations/index.js';

const CatalogList = createCatalogList({
  Section: 'section',
  Heading: 'h1',
  Filter: ({ id, value, onChange }) =>
    createElement(
      'label',
      { htmlFor: id },
      'Filter catalogs',
      createElement('input', {
        id,
        type: 'search',
        value,
        onChange: (event) => onChange(event.target.value),
      }),
    ),
  Facet: ({ label, value, options, onChange }) =>
    createElement(
      'label',
      null,
      label,
      createElement(
        'select',
        { value, onChange: (event) => onChange(event.target.value) },
        createElement(
          'option',
          { value: '' },
          {
            Catalog: 'All catalogs',
            Kind: 'All kinds',
            License: 'All licenses',
            Tag: 'All tags',
            Status: 'All statuses',
          }[label],
        ),
        ...options.map((option) => createElement('option', { key: option, value: option }, option)),
      ),
    ),
  Sort: ({ value, options, onChange }) =>
    createElement(
      'label',
      null,
      'Sort by',
      createElement(
        'select',
        { value, onChange: (event) => onChange(event.target.value) },
        options.map(({ value, label }) => createElement('option', { key: value, value }, label)),
      ),
    ),
  List: ({ children }) => createElement('ul', { className: 'catalog-resource-list' }, children),
  Option: ({ id, label, selected, onSelect, onInstall }) =>
    createElement(
      'li',
      { key: id, className: 'catalog-resource-option' },
      createElement(
        'button',
        { type: 'button', className: 'catalog-resource-select', onClick: onSelect, 'aria-pressed': selected },
        label,
      ),
      onInstall ? createElement('button', { type: 'button', onClick: onInstall }, 'Install') : null,
    ),
});

function useCatalogSort({ sort = '' }) {
  return useState(sort);
}

function CatalogScreen(props) {
  const [filter, setFilter] = useState(props.filter ?? '');
  const [catalogFilter, setCatalogFilter] = useState(props.catalogFilter ?? '');
  const [kindFilter, setKindFilter] = useState(props.kindFilter ?? '');
  const [licenseFilter, setLicenseFilter] = useState(props.licenseFilter ?? '');
  const [tagFilter, setTagFilter] = useState(props.tagFilter ?? '');
  const [statusFilter, setStatusFilter] = useState(props.statusFilter ?? '');
  const [sort, setSort] = useCatalogSort(props);
  const [installationRequest, setInstallationRequest] = useState();

  function installCatalogResource(resource) {
    if (props.onInstall) return props.onInstall(resource);
    if (resource.kind === 'plugin') return;
    const scope = resource.kind === 'instruction' ? 'project' : (props.installationScope ?? 'user');
    setInstallationRequest({
      operation: 'install',
      resourceId: resource.id,
      resourceKind: resource.kind,
      resource,
      scope,
    });
  }

  if (installationRequest) {
    return renderCatalogInstallationAction({
      request: installationRequest,
      fetcher: props.fetcher,
      onClose: () => setInstallationRequest(undefined),
    });
  }

  return createElement(CatalogList, {
    ...props,
    className: 'catalog-browser-list',
    filter,
    onFilterChange: (nextFilter) => {
      props.onFilterChange?.(nextFilter);
      setFilter(nextFilter);
    },
    catalogFilter,
    kindFilter,
    licenseFilter,
    tagFilter,
    statusFilter,
    sort,
    onSortChange: setSort,
    onCatalogFilterChange: (nextFilter) => {
      props.onCatalogFilterChange?.(nextFilter);
      setCatalogFilter(nextFilter);
    },
    onKindFilterChange: (nextFilter) => {
      props.onKindFilterChange?.(nextFilter);
      setKindFilter(nextFilter);
    },
    onLicenseFilterChange: (nextFilter) => {
      props.onLicenseFilterChange?.(nextFilter);
      setLicenseFilter(nextFilter);
    },
    onTagFilterChange: (nextFilter) => {
      props.onTagFilterChange?.(nextFilter);
      setTagFilter(nextFilter);
    },
    onStatusFilterChange: (nextFilter) => {
      props.onStatusFilterChange?.(nextFilter);
      setStatusFilter(nextFilter);
    },
    onInstall: installCatalogResource,
    canInstall: (resource) => (Array.isArray(resource.offers) ? Boolean(props.onInstall) : resource.kind !== 'plugin'),
  });
}

export function renderCatalogList(props) {
  return createElement(CatalogScreen, props);
}
