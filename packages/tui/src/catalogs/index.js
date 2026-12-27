import { createStandaloneInstallations } from '@grasdouble/kitia-node-adapters/installations';
import { resolveInventoryRoot } from '@grasdouble/kitia-node-adapters/inventory';
import { catalogFacetOptions, catalogSortChoices, createCatalogList } from '@grasdouble/kitia-react-ui/catalogs';
import { Box, useBoxMetrics, useFocusManager, useInput } from 'ink';
import {
  Children,
  cloneElement,
  createContext,
  createElement,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { InventorySummary } from '../dashboard/chrome.js';
import { useKeyboardOwner } from '../dashboard/ownership.js';
import { usePointer } from '../dashboard/pointer.js';
import { Action, Box as DashboardBox, useBoundedPage } from '../dashboard/primitives.js';
import {
  clampedIndex,
  TableColumns,
  TablePane,
  useResourceWindow,
  Workspace,
  wrappedIndex,
} from '../dashboard/workspace.js';
import { renderCatalogInstallationAction } from '../installations/index.js';
import { FacetControl, handleMenuInput, useFacetMenu } from './facet-menu.js';

// In menu order. `values` names the option list and, in the plural, the facet.
const facets = [
  { label: 'Catalog', field: 'catalog', values: 'catalogs', key: 'c', changed: 'onCatalogFilterChange' },
  { label: 'Kind', field: 'kind', values: 'kinds', key: 'k', changed: 'onKindFilterChange' },
  { label: 'License', field: 'license', values: 'licenses', key: 'l', changed: 'onLicenseFilterChange' },
  { label: 'Tag', field: 'tag', values: 'tags', key: 't', changed: 'onTagFilterChange' },
  { label: 'Status', field: 'status', values: 'statuses', key: 's', changed: 'onStatusFilterChange' },
];
const facetByLabel = Object.fromEntries(facets.map((facet) => [facet.label, facet]));
// Selects whatever row comes first, rather than the last resource chosen on the page.
const firstRow = Symbol('first row');

function editQuery(input, key, filter, search) {
  if (!key.backspace && !input) return;
  search(key.backspace ? filter.slice(0, -1) : filter + input);
}

function editSearch(input, key, filter, { search, clearSearch, endSearch, move }) {
  if (key.escape) return clearSearch();
  // Tab moves on to the next control.
  if (key.return || key.tab) return endSearch();
  // As in the legacy TUI, the arrows keep moving through the results.
  if (key.upArrow || key.downArrow) return move(key.upArrow ? -1 : 1);
  editQuery(input, key, filter, search);
}

function catalogSelectionIndex(input, key, current, length) {
  if (key.upArrow || key.downArrow) return wrappedIndex(current, key.upArrow ? -1 : 1, length);
  if (key.return) return current < 0 ? 0 : current;
  return Number(input) - 1;
}

// Reads the refs so that several wheel notches received at once each move the selection.
function moveCatalogSelection(direction, rows, selected, step) {
  const visible = rows.current;
  const current = visible.findIndex(({ key }) => key === selected.current);
  visible[step(current, direction, visible.length)]?.props.onSelect();
}

function selectCatalogRow(input, key, rows, selected) {
  const visible = rows.current;
  if (!visible.length) return;
  const current = visible.findIndex((row) => row.key === selected.current);
  if (input.toLocaleLowerCase() === 'i') {
    visible[current < 0 ? 0 : current]?.props.onInstall?.();
    return;
  }

  const row = visible[catalogSelectionIndex(input, key, current, visible.length)];
  if (!row) return;
  row.props.onSelect();
  if (key.return) row.props.onInstall?.();
}

function cycleFacet(input, { view, values, choose }) {
  const facet = facets.find(({ key }) => key === input.toLocaleLowerCase());
  if (!facet) return false;
  const choices = ['', ...values[facet.values]];
  choose(facet, choices[(choices.indexOf(view[facet.field]) + 1) % choices.length]);
  return true;
}

function handleCatalogInput(input, key, screen) {
  const { editing, view, props, rows, selected, actions } = screen;
  if (editing) return editSearch(input, key, view.filter, actions);
  if (key.escape) return props.onBack?.();
  if (props.onBack && input === 'i') return;
  if (input === 'f') return actions.startSearch();
  if (input === 'o') return actions.cycleSort();
  if (cycleFacet(input, screen)) return;
  selectCatalogRow(input, key, rows, selected);
}

function offeredIn(groups, catalog) {
  if (!catalog) return groups;
  return groups
    .map((group) => ({ ...group, offers: group.offers.filter((offer) => offer.catalog === catalog) }))
    .filter((group) => group.offers.length);
}

// Each facet offers the values that can still match under the catalog and kind already chosen.
function facetValues({ resources, pluginGroups }, { catalog, kind }) {
  const matching = (inCatalog, ofKind) =>
    catalogFacetOptions(
      resources.filter(
        (resource) => (!inCatalog || resource.catalog === inCatalog) && (!ofKind || resource.kind === ofKind),
      ),
      !ofKind || ofKind === 'plugin' ? offeredIn(pluginGroups, inCatalog) : [],
    );
  return {
    ...catalogFacetOptions(resources, pluginGroups),
    catalogs: matching('', kind).catalogs,
    kinds: matching(catalog, '').kinds,
    licenses: matching(catalog, kind).licenses,
  };
}

function initialView({
  filter = '',
  catalogFilter = '',
  kindFilter = '',
  licenseFilter = '',
  tagFilter = '',
  statusFilter = '',
  sort = '',
}) {
  return {
    filter,
    catalog: catalogFilter,
    kind: kindFilter,
    license: licenseFilter,
    tag: tagFilter,
    status: statusFilter,
    sort,
  };
}

// Query, facets and sort. They are kept in `memory`, so reopening the screen restores them.
function useCatalogView(props, memory) {
  const [view, setView] = useState(() => memory.view ?? initialView(props));
  useLayoutEffect(() => {
    memory.view = view;
  }, [memory, view]);
  return [view, (changes) => setView((current) => ({ ...current, ...changes }))];
}

function nextSort(sort) {
  const index = catalogSortChoices.findIndex((choice) => choice.value === sort);
  return catalogSortChoices[(index + 1) % catalogSortChoices.length].value;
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
    { value: installed, width: 'INSTALLED'.length },
  ];
}

// What the shared list's renderer primitives need from the screen. The primitives are declared once, so the
// components below the list keep their focus, measurements and scroll window when the screen state changes.
const CatalogView = createContext(null);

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

function CatalogTableHeader() {
  return createElement(TableColumns, {
    heading: true,
    cells: catalogColumns(['  RESOURCE', 'KIND', 'CATALOG', 'INSTALLED']),
  });
}

function addSummary({ current, other, scope }) {
  const [project, user] = scope === 'project' ? [current, other] : [other, current];
  return createElement(InventorySummary, { project, user });
}

function orderControls(children) {
  const [search, catalog, kind, license, tag, status, sort] = children;
  return [search, kind, catalog, license, tag, status, sort]
    .filter(Boolean)
    .map((child, key) => cloneElement(child, { key }));
}

const listedRows = { flexDirection: 'column' };
// Takes the height left in the pane, so that measuring it gives the number of rows that fit.
const measuredRows = { flexDirection: 'column', flexGrow: 1, flexBasis: 0, overflow: 'hidden' };

function CatalogTable({ title, rows, onScroll }) {
  const bounded = useBoundedPage();
  const viewport = useRef(null);
  const { height } = useBoxMetrics(viewport);
  const capacity = bounded ? height : rows.length;
  const selected = rows.findIndex(({ props }) => props.selected);
  const first = useResourceWindow(selected, capacity, rows.length);
  const wheel = usePointer(rows.length > 1, onScroll, true);
  return createElement(
    TablePane,
    { title, count: rows.length, pointer: wheel },
    createElement(CatalogTableHeader),
    createElement(
      Box,
      { ref: viewport, ...(bounded ? measuredRows : listedRows) },
      rows.slice(first, first + capacity),
    ),
  );
}

// Details scroll back to the top when the selected resource changes.
function catalogDetails(props, rows, resource) {
  const details = props.renderDetails?.(resource);
  return details && cloneElement(details, { scrollKey: rows.find(({ props }) => props.selected)?.key });
}

function catalogLayout(props, { controls, rows, resource, bounded, onScroll, menu }) {
  const workspace = createElement(
    Workspace,
    { inventory: true, joined: true, bounded },
    createElement(CatalogTable, { title: props.title, rows: rows.current, onScroll }),
    catalogDetails(props, rows.current, resource),
  );
  return createElement(
    DashboardBox,
    { inventory: true },
    props.inventory ? addSummary(props.inventory) : null,
    controls,
    props.onBack
      ? createElement(
          DashboardBox,
          { row: true, controls: 'toolbar' },
          createElement(Action, { label: 'Back to Catalog', onActivate: props.onBack }),
        )
      : null,
    workspace,
    // Last, so that it is drawn over the page.
    menu,
  );
}

// The selection is a row key, so it survives reloaded resources and a reopened screen.
function bindCatalogRows(children, rows, selected, setSelected) {
  const options = Children.toArray(children);
  const row =
    options.find(({ key }) => key === selected.current) ??
    (selected.current === firstRow ? undefined : options.find(({ props }) => props.selected)) ??
    options[0];
  if (row) selected.current = row.key;
  rows.current = options.map((child) =>
    cloneElement(child, {
      selected: child === row,
      onSelect: () => {
        selected.current = child.key;
        setSelected(child.props.resource);
        child.props.onSelect();
      },
    }),
  );
  return row?.props.resource;
}

function CatalogControls({ children }) {
  return createElement(Box, { flexDirection: 'row', flexWrap: 'wrap', gap: 1 }, orderControls(children));
}

function CatalogSearch({ value }) {
  const { editing, active, startSearch } = useContext(CatalogView);
  return createElement(FacetControl, {
    active,
    label: editing ? '› Search' : 'Search',
    value: value || 'Search resources…',
    width: null,
    onActivate: active ? startSearch : undefined,
  });
}

function CatalogFacet({ label, value }) {
  const { active, openMenu } = useContext(CatalogView);
  const focusId = useId();
  const facet = facetByLabel[label];
  return createElement(FacetControl, {
    active,
    label,
    value: `${value || `All ${facet.values}`} ▾`,
    width: 20,
    focusId,
    onActivate: active ? (anchor) => openMenu(facet, anchor, focusId) : undefined,
  });
}

function CatalogSort({ value, options }) {
  const { active, cycleSort } = useContext(CatalogView);
  return createElement(FacetControl, {
    active,
    label: 'Sort by',
    value: options.find((choice) => choice.value === value)?.label ?? 'Default',
    width: 12,
    onActivate: active ? cycleSort : undefined,
  });
}

function CatalogLayout({ controls, options }) {
  const { screen, rows, selected, setSelected, menu } = useContext(CatalogView);
  const bounded = useBoundedPage();
  const resource = bindCatalogRows(options, rows, selected, setSelected);
  const onScroll = (direction) => moveCatalogSelection(direction, rows, selected, clampedIndex);
  return catalogLayout(screen, { controls, rows, resource, bounded, onScroll, menu });
}

const CatalogList = createCatalogList({
  Controls: CatalogControls,
  Filter: CatalogSearch,
  Facet: CatalogFacet,
  Sort: CatalogSort,
  renderLayout: (_section, _props, _heading, controls, list) =>
    createElement(CatalogLayout, { controls, options: list.props.children }),
  Option: CatalogOption,
});

function useSearch(props, selected, patch) {
  const [editing, setEditing] = useState(false);
  const search = (filter) => {
    selected.current = firstRow;
    patch({ filter });
    props.onFilterChange?.(filter);
  };
  const endSearch = () => setEditing(false);
  useKeyboardOwner(editing, { close: endSearch });
  const clearSearch = () => {
    endSearch();
    search('');
    patch({ license: '' });
    props.onLicenseFilterChange?.('');
  };
  return { editing, search, endSearch, clearSearch, startSearch: () => setEditing(true) };
}

function CatalogListScreen(props) {
  const { activeId } = useFocusManager();
  const active = props.active ?? true;
  const rows = useRef([]);
  const selected = (props.memory.selected ??= { current: undefined });
  const [selectedResource, setSelectedResource] = useState(props.selected);
  const [view, patch] = useCatalogView(props, props.memory);
  const search = useSearch(props, selected, patch);
  const values = facetValues(props, view);
  // Licenses belong to the chosen catalog and kind, so changing either of them resets License.
  const choose = ({ field, changed }, value) => {
    // As in the legacy TUI, a new facet value starts from its first result.
    selected.current = firstRow;
    props[changed]?.(value);
    const resetsLicense = field === 'catalog' || field === 'kind';
    if (resetsLicense) props.onLicenseFilterChange?.('');
    patch(resetsLicense ? { [field]: value, license: '' } : { [field]: value });
  };
  const menu = useFacetMenu(view, values, choose);
  const cycleSort = () => patch({ sort: nextSort(view.sort) });
  const move = (direction) => moveCatalogSelection(direction, rows, selected, wrappedIndex);
  const actions = { ...search, cycleSort, move };

  useInput(
    (input, key) => {
      if (menu.input) return handleMenuInput(input, key, menu.input);
      // A focused control owns Enter; the list must not open the selected resource as well.
      if (key.return && activeId && !search.editing) return;
      handleCatalogInput(input, key, { editing: search.editing, view, values, choose, props, rows, selected, actions });
    },
    { isActive: active },
  );

  const screen = {
    screen: props,
    editing: search.editing,
    active,
    rows,
    selected,
    setSelected: setSelectedResource,
    startSearch: search.startSearch,
    cycleSort,
    openMenu: menu.open,
    menu: menu.element,
  };
  const list = createElement(CatalogList, {
    ...props,
    filter: view.filter,
    onFilterChange: search.search,
    catalogFilter: view.catalog,
    kindFilter: view.kind,
    licenseFilter: view.license,
    tagFilter: view.tag,
    statusFilter: view.status,
    sort: view.sort,
    onInstall: props.onInstall,
    canInstall: props.canInstall,
    selected: selectedResource ?? props.selected,
    getInstalledStatus: props.getInstalledStatus,
  });
  return createElement(CatalogView.Provider, { value: screen }, list);
}

function CatalogScreen(props) {
  // Outlives the list, which a review started from this screen replaces.
  const [memory] = useState(() => props.memory ?? {});
  const [installationRequest, setInstallationRequest] = useState();
  const fallbackLifecycle = useMemo(
    () => (props.source ? createStandaloneInstallations({ source: props.source }) : undefined),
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
    memory,
    onInstall: installCatalogResource,
    canInstall: (resource) => (Array.isArray(resource.offers) ? Boolean(props.onInstall) : resource.kind !== 'plugin'),
  });
}

export function renderCatalogList(props) {
  return createElement(CatalogScreen, props);
}

// The dashboard's Add screen: its query, filters, sort and selection last as long as the dashboard.
export function createCatalogBrowser() {
  const memory = {};
  return (props) => renderCatalogList({ ...props, memory });
}
