import { createCatalogList } from '@grasdouble/kitia-react-ui/catalogs';
import { createElement, useState } from 'react';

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
  List: ({ children }) => createElement('ul', null, children),
  Option: ({ id, label, onSelect }) =>
    createElement('li', { key: id }, createElement('button', { type: 'button', onClick: onSelect }, label)),
});

function CatalogScreen(props) {
  const [filter, setFilter] = useState(props.filter ?? '');
  const [catalogFilter, setCatalogFilter] = useState(props.catalogFilter ?? '');
  const [kindFilter, setKindFilter] = useState(props.kindFilter ?? '');
  const [licenseFilter, setLicenseFilter] = useState(props.licenseFilter ?? '');
  const [tagFilter, setTagFilter] = useState(props.tagFilter ?? '');
  const [statusFilter, setStatusFilter] = useState(props.statusFilter ?? '');
  return createElement(CatalogList, {
    ...props,
    filter,
    onFilterChange: (nextFilter) => {
      props.onFilterChange(nextFilter);
      setFilter(nextFilter);
    },
    catalogFilter,
    kindFilter,
    licenseFilter,
    tagFilter,
    statusFilter,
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
  });
}

export function renderCatalogList(props) {
  return createElement(CatalogScreen, props);
}
