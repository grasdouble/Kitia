import { resolveInventoryRoot } from '@grasdouble/kitia-node-adapters/inventory';
import { catalogFacetOptions, catalogSortChoices, createCatalogList } from '@grasdouble/kitia-react-ui/catalogs';
import { Box, Text, useInput, useWindowSize } from 'ink';
import { Children, cloneElement, createElement, useMemo, useRef, useState } from 'react';

import { InventorySummary, useSpaciousDashboard } from '../dashboard/chrome.js';
import { usePointer } from '../dashboard/pointer.js';
import { Action, Box as DashboardBox, useBlockNavigation } from '../dashboard/primitives.js';
import { DASHBOARD_THEME } from '../dashboard/theme.js';
import { TableColumns, TablePane, Workspace } from '../dashboard/workspace.js';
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

function catalogSelectionIndex(input, key, current, length) {
  if (key.upArrow || key.downArrow) {
    const direction = key.upArrow ? -1 : 1;
    return current < 0 ? (direction < 0 ? length - 1 : 0) : Math.max(0, Math.min(length - 1, current + direction));
  }
  if (key.return) return current < 0 ? 0 : current;
  return Number(input) - 1;
}

function selectCatalogRow(input, key, rows, selected, setSelected) {
  const visible = rows.current;
  if (!visible.length) return;
  const current = visible.findIndex(({ props }) => props.resource === selected.current);
  if (input.toLocaleLowerCase() === 'i') {
    visible[current < 0 ? 0 : current]?.props.onInstall?.();
    return;
  }

  const index = catalogSelectionIndex(input, key, current, visible.length);
  if (Number.isInteger(index) && index >= 0 && index < visible.length) {
    const row = visible[index];
    selected.current = row.props.resource;
    setSelected(row.props.resource);
    row.props.onSelect();
    if (key.return) row.props.onInstall?.();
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
  if (key.escape) return props.onBack?.();
  if (props.onBack && input === 'i') return;
  if (input === 'f') return setters.setEditing(true);
  if (input === 'o') return setters.cycleSort();
  if (applyCatalogFacet(input, state, options, props, setters)) return;
  selectCatalogRow(input, key, rows, selected, setters.setSelected);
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

function resourceCatalog(resource) {
  return resource.catalog ?? resource.offers?.[0]?.catalog ?? '';
}

function resourceName(resource) {
  return resource.name ?? resource.id ?? '';
}

function resourceKind(resource) {
  return resource.kind ?? 'plugin';
}

function catalogColumns([name, kind, catalog, installed]) {
  return [
    { value: name },
    { value: kind, width: '17%' },
    { value: catalog, width: '24%' },
    { value: installed, width: '12%' },
  ];
}

function CatalogOption({ resource, onSelect, selected, installed }) {
  const row = usePointer(true, onSelect);
  return createElement(TableColumns, {
    pointer: row,
    selected,
    cells: catalogColumns([
      `${selected ? '›' : ' '} ${resourceName(resource)}`,
      resourceKind(resource),
      resourceCatalog(resource),
      installed ? 'yes' : 'no',
    ]),
  });
}

function CatalogControl({ label, value, width = 17, onActivate }) {
  const hit = usePointer(Boolean(onActivate), onActivate);
  return createElement(
    Box,
    { ref: hit, flexDirection: 'column', width: width ?? undefined, flexShrink: 1, flexGrow: width ? undefined : 1 },
    createElement(Text, { color: DASHBOARD_THEME.semantic.muted }, label),
    createElement(
      Box,
      { borderStyle: 'round', borderColor: DASHBOARD_THEME.semantic.muted, paddingX: 1 },
      createElement(Text, { wrap: 'truncate-end' }, value),
    ),
  );
}

function CatalogTableHeader() {
  return createElement(TableColumns, {
    heading: true,
    cells: catalogColumns(['  RESOURCE', 'KIND', 'CATALOG', 'INSTALLED']),
  });
}

function addSummary({ current = [], other, scope }) {
  const [project, user] = scope === 'project' ? [current, other] : [other, current];
  const updates = current.reduce((count, item) => count + Number(item.kind === 'skill' && item.updateAvailable), 0);
  return createElement(InventorySummary, { project, user, updates, active: current });
}

function orderControls(children) {
  const [search, catalog, kind, license, tag, status, sort] = children;
  return [search, kind, catalog, license, tag, status, sort]
    .filter(Boolean)
    .map((child, key) => cloneElement(child, { key }));
}

function catalogLayout(props, controls, list, selected, spacious) {
  const workspace = createElement(
    Workspace,
    { inventory: true, joined: true },
    createElement(TablePane, { title: props.title, count: list.length }, createElement(CatalogTableHeader), list),
    props.renderDetails?.(selected),
  );
  return createElement(
    DashboardBox,
    { inventory: true },
    spacious && props.inventory ? addSummary(props.inventory) : null,
    controls,
    props.onBack
      ? createElement(
          DashboardBox,
          { row: true, controls: 'toolbar' },
          createElement(Action, { label: 'Back to Catalog', onActivate: props.onBack }),
        )
      : null,
    workspace,
  );
}

function useCatalogFilters(props) {
  const [filter, setFilter] = useState(props.filter ?? '');
  const [catalogFilter, setCatalogFilter] = useState(props.catalogFilter ?? '');
  const [kindFilter, setKindFilter] = useState(props.kindFilter ?? '');
  const [licenseFilter, setLicenseFilter] = useState(props.licenseFilter ?? '');
  const [tagFilter, setTagFilter] = useState(props.tagFilter ?? '');
  const [statusFilter, setStatusFilter] = useState(props.statusFilter ?? '');
  return {
    filter,
    setFilter,
    catalogFilter,
    setCatalogFilter,
    kindFilter,
    setKindFilter,
    licenseFilter,
    setLicenseFilter,
    tagFilter,
    setTagFilter,
    statusFilter,
    setStatusFilter,
  };
}

function nextCatalogFacet(value, options) {
  const index = options.indexOf(value) + 1;
  return options[index] ?? '';
}

function catalogFacet({ label, value, options, onChange }, compact, spacious, wideFacet, active) {
  const shortcut = { Catalog: 'C', Kind: 'K', License: 'L', Tag: 'T', Status: 'S' }[label] ?? '?';
  const plural = label === 'Status' ? 'statuses' : `${label.toLowerCase()}s`;
  return createElement(CatalogControl, {
    label: compact || spacious ? label : `${label} (${shortcut})`,
    value: `${value || `All ${plural}`}${spacious ? ' ▾' : ''}`,
    width: catalogControlWidth(compact, spacious, 9, wideFacet, 17),
    onActivate: active ? () => onChange(nextCatalogFacet(value, options)) : undefined,
  });
}

function catalogControlWidth(compact, spacious, small, wide, regular) {
  if (spacious) return wide;
  return compact ? small : regular;
}

function bindCatalogRows(children, rows, selected, setSelected) {
  const options = Children.toArray(children);
  const resource = options.some(({ props }) => props.resource === selected.current)
    ? selected.current
    : (options.find(({ props }) => props.selected)?.props.resource ?? options[0]?.props.resource);
  selected.current = resource;
  rows.current = options.map((child) =>
    cloneElement(child, {
      selected: child.props.resource === resource,
      onSelect: () => {
        selected.current = child.props.resource;
        setSelected(child.props.resource);
        child.props.onSelect();
      },
    }),
  );
  return resource;
}

function CatalogListScreen(props) {
  const { columns } = useWindowSize();
  const compact = columns < 88;
  const wideFacet = columns >= 140 ? 20 : 15;
  const spacious = useSpaciousDashboard();
  const active = props.active ?? true;
  const {
    filter,
    setFilter,
    catalogFilter,
    setCatalogFilter,
    kindFilter,
    setKindFilter,
    licenseFilter,
    setLicenseFilter,
    tagFilter,
    setTagFilter,
    statusFilter,
    setStatusFilter,
  } = useCatalogFilters(props);
  const [editing, setEditing] = useState(false);
  useBlockNavigation(editing);
  const [sort, cycleSort] = useCatalogSort(props);
  const rows = useRef([]);
  const selected = useRef(props.selected);
  const [selectedResource, setSelectedResource] = useState(props.selected);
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
    setSelected: setSelectedResource,
  };

  useInput((input, key) => handleCatalogInput(input, key, editing, state, options, props, rows, selected, setters), {
    isActive: props.active ?? true,
  });

  const CatalogList = createCatalogList({
    Controls: ({ children }) =>
      createElement(Box, { flexDirection: 'row', flexWrap: 'wrap', gap: 1 }, orderControls(children)),
    Filter: ({ value }) =>
      createElement(CatalogControl, {
        label: editing ? '› Search' : 'Search',
        value: value || 'Search resources…',
        width: catalogControlWidth(compact, spacious, 17, null, 25),
        onActivate: active ? () => setEditing(true) : undefined,
      }),
    Facet: (facet) => catalogFacet(facet, compact, spacious, wideFacet, active),
    Sort: ({ value, options }) =>
      createElement(CatalogControl, {
        label: compact || spacious ? 'Sort by' : 'Sort by (O)',
        value: options.find((choice) => choice.value === value)?.label ?? 'Default',
        width: catalogControlWidth(compact, spacious, 8, 12, 15),
        onActivate: active ? cycleSort : undefined,
      }),
    renderLayout: (_section, _props, _heading, controls, list) => {
      const resource = bindCatalogRows(list.props.children, rows, selected, setSelectedResource);
      return catalogLayout(props, controls, rows.current, resource, spacious);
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
    selected: selectedResource ?? props.selected,
    getInstalledStatus: props.getInstalledStatus,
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
