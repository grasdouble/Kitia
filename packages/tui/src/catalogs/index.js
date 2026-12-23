import { resolveInventoryRoot } from '@grasdouble/kitia-node-adapters/inventory';
import { catalogFacetOptions, catalogSortChoices, createCatalogList } from '@grasdouble/kitia-react-ui/catalogs';
import { Box, Text, useInput } from 'ink';
import { Children, cloneElement, createElement, useMemo, useRef, useState } from 'react';

import { Panel, SectionTitle } from '../dashboard/chrome.js';
import { usePointer } from '../dashboard/pointer.js';
import { createCatalogInstallationAction, renderCatalogInstallationAction } from '../installations/index.js';

function editCatalogFilter(input, key, filter, setFilter, onFilterChange, setEditing) {
  if (key.escape || key.return) {
    setEditing(false);
    return;
  }
  if (!key.backspace && !input) return;
  const next = key.backspace ? filter.slice(0, -1) : filter + input;
  setFilter(next);
  onFilterChange?.(next);
}

function selectCatalogRow(input, rows, selected) {
  if (input.toLocaleLowerCase() === 'i') {
    rows.current[selected.current]?.props.onInstall?.();
    return;
  }
  const index = Number(input) - 1;
  if (Number.isInteger(index) && index >= 0) {
    selected.current = index;
    rows.current[index]?.props.onSelect();
  }
}

function cycleFacet(input, keyName, value, options, onChange, setValue) {
  if (input.toLocaleLowerCase() !== keyName.toLocaleLowerCase()) return false;
  const values = ['', ...options];
  const next = values[(values.indexOf(value) + 1) % values.length];
  setValue(next);
  onChange?.(next);
  return true;
}

function applyCatalogFacet(input, state, options, props, setters) {
  return (
    cycleFacet(input, 'c', state.catalog, options.catalogs, props.onCatalogFilterChange, setters.setCatalog) ||
    cycleFacet(input, 'k', state.kind, options.kinds, props.onKindFilterChange, setters.setKind) ||
    cycleFacet(input, 'l', state.license, options.licenses, props.onLicenseFilterChange, setters.setLicense) ||
    cycleFacet(input, 't', state.tag, options.tags, props.onTagFilterChange, setters.setTag) ||
    cycleFacet(input, 's', state.status, options.statuses, props.onStatusFilterChange, setters.setStatus)
  );
}

function handleCatalogInput(input, key, editing, state, options, props, rows, selected, setters) {
  if (editing)
    return editCatalogFilter(input, key, state.filter, setters.setFilter, props.onFilterChange, setters.setEditing);
  if (input === 'f') return setters.setEditing(true);
  if (input === 'o') return setters.cycleSort();
  if (applyCatalogFacet(input, state, options, props, setters)) return;
  selectCatalogRow(input, rows, selected);
}

function useCatalogSort({ sort = '' }) {
  const [value, setSort] = useState(sort);
  return [
    value,
    () =>
      setSort(
        (current) =>
          catalogSortChoices[
            (catalogSortChoices.findIndex((choice) => choice.value === current) + 1) % catalogSortChoices.length
          ].value,
      ),
  ];
}

function CatalogOption({ displayLabel, onSelect, onInstall, selected }) {
  const row = usePointer(true, onSelect);
  const install = usePointer(true, onInstall);
  return createElement(
    Box,
    { gap: 2, flexWrap: 'wrap' },
    createElement(Box, { ref: row }, createElement(Text, { bold: selected }, displayLabel)),
    onInstall ? createElement(Box, { ref: install }, createElement(Text, null, '[I] Install')) : null,
  );
}

function CatalogListScreen(props) {
  const [filter, setFilter] = useState(props.filter ?? '');
  const [catalogFilter, setCatalogFilter] = useState(props.catalogFilter ?? '');
  const [kindFilter, setKindFilter] = useState(props.kindFilter ?? '');
  const [licenseFilter, setLicenseFilter] = useState(props.licenseFilter ?? '');
  const [tagFilter, setTagFilter] = useState(props.tagFilter ?? '');
  const [statusFilter, setStatusFilter] = useState(props.statusFilter ?? '');
  const [editing, setEditing] = useState(false);
  const [sort, cycleSort] = useCatalogSort(props);
  const rows = useRef([]);
  const selected = useRef(-1);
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
    cycleSort,
  };

  useInput((input, key) => handleCatalogInput(input, key, editing, state, options, props, rows, selected, setters), {
    isActive: props.active ?? true,
  });

  const CatalogList = createCatalogList({
    Section: ({ children }) => createElement(Panel, { flexGrow: 1, flexBasis: 0 }, children),
    Heading: SectionTitle,
    Filter: ({ value }) => createElement(Text, null, `Filter: ${value} (F to edit)`),
    Facet: ({ label, value }) => {
      const shortcut = { Catalog: 'C', Kind: 'K', License: 'L', Tag: 'T', Status: 'S' }[label] ?? '?';
      return createElement(Text, null, `${label}: ${value || 'All'} (${shortcut} to cycle)`);
    },
    Sort: ({ value, options }) =>
      createElement(Text, null, `Sort by: ${options.find((choice) => choice.value === value)?.label} (O)`),
    List: ({ children }) => {
      rows.current = Children.toArray(children);
      return createElement(
        Box,
        { flexDirection: 'column' },
        ...rows.current.map((child, index) =>
          cloneElement(child, {
            displayLabel: `${index + 1}. ${child.props.label}`,
            onSelect: () => {
              selected.current = index;
              child.props.onSelect();
            },
          }),
        ),
      );
    },
    Option: CatalogOption,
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
    sort,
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
    onInstall: props.onInstall,
    canInstall: props.canInstall,
  });
}

function CatalogScreen(props) {
  const [installationRequest, setInstallationRequest] = useState();
  const fallbackLifecycle = useMemo(
    () => (props.source ? createCatalogInstallationAction({ source: props.source }) : undefined),
    [props.source],
  );
  const installationLifecycle = props.installationLifecycle ?? fallbackLifecycle;

  function installCatalogResource(resource) {
    if (props.onInstall) return props.onInstall(resource);
    if (!installationLifecycle || resource.kind === 'plugin') return;
    const scope = resource.kind === 'instruction' ? 'project' : (props.installationScope ?? 'user');
    setInstallationRequest({
      operation: 'install',
      root: props.installationRoot ?? resolveInventoryRoot(scope),
      resource,
      scope,
    });
  }

  if (installationRequest) {
    return renderCatalogInstallationAction({
      lifecycle: installationLifecycle,
      request: installationRequest,
      onClose: () => setInstallationRequest(undefined),
    });
  }

  return createElement(CatalogListScreen, {
    ...props,
    onInstall: installCatalogResource,
    canInstall: (resource) => (Array.isArray(resource.offers) ? Boolean(props.onInstall) : resource.kind !== 'plugin'),
  });
}

export function renderCatalogList(props) {
  return createElement(CatalogScreen, props);
}
