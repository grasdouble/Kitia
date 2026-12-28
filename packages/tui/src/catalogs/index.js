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

import { InventorySummary, PageShortcuts } from '../dashboard/chrome.js';
import { ActionStop, ListStop, useControlFocused } from '../dashboard/focus.js';
import { controlWidth, sortWidth } from '../dashboard/layout.js';
import { tabsFocus } from '../dashboard/navigation.js';
import { useKeyboardOwners } from '../dashboard/ownership.js';
import { usePointer } from '../dashboard/pointer.js';
import {
  Action,
  Box as DashboardBox,
  Field,
  useBoundedPage,
  usePageTopChange,
  useSearching,
} from '../dashboard/primitives.js';
import { useTerminalSize } from '../dashboard/size-gate.js';
import {
  clampedIndex,
  markerColumn,
  nameColumn,
  TableNote,
  TablePane,
  TableRow,
  useResourceWindow,
  Workspace,
  wrappedIndex,
} from '../dashboard/workspace.js';
import { renderCatalogInstallationAction } from '../installations/index.js';
import { unlabelled } from '../inventory/catalog-labels.js';
import { CatalogDetails, kindColor, resourceActions } from './details.js';
import { FacetControl, handleMenuInput, useFacetMenu } from './facet-menu.js';
import { installedClients, installedScope } from './installed.js';
import { labelCandidates } from './labels.js';
import { arrangeRows, resourceCatalog, resourceName } from './search.js';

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

// Reads the refs so that several wheel notches received at once each move the selection.
function moveCatalogSelection(direction, rows, selected, step) {
  const visible = rows.current;
  const current = visible.findIndex(({ key }) => key === selected.current);
  visible[step(current, direction, visible.length)]?.props.onSelect();
}

function openSelected(rows, selected) {
  const row = rows.current.find(({ key }) => key === selected.current) ?? rows.current[0];
  row?.props.onSelect();
  row?.props.onInstall?.();
}

function cycleFacet(input, { view, values, choose }) {
  const facet = facets.find(({ key }) => key === input.toLocaleLowerCase());
  if (!facet) return false;
  const choices = ['', ...values[facet.values]];
  choose(facet, choices[(choices.indexOf(view[facet.field]) + 1) % choices.length]);
  return true;
}

const arrowStep = ({ upArrow, downArrow }) => Number(Boolean(downArrow)) - Number(Boolean(upArrow));

// The keys of the page itself, while no control owns the keyboard.
function handleCatalogInput(typed, key, screen) {
  const input = typed.toLocaleLowerCase();
  const { props, rows, selected, actions } = screen;
  if (key.escape) return props.onBack?.();
  if (input === 'd') return props.toggleDetails?.();
  if (input === 'o') return actions.cycleSort();
  if (key.return || (input === 'i' && !props.onBack)) return openSelected(rows, selected);
  cycleFacet(input, screen);
}

function offeredIn(groups, catalog) {
  if (!catalog) return groups;
  return groups
    .map((group) => ({ ...group, offers: group.offers.filter((offer) => offer.catalog === catalog) }))
    .filter((group) => group.offers.length);
}

function matchingLicenses(resources, catalog, kind) {
  const matching = resources.filter(
    (resource) => (!catalog || resource.catalog === catalog) && (!kind || resource.kind === kind),
  );
  return catalogFacetOptions(matching, []).licenses;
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
    // As in the legacy TUI, a license lists resources only.
    licenses: kind === 'plugin' ? [] : matchingLicenses(resources, catalog, kind),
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

function resourceKind(resource) {
  return resource.kind ?? 'plugin';
}

const tableHeadings = ['', 'RESOURCE', 'KIND', 'CATALOG', 'INSTALLED'];

function tableColumns(resources) {
  const longest = Math.max(8, ...resources.map((resource) => resourceCatalog(resource).length));
  return [
    markerColumn,
    nameColumn(resources.map(resourceName)),
    { content: 11, min: 5, grow: 1 },
    { content: longest, min: 8, grow: 2 },
    { content: 10, min: 6, grow: 1 },
  ];
}

// What the shared list's renderer primitives need from the screen. The primitives are declared once, so the
// components below the list keep their focus, measurements and scroll window when the screen state changes.
const CatalogView = createContext(null);

function installedLabel(resource, { inventory, pluginInventory }) {
  if (resource.offers) return installedClients(resource, pluginInventory);
  return installedScope(resource, inventory) ?? 'no';
}

function CatalogOption({ resource, onSelect, selected }) {
  const { screen } = useContext(CatalogView);
  return createElement(TableRow, {
    onActivate: onSelect,
    selected,
    tone: kindColor(resource),
    values: [
      resourceName(resource),
      resourceKind(resource),
      resourceCatalog(resource),
      installedLabel(resource, screen),
    ],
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
    {
      title,
      count: rows.length,
      columns: tableColumns(rows.map(({ props }) => props.resource)),
      headings: tableHeadings,
      pointer: wheel,
    },
    createElement(
      Box,
      { ref: viewport, ...(bounded ? measuredRows : listedRows) },
      rows.length
        ? rows.slice(first, first + capacity)
        : createElement(TableNote, null, 'No matching catalog resources.'),
    ),
  );
}

// The actions of the details move under the filters while the details are hidden.
function CatalogToolbar({ onBack, actions }) {
  if (!onBack) return null;
  const row = { row: true, controls: 'toolbar', flush: true };
  return createElement(
    Box,
    { flexDirection: 'column' },
    createElement(DashboardBox, row, createElement(Action, { label: 'Back to Catalog', onActivate: onBack })),
    actions.length ? createElement(DashboardBox, row, actions) : null,
  );
}

function CatalogWorkspace({ props, rows, resource, bounded, onScroll }) {
  const detailed = props.operations && props.showDetails !== false;
  return createElement(
    Workspace,
    { inventory: true, joined: true, bounded },
    createElement(CatalogTable, { title: props.title, rows, onScroll }),
    detailed
      ? createElement(CatalogDetails, {
          ...props,
          resource,
          // The details scroll back to the top when the selection changes.
          scrollKey: rows.find((row) => row.props.selected)?.key,
        })
      : null,
  );
}

function shortcutGroups(resource) {
  const [install, revisions, preview] = resource
    ? [resource.offers ? 'ENTER install plugin' : 'ENTER install', 'V revisions', 'P preview/audit']
    : [];
  return {
    Actions: [install, revisions, preview],
    Filters: ['F filter', 'C catalog', 'K kind', 'L license', 'T tag', 'S status', 'O sort'],
    Display: ['? guide', 'D details'],
    Navigation: ['I Catalog', 'M Marketplace', 'Esc back', '↑↓ navigate', 'Q quit'],
  };
}

// The rows above the list, as a dialog counts them, with those of the actions while the details are hidden.
function DashboardChrome({ resource, actions }) {
  usePageTopChange(actions.length ? 18 : 15);
  return createElement(PageShortcuts, { groups: shortcutGroups(resource) });
}

function catalogLayout(props, { controls, rows, resource, bounded, onScroll, menu }) {
  const actions = props.showDetails === false ? resourceActions(resource, props) : [];
  return createElement(
    DashboardBox,
    { inventory: true },
    props.inventory ? addSummary(props.inventory) : null,
    controls,
    createElement(CatalogToolbar, { onBack: props.onBack, actions }),
    createElement(CatalogWorkspace, { props, rows: rows.current, resource, bounded, onScroll }),
    createElement(ActionStop),
    createElement(ListStop, { id: props.listId }),
    props.operations ? createElement(DashboardChrome, { resource, actions }) : null,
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
  const { search, clearSearch } = useContext(CatalogView);
  return createElement(Field, { label: 'Search', value, onChange: search, onClear: clearSearch });
}

function CatalogFacet({ label, value }) {
  const { active, openMenu } = useContext(CatalogView);
  const focusId = useId();
  const facet = facetByLabel[label];
  const shown = value || `All ${facet.values}`;
  return createElement(FacetControl, {
    active,
    label,
    value: shown,
    arrow: true,
    width: controlWidth(label, shown),
    focusId,
    onActivate: active ? (anchor) => openMenu(facet, anchor, focusId) : undefined,
  });
}

function CatalogSort({ value, options }) {
  const { active, cycleSort } = useContext(CatalogView);
  const { columns } = useTerminalSize();
  const focusId = useId();
  const shown = options.find((choice) => choice.value === value)?.label ?? 'Default';
  return createElement(FacetControl, {
    active,
    label: 'Sort by',
    value: shown,
    width: sortWidth(shown, columns, false),
    focusId,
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
  const search = (filter) => {
    selected.current = firstRow;
    patch({ filter });
    props.onFilterChange?.(filter);
  };
  const clearSearch = () => {
    search('');
    patch({ license: '' });
    props.onLicenseFilterChange?.('');
  };
  return { search, clearSearch };
}

// As in the legacy TUI, the arrows move the list whichever control has the focus, except from an open menu. A focused
// control owns Enter, except the tabs, which have no use for it: the list must not open the selected resource as well.
function pressCatalogKey(input, key, { owned, searching, controlFocused }, screen) {
  const step = arrowStep(key);
  if (step) return searching || !owned ? screen.actions.move(step) : undefined;
  const taken = owned || key.ctrl || (key.return && controlFocused);
  if (!taken) handleCatalogInput(input, key, screen);
}

function useCatalogKeys(props, menu, screen) {
  const controlFocused = useControlFocused();
  const { activeId } = useFocusManager();
  const owners = useKeyboardOwners();
  const searching = useSearching();
  useInput(
    (input, key) => {
      if (menu.input) return handleMenuInput(input, key, menu.input);
      const focus = {
        owned: Boolean(owners?.size),
        searching: searching(),
        controlFocused: controlFocused() && activeId !== tabsFocus,
      };
      pressCatalogKey(input, key, focus, screen);
    },
    { isActive: props.active ?? true },
  );
}

function CatalogListScreen(props) {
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
  useCatalogKeys(props, menu, { view, values, choose, props, rows, selected, actions: { cycleSort, move } });
  const screen = {
    screen: props,
    active,
    rows,
    selected,
    setSelected: setSelectedResource,
    ...search,
    cycleSort,
    openMenu: menu.open,
    menu: menu.element,
  };
  const list = createElement(CatalogList, {
    ...props,
    // As in the legacy TUI, a license hides the plugins.
    pluginGroups: view.license ? [] : props.pluginGroups,
    arrange: arrangeRows,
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
  });
  return createElement(CatalogView.Provider, { value: screen }, list);
}

function CatalogScreen(props) {
  // Outlives the list, which a review started from this screen replaces.
  const [memory] = useState(() => props.memory ?? {});
  const listId = useId();
  const [installationRequest, setInstallationRequest] = useState();
  const fallbackLifecycle = useMemo(
    () => (props.source ? createStandaloneInstallations({ source: props.source }) : undefined),
    [props.source],
  );
  const installationLifecycle = props.installationLifecycle ?? fallbackLifecycle;
  const resources = useMemo(() => labelCandidates(props.resources, props.catalogs), [props.resources, props.catalogs]);
  const operations = props.operations && {
    ...props.operations,
    previewSource: (resource) => props.operations.previewSource(unlabelled(resource)),
    browseHistory: (resource) => props.operations.browseHistory(unlabelled(resource)),
  };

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
    resources,
    operations,
    memory,
    listId,
    onInstall: (resource) => installCatalogResource(unlabelled(resource)),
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
