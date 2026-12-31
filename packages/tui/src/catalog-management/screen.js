import { catalogInstalledCountStatus } from '@grasdouble/kitia-react-ui/catalog-management';
import { Box, Text, useInput } from 'ink';
import { createElement as h, useId, useState } from 'react';

import { FacetControl } from '../catalogs/facet-menu.js';
import { InventorySummary, PageShortcuts } from '../dashboard/chrome.js';
import { SelectionDetails } from '../dashboard/details.js';
import { isAltKey, usePastedText } from '../dashboard/dialog-keys.js';
import { useAnimationFrame } from '../dashboard/dialog.js';
import { ActionStop, ListStop } from '../dashboard/focus.js';
import { sortWidth } from '../dashboard/layout.js';
import { isUnseen, useKeyboardOwners } from '../dashboard/ownership.js';
import {
  Action,
  Box as DashboardBox,
  DashboardOverlay,
  Field,
  useBlockNavigation,
  useDashboardActive,
  usePresented,
} from '../dashboard/primitives.js';
import { useTerminalSize } from '../dashboard/size-gate.js';
import { DASHBOARD_THEME } from '../dashboard/theme.js';
import { DetailsPane, markerColumn, ResourceList, TableRow, Workspace, wrappedIndex } from '../dashboard/workspace.js';
import {
  CatalogDialog,
  dialogInput,
  dialogPaste,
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
};
const dreams = ['z', 'z', 'Z', 'z'];
const headings = ['', 'CATALOG', 'RESOURCES', 'INSTALLED', 'STATUS'];
const tableColumns = [
  markerColumn,
  { content: 18, min: 10, grow: 1 },
  { content: 9, min: 7, grow: 1 },
  { content: 9, min: 7, grow: 1 },
  { content: 10, min: 7, grow: 1 },
];

// As in the legacy TUI, a catalog that cannot be reached has an unknown status.
const statusOf = ({ freshness = 'unknown' }) => (Object.hasOwn(statusLabels, freshness) ? freshness : 'unknown');
const resourcesOf = ({ resourceCount, resources }) => resourceCount ?? resources ?? 0;
const installedOf = ({ installedCount, installed }) => installedCount ?? installed ?? 0;

const comparisons = {
  Name: () => 0,
  Status: (a, b) => statusOf(a).localeCompare(statusOf(b)),
  Resources: (a, b) => resourcesOf(b) - resourcesOf(a),
  Installed: (a, b) => installedOf(b) - installedOf(a),
};

const matches = ({ name, url }, query) => `${name} ${url}`.toLocaleLowerCase().includes(query.toLocaleLowerCase());

// The default order is the one the catalogs were added in.
function visibleCatalogs(catalogs, { query, sort }) {
  const found = catalogs.filter((catalog) => matches(catalog, query));
  const compare = comparisons[sort];
  return compare ? found.sort((a, b) => compare(a, b) || a.name.localeCompare(b.name)) : found;
}

// The installed count of a catalog, which says so when a scope could not be read.
function installedText(catalog, unavailable, partial) {
  const status = catalogInstalledCountStatus(catalog);
  if (status === 'unavailable') return unavailable;
  return status === 'partial' ? partial(installedOf(catalog)) : String(installedOf(catalog));
}

function sleepingCat(frame) {
  const phase = frame % dreams.length;
  return `(-.-) ${' '.repeat(phase)}${dreams[phase]}`;
}

function CatalogRow({ catalog, selected, frame, onActivate }) {
  const status = statusOf(catalog);
  const presented = usePresented();
  return h(TableRow, {
    onActivate,
    selected,
    tone: presented ? semantic.warning : semantic.catalogFreshness[status],
    values: [
      catalog.name,
      String(resourcesOf(catalog)),
      installedText(catalog, '—', (count) => `${count} partial`),
      status === 'checking' ? sleepingCat(frame) : statusLabels[status],
    ],
  });
}

function catalogDetails(catalog) {
  const status = statusOf(catalog);
  return h(SelectionDetails, {
    kind: 'catalog',
    kindColor: semantic.panel,
    name: catalog.name,
    description: '',
    fields: [
      { label: 'REPOSITORY', value: catalog.url },
      { label: 'FRESHNESS', value: statusLabels[status], color: semantic.catalogFreshness[status] },
      { label: 'RESOURCES', value: String(resourcesOf(catalog)) },
      { label: 'INSTALLED', value: installedText(catalog, 'Unavailable', (count) => `${count} (partial)`) },
    ],
  });
}

// What the buttons and keys of the screen do. `selected` is the catalog they act on, when the list shows it.
function screenCommands(context, { selected, index }) {
  const { props, catalogs, set } = context;
  const open = (dialog) => () => set(dialog);
  const onSelected = (run) => selected && (() => run(selected));
  return {
    back: props.onBack,
    details: () => context.props.toggleDetails?.(),
    add: open(addWizard()),
    presets: open(presetDialog()),
    importing: open(importDialog()),
    exporting: open(exportDialog()),
    refreshAll: catalogs.length ? () => refreshAllCatalogs(context) : undefined,
    remove: selected ? open(removeDialog(index)) : undefined,
    edit: onSelected((catalog) => set(editWizard(catalog))),
    refresh: onSelected((catalog) => refreshCatalog(catalog, context)),
  };
}

const commandKeys = { a: 'add', p: 'presets', e: 'edit', r: 'refresh', x: 'exporting', d: 'details' };
// The other letters work with Shift or Caps Lock too.
const capitalKeys = { R: 'refreshAll', I: 'importing' };

function commandFor(input, key) {
  if (key.escape) return 'back';
  if (key.delete) return 'remove';
  return capitalKeys[input] ?? commandKeys[input.toLocaleLowerCase()];
}

function cardActions({ edit, refresh, remove }) {
  return h(
    DashboardBox,
    { controls: 'details', together: 3 },
    h(Action, { label: 'Edit', onActivate: edit }),
    h(Action, { label: 'Refresh', tone: 'primary', onActivate: refresh }),
    h(Action, { label: 'Remove', tone: 'danger', onActivate: remove }),
  );
}

function toolbar({ back, add, presets, refreshAll, importing, exporting }) {
  return h(
    DashboardBox,
    { row: true, controls: 'toolbar', flush: true, gap: 1 },
    back ? h(Action, { label: 'Back to Catalog', onActivate: back }) : null,
    h(Action, { label: 'Add catalog', tone: 'primary', onActivate: add }),
    h(Action, { label: 'Presets', onActivate: presets }),
    refreshAll ? h(Action, { label: 'Refresh all', onActivate: refreshAll }) : null,
    h(Action, { label: 'Import', onActivate: importing }),
    h(Action, { label: 'Export', onActivate: exporting }),
  );
}

function Sort({ value, active, onChange }) {
  const focusId = useId();
  const { columns } = useTerminalSize();
  const next = () => onChange(sorts[(sorts.indexOf(value) + 1) % sorts.length]);
  return h(FacetControl, {
    label: 'Sort by',
    value,
    width: sortWidth(value, columns, true),
    focusId,
    active,
    onActivate: active ? next : undefined,
  });
}

// Another search starts from its first match.
function filterRow({ query, sort }, patch, { catalogs, active }) {
  const search = (value) =>
    patch({
      query: value,
      index: Math.max(
        0,
        catalogs.findIndex((catalog) => matches(catalog, value)),
      ),
    });
  return h(
    Box,
    { gap: 1, flexShrink: 0 },
    h(Field, { label: 'Search', value: query, onChange: search }),
    h(Sort, { value: sort, active, onChange: (value) => patch({ sort: value }) }),
  );
}

// The query, order and selection stay while other pages are visited.
function useCatalogView(memory) {
  const [view, setView] = useState(memory.current);
  const patch = (change) => {
    memory.current = { ...memory.current, ...change };
    setView(memory.current);
  };
  return [view, patch];
}

function catalogList({ catalogs, visible, selected, frame, patch }) {
  return h(
    ResourceList,
    {
      title: `CONNECTED CATALOGS ${visible.length}`,
      count: '',
      columns: tableColumns,
      headings,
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

// Without a match there are no details.
function workspace(model, actions) {
  const { selected, shown } = model;
  return h(
    Workspace,
    { inventory: true, joined: true, bounded: true },
    catalogList(model),
    selected &&
      h(
        DetailsPane,
        {
          inventory: true,
          keepPages: true,
          footer: shown ? actions : null,
          footerGap: true,
          scrollKey: selected.id,
          hidden: !shown,
        },
        catalogDetails(selected),
      ),
  );
}

function shortcutGroups({ edit, refresh, remove }) {
  return {
    Actions: [
      'A add',
      'P presets',
      edit && 'E edit',
      refresh && 'R refresh',
      refresh && 'Shift+R refresh all',
      remove && 'Delete remove',
      'Shift+I import',
      'X export',
    ],
    Filters: ['F filter', 'Tab focus controls'],
    Display: ['? guide', 'D details'],
    Navigation: ['I Catalog', 'M Marketplace', '↑↓ navigate', 'Esc back', 'Q quit'],
  };
}

export function CatalogScreen(props) {
  const { memory, catalogs = [], inventory } = props;
  const [view, patch] = useCatalogView(memory);
  const [dialog, set] = useState(null);
  const active = useDashboardActive();
  const owners = useKeyboardOwners();
  const listId = useId();
  const visible = visibleCatalogs(catalogs, view);
  const chosen = catalogs[Math.min(view.index, catalogs.length - 1)];
  const selected = visible.includes(chosen) ? chosen : visible[0];
  const frame = useAnimationFrame(catalogs.some((catalog) => statusOf(catalog) === 'checking'));
  const context = { props, catalogs, set };
  const commands = screenCommands(context, {
    selected,
    index: catalogs.indexOf(selected),
  });
  useBlockNavigation(Boolean(dialog));
  useInput(
    (input, key) => {
      if (dialog) return isUnseen(owners) && !key.escape ? undefined : dialogInput(dialog, input, key, context);
      // A focused search field owns the keys.
      if (owners?.size || key.ctrl || isAltKey(key)) return;
      commands[commandFor(input, key)]?.();
    },
    { isActive: props.active ?? true },
  );
  usePastedText((text) => dialog && dialogPaste(dialog, text, context), { isActive: props.active ?? true });
  const shown = props.showDetails !== false;
  const actions = selected ? cardActions(commands) : null;
  return h(
    DashboardBox,
    { inventory: true },
    inventory ? h(InventorySummary, inventory) : null,
    filterRow(view, patch, { catalogs, active }),
    toolbar(commands),
    workspace({ catalogs, visible, selected, frame, patch, shown }, actions),
    shown ? null : actions,
    h(Box, { height: 2, flexShrink: 0 }),
    h(PageShortcuts, { groups: shortcutGroups(commands), steady: true }),
    h(ActionStop),
    h(ListStop, { id: listId }),
    dialog ? h(DashboardOverlay, null, h(CatalogDialog, { dialog, context })) : null,
  );
}
