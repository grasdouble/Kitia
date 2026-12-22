import { catalogFacetOptions, createCatalogList } from '@grasdouble/kitia-react-ui/catalogs';
import { Box, Text, useInput } from 'ink';
import { Children, cloneElement, createElement, useRef, useState } from 'react';

function editCatalogFilter(input, key, filter, setFilter, onFilterChange, setEditing) {
  if (key.escape || key.return) {
    setEditing(false);
    return;
  }
  if (!key.backspace && !input) return;
  const next = key.backspace ? filter.slice(0, -1) : filter + input;
  setFilter(next);
  onFilterChange(next);
}

function selectCatalogRow(input, rows) {
  const index = Number(input) - 1;
  if (Number.isInteger(index) && index >= 0) rows.current[index]?.props.onSelect();
}

function cycleFacet(input, keyName, value, options, onChange, setValue) {
  if (input.toLocaleLowerCase() !== keyName.toLocaleLowerCase()) return false;
  const values = ['', ...options];
  const next = values[(values.indexOf(value) + 1) % values.length];
  setValue(next);
  onChange?.(next);
  return true;
}

function handleCatalogInput(input, key, editing, state, options, props, rows, setters) {
  if (editing)
    return editCatalogFilter(input, key, state.filter, setters.setFilter, props.onFilterChange, setters.setEditing);
  if (input === 'f') return setters.setEditing(true);
  if (cycleFacet(input, 'c', state.catalog, options.catalogs, props.onCatalogFilterChange, setters.setCatalog)) return;
  if (cycleFacet(input, 'k', state.kind, options.kinds, props.onKindFilterChange, setters.setKind)) return;
  if (cycleFacet(input, 'l', state.license, options.licenses, props.onLicenseFilterChange, setters.setLicense)) return;
  if (cycleFacet(input, 't', state.tag, options.tags, props.onTagFilterChange, setters.setTag)) return;
  if (cycleFacet(input, 's', state.status, options.statuses, props.onStatusFilterChange, setters.setStatus)) return;
  selectCatalogRow(input, rows);
}

function CatalogScreen(props) {
  const [filter, setFilter] = useState(props.filter ?? '');
  const [catalogFilter, setCatalogFilter] = useState(props.catalogFilter ?? '');
  const [kindFilter, setKindFilter] = useState(props.kindFilter ?? '');
  const [licenseFilter, setLicenseFilter] = useState(props.licenseFilter ?? '');
  const [tagFilter, setTagFilter] = useState(props.tagFilter ?? '');
  const [statusFilter, setStatusFilter] = useState(props.statusFilter ?? '');
  const [editing, setEditing] = useState(false);
  const rows = useRef([]);
  const options = catalogFacetOptions(props.resources, props.pluginGroups);
  const state = {
    filter,
    catalog: catalogFilter,
    kind: kindFilter,
    license: licenseFilter,
    tag: tagFilter,
    status: statusFilter,
  };
  const setters = {
    setEditing,
    setFilter,
    setCatalog: setCatalogFilter,
    setKind: setKindFilter,
    setLicense: setLicenseFilter,
    setTag: setTagFilter,
    setStatus: setStatusFilter,
  };

  useInput((input, key) => handleCatalogInput(input, key, editing, state, options, props, rows, setters));

  const CatalogList = createCatalogList({
    Section: ({ children }) => createElement(Box, { flexDirection: 'column' }, children),
    Heading: ({ children }) => createElement(Text, { bold: true }, children),
    Filter: ({ value }) => createElement(Text, null, `Filter: ${value} (F to edit)`),
    Facet: ({ label, value }) => {
      const shortcut = { Catalog: 'C', Kind: 'K', License: 'L', Tag: 'T', Status: 'S' }[label] ?? '?';
      return createElement(Text, null, `${label}: ${value || 'All'} (${shortcut} to cycle)`);
    },
    List: ({ children }) => {
      rows.current = Children.toArray(children);
      return createElement(
        Box,
        { flexDirection: 'column' },
        ...rows.current.map((child, index) =>
          cloneElement(child, { displayLabel: `${index + 1}. ${child.props.label}` }),
        ),
      );
    },
    Option: ({ displayLabel }) => createElement(Text, null, displayLabel),
  });

  return createElement(CatalogList, {
    ...props,
    filter,
    onFilterChange: setFilter,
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
