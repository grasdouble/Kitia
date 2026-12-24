import { catalogInstalledCountStatus } from '@grasdouble/kitia-react-ui/catalog-management';
import { Box, Text, useFocus, useInput } from 'ink';
import { createElement as h, useEffect, useId, useState } from 'react';

import { FacetControl } from '../catalogs/facet-menu.js';
import { InventorySummary, SectionTitle } from '../dashboard/chrome.js';
import { useKeyboardOwners } from '../dashboard/ownership.js';
import { usePointer } from '../dashboard/pointer.js';
import {
  Action,
  Box as DashboardBox,
  DashboardOverlay,
  Field,
  safeText,
  useBlockNavigation,
  useDashboardActive,
} from '../dashboard/primitives.js';
import { DASHBOARD_THEME } from '../dashboard/theme.js';
import { DetailsPane, ResourceList, TableColumns, Workspace, wrappedIndex } from '../dashboard/workspace.js';
import {
  CatalogDialog,
  dialogInput,
  presetDialog,
  refreshAllCatalogs,
  refreshCatalog,
  removeDialog,
} from './dialogs.js';
import { exportDialog, importDialog } from './transfer.js';
import { addWizard, editWizard } from './wizard.js';

const { semantic } = DASHBOARD_THEME;

const sorts = ['Default', 'Name', 'Status', 'Resources', 'Installed'];
const statusLabels = {
  checking: 'CHECKING',
  current: 'UP TO DATE',
  outdated: 'OUTDATED',
  unknown: 'UNKNOWN',
  unavailable: 'UNAVAILABLE',
};
const dreams = ['z', 'z', 'Z', 'z'];
const columnWidths = ['15%', '15%', '22%'];

const statusOf = ({ unavailable, freshness }) => (unavailable ? 'unavailable' : (freshness ?? 'unknown'));
const resourcesOf = ({ resourceCount, resources }) => resourceCount ?? resources ?? 0;
const installedOf = ({ installedCount, installed }) => installedCount ?? installed ?? 0;

const comparisons = {
  Name: () => 0,
  Status: (a, b) => statusOf(a).localeCompare(statusOf(b)),
  Resources: (a, b) => resourcesOf(b) - resourcesOf(a),
  Installed: (a, b) => installedOf(b) - installedOf(a),
};

// The default order is the one the catalogs were added in.
function visibleCatalogs(catalogs, { query, sort }) {
  const wanted = query.toLocaleLowerCase();
  const found = catalogs.filter(({ name, url }) => `${name} ${url}`.toLocaleLowerCase().includes(wanted));
  const compare = comparisons[sort];
  return compare ? found.sort((a, b) => compare(a, b) || a.name.localeCompare(b.name)) : found;
}

// The installed count of a catalog, which says so when a scope could not be read.
function installedText(catalog, unavailable, partial) {
  const status = catalogInstalledCountStatus(catalog);
  if (status === 'unavailable') return unavailable;
  return status === 'partial' ? partial(installedOf(catalog)) : String(installedOf(catalog));
}

function useAnimationFrame(animate) {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (!animate) return;
    const timer = setInterval(() => setFrame((value) => value + 1), 450);
    return () => clearInterval(timer);
  }, [animate]);
  return frame;
}

function sleepingCat(frame) {
  const phase = frame % dreams.length;
  return `(-.-) ${' '.repeat(phase)}${dreams[phase]}`;
}

function cells(name, ...values) {
  return [{ value: name }, ...values.map((value, index) => ({ value, width: columnWidths[index] }))];
}

function CatalogRow({ catalog, selected, frame, onActivate }) {
  const active = useDashboardActive();
  const pointer = usePointer(active, onActivate);
  const status = statusOf(catalog);
  return h(TableColumns, {
    pointer,
    selected,
    tone: semantic.catalogFreshness[status],
    cells: cells(
      `${selected ? '›' : ' '} ${catalog.name}`,
      String(resourcesOf(catalog)),
      installedText(catalog, '—', (count) => `${count} partial`),
      status === 'checking' ? sleepingCat(frame) : statusLabels[status],
    ),
  });
}

function detailField(label, value, color = semantic.muted) {
  return h(
    Box,
    { key: label, flexDirection: 'column', marginTop: 1 },
    h(Text, { bold: true }, label),
    h(Text, { color }, safeText(value)),
  );
}

function catalogDetails(catalog) {
  const status = statusOf(catalog);
  return [
    h(Text, { key: 'kind', color: semantic.panel }, 'catalog'),
    h(Box, { key: 'name', marginTop: 1 }, h(Text, { bold: true }, safeText(catalog.name))),
    detailField('REPOSITORY', catalog.url),
    detailField('FRESHNESS', statusLabels[status], semantic.catalogFreshness[status]),
    catalog.error ? h(Text, { key: 'reason', color: semantic.muted }, safeText(catalog.error)) : null,
    detailField('RESOURCES', String(resourcesOf(catalog))),
    detailField(
      'INSTALLED',
      installedText(catalog, 'Unavailable', (count) => `${count} (partial)`),
    ),
  ];
}

// What the buttons and keys of the screen do. `selected` is the catalog they act on, when the list shows it.
function screenCommands(context, { selected, index, patch, showDetails }) {
  const { props, catalogs, set } = context;
  const open = (dialog) => () => set(dialog);
  const onSelected = (run) => selected && (() => run(selected));
  return {
    back: props.onBack,
    details: () => patch({ showDetails: !showDetails }),
    add: open(addWizard()),
    presets: open(presetDialog()),
    importing: open(importDialog()),
    exporting: open(exportDialog()),
    refreshAll: catalogs.length ? () => refreshAllCatalogs(context) : undefined,
    remove: catalogs.length ? open(removeDialog(index)) : undefined,
    edit: onSelected((catalog) => set(editWizard(catalog))),
    refresh: onSelected((catalog) => refreshCatalog(catalog, context)),
  };
}

const commandKeys = {
  a: 'add',
  A: 'add',
  p: 'presets',
  P: 'presets',
  e: 'edit',
  E: 'edit',
  r: 'refresh',
  R: 'refreshAll',
  I: 'importing',
  x: 'exporting',
  X: 'exporting',
  d: 'details',
  D: 'details',
};

function commandFor(input, key) {
  if (key.escape) return 'back';
  if (key.delete || key.backspace) return 'remove';
  return Object.hasOwn(commandKeys, input) ? commandKeys[input] : undefined;
}

function cardActions({ edit, refresh, remove }) {
  return h(
    DashboardBox,
    { row: true, controls: 'details' },
    h(Action, { label: 'Edit', onActivate: edit }),
    h(Action, { label: 'Refresh', tone: semantic.primary, onActivate: refresh }),
    h(Action, { label: 'Remove', tone: semantic.danger, onActivate: remove }),
  );
}

function toolbar({ back, add, presets, refreshAll, importing, exporting }) {
  return h(
    DashboardBox,
    { row: true, controls: 'toolbar', flush: true },
    back ? h(Action, { label: 'Back to Catalog', onActivate: back }) : null,
    h(Action, { label: 'Add catalog', tone: semantic.primary, onActivate: add }),
    h(Action, { label: 'Presets', onActivate: presets }),
    h(Action, { label: 'Refresh all', disabled: !refreshAll, onActivate: refreshAll }),
    h(Action, { label: 'Import', onActivate: importing }),
    h(Action, { label: 'Export', onActivate: exporting }),
  );
}

function Sort({ value, active, onChange }) {
  const focusId = useId();
  const next = () => onChange(sorts[(sorts.indexOf(value) + 1) % sorts.length]);
  return h(FacetControl, {
    label: 'Sort by',
    value,
    width: 16,
    focusId,
    active,
    onActivate: active ? next : undefined,
  });
}

function filterRow({ query, sort }, patch, active) {
  return h(
    Box,
    { gap: 1, flexShrink: 0 },
    h(Field, { label: 'Search', value: query, onChange: (value) => patch({ query: value }) }),
    h(Sort, { value: sort, active, onChange: (value) => patch({ sort: value }) }),
  );
}

// The list is a single Tab stop, after the controls and actions.
function ListStop({ id, active }) {
  useFocus({ id, isActive: active });
  return null;
}

const headings = h(TableColumns, { heading: true, cells: cells('  CATALOG', 'RESOURCES', 'INSTALLED', 'STATUS') });

// The query, order, selection and details visibility stay while other pages are visited.
function useCatalogView(memory) {
  const [view, setView] = useState(memory.current);
  const patch = (change) => {
    memory.current = { ...memory.current, ...change };
    setView(memory.current);
  };
  return [view, patch];
}

function catalogList({ catalogs, visible, selected, listId, frame, patch }) {
  return h(
    ResourceList,
    {
      listId,
      title: `CONNECTED CATALOGS ${visible.length}`,
      count: '',
      header: headings,
      empty: 'No user catalogs connected. Connect a source to browse resources.',
      wheelStep: wrappedIndex,
    },
    visible.map((catalog) =>
      h(CatalogRow, {
        key: catalog.id,
        catalog,
        frame,
        selected: catalog === selected,
        onActivate: () => patch({ index: catalogs.indexOf(catalog) }),
      }),
    ),
  );
}

// A search can hide the selected catalog, whose details stay shown; the list then offers no actions on it.
function workspace(model, actions) {
  const { selected, shown } = model;
  return h(
    Workspace,
    { inventory: true, joined: true, bounded: true },
    catalogList(model),
    h(
      DetailsPane,
      { inventory: true, footer: shown ? actions : null, scrollKey: selected?.id, hidden: !shown },
      h(SectionTitle, null, 'DETAILS'),
      // With no match, the pane stays and is empty.
      model.visible.length ? catalogDetails(selected) : null,
    ),
  );
}

export function CatalogScreen(props) {
  const { memory, catalogs = [], inventory } = props;
  const [view, patch] = useCatalogView(memory);
  const [dialog, set] = useState(null);
  const active = useDashboardActive();
  const owners = useKeyboardOwners();
  const listId = useId();
  const visible = visibleCatalogs(catalogs, view);
  const index = Math.max(0, Math.min(view.index, catalogs.length - 1));
  const selected = catalogs[index];
  const listed = visible.includes(selected);
  const frame = useAnimationFrame(catalogs.some((catalog) => statusOf(catalog) === 'checking'));
  const context = { props, catalogs, set };
  const commands = screenCommands(context, {
    selected: listed ? selected : undefined,
    index,
    patch,
    showDetails: view.showDetails,
  });
  useBlockNavigation(Boolean(dialog));
  useInput(
    (input, key) => {
      if (dialog) return dialogInput(dialog, input, key, context);
      // A focused search field owns the keys.
      if (owners?.size || key.ctrl) return;
      commands[commandFor(input, key)]?.();
    },
    { isActive: props.active ?? true },
  );
  const shown = view.showDetails;
  const actions = listed ? cardActions(commands) : null;
  return h(
    DashboardBox,
    { inventory: true },
    inventory ? h(InventorySummary, inventory) : null,
    filterRow(view, patch, active),
    toolbar(commands),
    workspace({ catalogs, visible, selected, listId, frame, patch, shown }, actions),
    shown ? null : actions,
    // Remounted with the actions, so that the list stays the last Tab stop.
    h(ListStop, { key: String(shown), id: listId, active }),
    dialog ? h(DashboardOverlay, null, h(CatalogDialog, { dialog, context })) : null,
  );
}
