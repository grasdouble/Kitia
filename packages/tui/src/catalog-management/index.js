import { CATALOG_PRESETS } from '@grasdouble/kitia-application/catalog-management';
import { copyTextToClipboard } from '@grasdouble/kitia-node-adapters/clipboard';
import {
  CATALOG_SORT_OPTIONS,
  catalogInstalledCountStatus,
  createCatalogManager,
} from '@grasdouble/kitia-react-ui/catalog-management';
import { Box, Text, useInput } from 'ink';
import { Children, cloneElement, createElement, useRef, useState } from 'react';

import { ScreenPanel, SectionTitle, useSpaciousDashboard } from '../dashboard/chrome.js';
import { usePointer } from '../dashboard/pointer.js';
import { Action, DashboardOverlay, useBlockNavigation } from '../dashboard/primitives.js';
import { DASHBOARD_THEME } from '../dashboard/theme.js';

function PointerAction({ label, onAction, dimColor }) {
  const hit = usePointer(true, onAction);
  return createElement(Box, { ref: hit, alignSelf: 'flex-start' }, createElement(Text, { dimColor }, label));
}

function presetsFor(props) {
  return props.presets?.length ? props.presets : CATALOG_PRESETS;
}

function changeFilter(input, key, value, props, setValue, setEditing) {
  if (key.escape || key.return) return setEditing(false);
  if (!input && !key.backspace) return;
  const next = key.backspace ? value.slice(0, -1) : value + input;
  setValue(next);
  props.onQueryChange?.(next);
}

function catalogDraft() {
  return {
    kind: 'setup',
    step: 'name',
    id: '',
    originalId: null,
    name: '',
    url: '',
    setup: 'basic',
    skill: '',
    agent: '',
    instruction: '',
    message: '',
  };
}

function editText(value, input, key) {
  if (key.backspace || key.delete) return value.slice(0, -1);
  return input && !key.ctrl && !key.meta ? value + input : value;
}

function selectedRow(rows) {
  return rows.current.find((item) => item.props.selected);
}

function activateRowAction(input, row) {
  if (!row || !['e', 'd', 'r'].includes(input)) return false;
  row.props.actions[['e', 'd', 'r'].indexOf(input)]?.onAction();
  return true;
}

function activateSelection(input, rows) {
  const row = rows.current[Number(input) - 1] ?? selectedRow(rows);
  if (activateRowAction(input, row)) return;
  if (row && Number.isInteger(Number(input)) && Number(input) > 0) row.props.onSelect();
}

function toggleSort(value) {
  return CATALOG_SORT_OPTIONS[(CATALOG_SORT_OPTIONS.indexOf(value) + 1) % CATALOG_SORT_OPTIONS.length];
}

const screenActions = new Map([
  ['f', (_props, setEditing) => setEditing(true)],

  ['s', (_props, _setEditing, setSort) => setSort(toggleSort)],
  ['a', (_props, _setEditing, _setSort, setDialog) => setDialog(catalogDraft())],
  ['p', (_props, _setEditing, _setSort, setDialog) => setDialog({ kind: 'preset', index: 0, message: '' })],
  ['I', (_props, _setEditing, _setSort, setDialog) => setDialog({ kind: 'import', content: '', message: '' })],
  ['x', (_props, _setEditing, _setSort, setDialog) => setDialog({ kind: 'export' })],
  ['R', (props) => props.onRefreshAll?.()],
]);

function activate(input, rows, props, setEditing, setSort, setDialog) {
  if (input === 'Delete') return setDialog({ kind: 'remove', index: 0 });
  const action = screenActions.get(input);
  if (action) return action(props, setEditing, setSort, setDialog);
  if (input === 'r' && !rows.current[Number(input) - 1] && !selectedRow(rows)) return props.onRefreshAll?.();
  activateSelection(input, rows);
}

function actionShortcut(label) {
  return {
    'Add catalog': 'A',
    'Add from preset': 'P',
    'Import configuration': 'Shift-I',
    'Export configuration': 'X',
    'Refresh all catalogs': 'Shift-R',
  }[label];
}

function mappingPaths(value) {
  const paths = value
    .split(',')
    .map((path) => path.trim())
    .filter(Boolean);
  return paths.length > 1 ? paths : (paths[0] ?? '');
}

function customDefinition(draft) {
  const slug = draft.name
    .trim()
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-|-$/gu, '');
  return {
    id: draft.id || slug,
    name: draft.name.trim(),
    url: draft.url.trim(),
    setup: draft.setup,
    ...(draft.setup === 'custom'
      ? {
          mappings: {
            skill: mappingPaths(draft.skill),
            agent: mappingPaths(draft.agent),
            instruction: mappingPaths(draft.instruction),
          },
        }
      : {}),
  };
}

function nextDraft(draft) {
  const steps =
    draft.setup === 'custom' ? ['name', 'url', 'setup', 'skill', 'agent', 'instruction'] : ['name', 'url', 'setup'];
  const index = steps.indexOf(draft.step);
  return index === steps.length - 1 ? null : { ...draft, step: steps[index + 1], message: '' };
}

function submitSetup(draft, props, setDialog) {
  const definition = customDefinition(draft);
  if (
    !definition.name ||
    !definition.url ||
    (draft.setup === 'custom' && !draft.skill.trim() && !draft.agent.trim() && !draft.instruction.trim())
  ) {
    setDialog({ ...draft, message: 'Enter a name, repository URL, and at least one Custom mapping.' });
    return;
  }
  const save = draft.originalId ? props.onEdit?.(draft.originalId, definition) : props.onAdd?.(definition);
  Promise.resolve(save).then(
    () =>
      setDialog({ kind: 'result', message: `Catalog ${definition.name} ${draft.originalId ? 'updated' : 'added'}.` }),
    (error) => setDialog({ ...draft, message: error instanceof Error ? error.message : 'Catalog could not be saved.' }),
  );
}

function advanceSetup(dialog, props, setDialog) {
  if (dialog.step === 'setup' && dialog.setup === 'basic') return submitSetup(dialog, props, setDialog);
  const next = nextDraft(dialog);
  return next ? setDialog(next) : submitSetup(dialog, props, setDialog);
}

function changeSetupMode(input, dialog, setDialog) {
  const mode = input.toLocaleLowerCase();
  if (mode === 'c' || mode === 'b') setDialog({ ...dialog, setup: mode === 'c' ? 'custom' : 'basic' });
}

function runSetupDialog(input, key, dialog, props, setDialog) {
  if (key.return) return advanceSetup(dialog, props, setDialog);
  if (dialog.step === 'setup') return changeSetupMode(input, dialog, setDialog);
  setDialog({ ...dialog, [dialog.step]: editText(dialog[dialog.step], input, key), message: '' });
}

function closeResult(_input, key, _dialog, _props, setDialog) {
  if (key.return) setDialog(null);
}

const dialogHandlers = new Map([
  ['preset', runPresetDialog],
  ['import', runImport],
  ['import-review', runImportReview],
  ['result', closeResult],
]);

function handleDialogEscape(key, dialog, setDialog) {
  if (!key.escape) return false;
  setDialog(dialog.kind === 'remove-confirm' ? { kind: 'remove', index: dialog.index } : null);
  return true;
}

function nextCatalogIndex(dialog, key, count) {
  return (dialog.index + (key.downArrow ? 1 : count - 1)) % count;
}

function handleRemoveDialog(key, dialog, props, setDialog) {
  if (dialog.kind !== 'remove') return false;
  if (key.upArrow || key.downArrow) {
    const count = props.catalogs?.length ?? 0;
    if (count) setDialog({ ...dialog, index: nextCatalogIndex(dialog, key, count) });
    return true;
  }
  if (key.return) {
    const catalog = props.catalogs?.[dialog.index];
    if (catalog) setDialog({ kind: 'remove-confirm', catalog, index: dialog.index });
    return true;
  }
  return false;
}

function handleRemoveConfirmation(input, key, dialog, props, setDialog) {
  if (dialog.kind !== 'remove-confirm') return false;
  if (key.return || input.toLocaleLowerCase() === 'y') {
    if (!props.onRemove) {
      setDialog({ ...dialog, message: 'Catalog removal is unavailable.' });
      return true;
    }
    Promise.resolve(props.onRemove(dialog.catalog.id)).then(
      () => setDialog({ kind: 'result', message: `Catalog ${dialog.catalog.name} removed.` }),
      (error) =>
        setDialog({ ...dialog, message: error instanceof Error ? error.message : 'Catalog could not be removed.' }),
    );
    return true;
  }
  if (input.toLocaleLowerCase() === 'n') {
    setDialog({ kind: 'remove', index: dialog.index });
    return true;
  }
  return false;
}

function runDialog(input, key, dialog, props, setDialog) {
  if (handleDialogEscape(key, dialog, setDialog)) return;
  if (handleRemoveDialog(key, dialog, props, setDialog)) return;
  if (handleRemoveConfirmation(input, key, dialog, props, setDialog)) return;
  if (dialog.kind === 'export' && key.return) return exportConfiguration(props, setDialog);
  const handler = dialogHandlers.get(dialog.kind) ?? runSetupDialog;
  return handler(input, key, dialog, props, setDialog);
}

function normalizedUrl(url) {
  return String(url ?? '')
    .trim()
    .toLocaleLowerCase()
    .replace(/\/+$/u, '')
    .replace(/\.git$/u, '');
}

function hasConflict(candidate, catalogs) {
  return catalogs.some(
    (catalog) =>
      catalog.id === candidate.id ||
      catalog.name.trim().toLocaleLowerCase() ===
        String(candidate.name ?? '')
          .trim()
          .toLocaleLowerCase() ||
      normalizedUrl(catalog.url) === normalizedUrl(candidate.url),
  );
}

function parseConfiguration(text) {
  const configuration = JSON.parse(text);
  if (configuration.version !== 1 || !Array.isArray(configuration.catalogs) || !configuration.catalogs.length) {
    throw new Error('Configuration must include version 1 and a non-empty catalogs array.');
  }
  return configuration;
}

function reviewConfiguration(dialog, props, setDialog) {
  try {
    const configuration = parseConfiguration(dialog.content);
    const selected = configuration.catalogs.map((catalog) => !hasConflict(catalog, props.catalogs ?? []));
    setDialog({ kind: 'import-review', configuration, selected, index: 0, message: '' });
  } catch (error) {
    setDialog({
      ...dialog,
      message: error instanceof Error ? error.message : 'Invalid catalog configuration.',
    });
  }
}

function isSaveShortcut(input, key) {
  return key.ctrl && input.toLocaleLowerCase() === 's';
}

function runImport(input, key, dialog, props, setDialog) {
  if (isSaveShortcut(input, key)) return reviewConfiguration(dialog, props, setDialog);
  setDialog({ ...dialog, content: editText(dialog.content, input, key), message: '' });
}

function importOutcome(result, selectedCount) {
  const imported = Array.isArray(result?.imported) ? result.imported.length : selectedCount;
  const ignored = Array.isArray(result?.conflicts) ? result.conflicts.length : 0;
  return `Imported ${imported}, ignored ${ignored}.`;
}

function submitImport(dialog, props, setDialog) {
  const catalogs = dialog.configuration.catalogs.filter((_, index) => dialog.selected[index]);
  Promise.resolve(props.onImportConfiguration?.({ ...dialog.configuration, catalogs })).then(
    (result) => setDialog({ kind: 'result', message: importOutcome(result, catalogs.length) }),
    (error) => setDialog({ ...dialog, message: error instanceof Error ? error.message : 'Catalog import failed.' }),
  );
}

function moveImportSelection(key, dialog, setDialog) {
  const index = (dialog.index + (key.downArrow ? 1 : dialog.selected.length - 1)) % dialog.selected.length;
  setDialog({ ...dialog, index });
}

function toggleImportSelection(dialog, props, setDialog) {
  const catalog = dialog.configuration.catalogs[dialog.index];
  if (hasConflict(catalog, props.catalogs ?? [])) return;
  const selected = [...dialog.selected];
  selected[dialog.index] = !selected[dialog.index];
  setDialog({ ...dialog, selected });
}

function runImportReview(input, key, dialog, props, setDialog) {
  if (isSaveShortcut(input, key)) return submitImport(dialog, props, setDialog);
  if (key.upArrow || key.downArrow) return moveImportSelection(key, dialog, setDialog);
  if (input === ' ') toggleImportSelection(dialog, props, setDialog);
}

function finishExport(configuration, props, setDialog) {
  const text = `${JSON.stringify(configuration, null, 2)}\n`;
  const copy = props.onCopyConfiguration ?? copyTextToClipboard;
  Promise.resolve(copy(text)).then(
    () => setDialog({ kind: 'result', message: `Configuration copied to clipboard.\n${text}` }),
    (error) =>
      setDialog({
        kind: 'result',
        message: `${error instanceof Error ? error.message : 'Clipboard unavailable.'}\n${text}`,
      }),
  );
}

function exportConfiguration(props, setDialog) {
  Promise.resolve(props.onExportConfiguration?.()).then(
    (configuration) => finishExport(configuration, props, setDialog),
    (error) =>
      setDialog({ kind: 'result', message: error instanceof Error ? error.message : 'Could not export catalogs.' }),
  );
}

function mappingText(value) {
  return Array.isArray(value) ? value.join(', ') : String(value ?? '');
}

function editCatalog(idOrCatalog, props, setDialog) {
  const catalog =
    typeof idOrCatalog === 'string' ? props.catalogs?.find((item) => item.id === idOrCatalog) : idOrCatalog;
  if (!catalog) return props.onEdit?.(idOrCatalog);
  const mappings = catalog.mappings ?? {};
  setDialog({
    ...catalogDraft(),
    id: catalog.id,
    originalId: catalog.id,
    name: catalog.name,
    url: catalog.url,
    setup: catalog.setup ?? 'basic',
    skill: mappingText(mappings.skill),
    agent: mappingText(mappings.agent),
    instruction: mappingText(mappings.instruction),
  });
}

function runPresetDialog(input, key, dialog, props, setDialog) {
  const presets = presetsFor(props);
  if (key.upArrow || key.downArrow) {
    const index = (dialog.index + (key.downArrow ? 1 : presets.length - 1)) % presets.length;
    return setDialog({ ...dialog, index });
  }
  if (!key.return) return;
  const preset = presets[dialog.index];
  Promise.resolve(props.onAddPreset?.(preset.id)).then(
    () => setDialog({ kind: 'result', message: `Preset ${preset.name} added.` }),
    (error) => setDialog({ ...dialog, message: error instanceof Error ? error.message : 'Preset could not be added.' }),
  );
}

function renderImportDialog(dialog, _presets, _catalogs, controls) {
  return createElement(
    Box,
    { flexDirection: 'column' },
    createElement(Text, { bold: true }, 'IMPORT CATALOGS'),
    createElement(Text, null, 'Paste the JSON catalog configuration below:'),
    createElement(Text, null, dialog.content),
    createElement(PointerAction, { label: '[Review]', onAction: () => controls.key('s', { ctrl: true }) }),
    dialog.message ? createElement(Text, { color: DASHBOARD_THEME.semantic.danger }, dialog.message) : null,
  );
}

function importChoice(dialog, catalog, index, conflict, controls) {
  const mark = conflict ? '×' : dialog.selected[index] ? '✓' : ' ';
  const label = `${index === dialog.index ? '›' : ' '} ${mark} ${catalog.name ?? catalog.id}${conflict ? ' · Already configured' : ''}`;
  return createElement(PointerAction, {
    key: `${catalog.id}:${index}`,
    label,
    onAction: conflict ? undefined : () => controls.use({ ...dialog, index }, ' ', {}),
  });
}

function renderImportReview(dialog, _presets, catalogs, controls) {
  const choices = dialog.configuration.catalogs.map((catalog, index) =>
    importChoice(dialog, catalog, index, hasConflict(catalog, catalogs), controls),
  );
  return createElement(
    Box,
    { flexDirection: 'column' },
    createElement(Text, { bold: true }, 'REVIEW CATALOGS'),
    createElement(Text, null, 'Space toggles selection · Ctrl-S imports'),
    dialog.message ? createElement(Text, { color: DASHBOARD_THEME.semantic.danger }, dialog.message) : null,
    choices,
    createElement(PointerAction, { label: '[Import selected]', onAction: () => controls.key('s', { ctrl: true }) }),
  );
}

function renderExportDialog(_dialog, _presets, _catalogs, controls) {
  return createElement(
    Box,
    { flexDirection: 'column', gap: 1 },
    createElement(Text, { bold: true }, 'EXPORT CATALOGS'),
    createElement(Text, null, 'Copy the current catalog configuration to the clipboard?'),
    createElement(
      Box,
      { gap: 1 },
      createElement(PointerAction, { label: '[COPY]', onAction: () => controls.key('', { return: true }) }),
      createElement(PointerAction, { label: '[CANCEL]', onAction: () => controls.pick(null) }),
    ),
  );
}

function renderRemoveDialog(dialog, _presets, catalogs, controls) {
  const choices = catalogs.map((catalog, index) =>
    createElement(PointerAction, {
      key: catalog.id,
      label: `${index === dialog.index ? '›' : ' '} ${catalog.name} (${catalog.url})`,
      onAction: () => controls.use({ ...dialog, index }, '', { return: true }),
    }),
  );
  return createElement(
    Box,
    { flexDirection: 'column', gap: 1 },
    createElement(Text, { bold: true }, 'REMOVE CATALOG'),
    createElement(Text, null, 'Choose a catalog to remove:'),
    catalogs.length ? choices : createElement(Text, null, 'No catalogs are connected.'),
    createElement(PointerAction, { label: '[CONTINUE]', onAction: () => controls.key('', { return: true }) }),
  );
}

function renderRemoveConfirmation(dialog, _presets, _catalogs, controls) {
  return createElement(
    Box,
    { flexDirection: 'column', gap: 1 },
    createElement(Text, { bold: true }, 'CONFIRM CATALOG REMOVAL'),
    createElement(Text, null, `Remove catalog ${dialog.catalog.name}?`),
    createElement(Text, null, 'This removes its local definition and index.'),
    createElement(Text, null, 'Already-installed artifacts are not removed.'),
    dialog.message ? createElement(Text, { color: DASHBOARD_THEME.semantic.danger }, dialog.message) : null,
    createElement(
      Box,
      { gap: 1 },
      createElement(PointerAction, {
        label: '[BACK]',
        onAction: () => controls.pick({ kind: 'remove', index: dialog.index }),
      }),
      createElement(PointerAction, { label: '[REMOVE]', onAction: () => controls.key('y', {}) }),
    ),
  );
}

function renderPresetDialog(dialog, presets, _catalogs, controls) {
  const choices = presets.map((preset, index) =>
    createElement(PointerAction, {
      key: preset.id,
      label: `${index === dialog.index ? '›' : ' '} ${preset.name}`,
      onAction: () => controls.pick({ ...dialog, index }),
    }),
  );
  return createElement(
    Box,
    { flexDirection: 'column' },
    createElement(Text, { bold: true }, 'ADD CATALOG PRESET'),
    createElement(Text, null, 'Choose a catalog preset:'),
    choices,
    createElement(PointerAction, {
      label: '[Add selected preset]',
      onAction: () => controls.key('', { return: true }),
    }),
  );
}

function setupTitle(dialog) {
  if (dialog.kind === 'result') return 'CATALOG RESULT';
  return dialog.originalId ? 'EDIT CATALOG' : 'ADD CATALOG';
}

function setupLabel(dialog) {
  return dialog.kind === 'result' ? dialog.message : `${dialog.step}: ${dialog[dialog.step] ?? dialog.setup}`;
}

function renderSetupHint(dialog) {
  if (dialog.kind !== 'setup' || dialog.setup !== 'custom') return null;
  return createElement(Text, { dimColor: true }, 'Enter comma-separated repository-relative paths for each kind.');
}

function renderSetupError(dialog) {
  if (!dialog.message || dialog.kind === 'result') return null;
  return createElement(Text, { color: DASHBOARD_THEME.semantic.danger }, dialog.message);
}

function setupModeControls(dialog, key) {
  if (dialog.step !== 'setup') return null;
  return createElement(
    Box,
    { gap: 1 },
    createElement(PointerAction, { label: '[Basic]', onAction: () => key('b', {}) }),
    createElement(PointerAction, { label: '[Custom]', onAction: () => key('c', {}) }),
  );
}

function renderSetupDialog(dialog, _presets, _catalogs, { key }) {
  return createElement(
    Box,
    { flexDirection: 'column' },
    createElement(Text, { bold: true }, setupTitle(dialog)),
    createElement(
      Text,
      null,
      dialog.kind === 'result'
        ? dialog.message
        : `${dialog.step.toLocaleUpperCase()}: ${dialog[dialog.step] ?? dialog.setup}`,
    ),
    renderSetupHint(dialog),
    renderSetupError(dialog),
    setupModeControls(dialog, key),
    createElement(PointerAction, {
      label: dialog.kind === 'result' ? '[Done]' : '[Continue]',
      onAction: () => key('', { return: true }),
    }),
  );
}

const dialogRenderers = new Map([
  ['export', renderExportDialog],
  ['remove', renderRemoveDialog],
  ['remove-confirm', renderRemoveConfirmation],
  ['import', renderImportDialog],
  ['import-review', renderImportReview],
  ['preset', renderPresetDialog],
  ['result', renderSetupDialog],
  ['setup', renderSetupDialog],
]);

function renderDialog(dialog, props, setDialog) {
  const use = (view, input, key) => runDialog(input, key, view, props, setDialog);
  const controls = { use, key: (input, key) => use(dialog, input, key), pick: setDialog };
  return createElement(
    Box,
    {
      flexDirection: 'column',
      borderStyle: 'round',
      paddingX: 1,
      backgroundColor: 'default',
    },
    dialogRenderers.get(dialog.kind)(dialog, presetsFor(props), props.catalogs ?? [], controls),
    dialog.kind === 'result' || dialog.kind === 'remove-confirm' || dialog.kind === 'export'
      ? null
      : createElement(PointerAction, { label: '[CANCEL]', onAction: () => setDialog(null) }),
  );
}

function catalogResourceCount(catalog) {
  return catalog?.resourceCount ?? catalog?.resources ?? 0;
}

function catalogInstalledCount(catalog) {
  if (!catalog) return '0';
  const status = catalogInstalledCountStatus(catalog);
  if (status === 'unavailable') return '—';
  const total = String(catalog.installedCount ?? catalog.installed ?? 0);
  return status === 'partial' ? `${total} partial` : total;
}

function catalogStatus(catalog) {
  return catalog?.unavailable ? 'UNAVAILABLE' : (catalog?.freshness ?? catalog?.status ?? 'UNKNOWN');
}

function catalogDisplayLabel(row) {
  const catalog = row.props.catalog;
  const name = String(catalog?.name ?? row.props.label)
    .slice(0, 20)
    .padEnd(20);
  const resources = String(catalogResourceCount(catalog)).slice(0, 8).padStart(8);
  const installed = catalogInstalledCount(catalog).padStart(9);
  const status = String(catalogStatus(catalog)).toLocaleUpperCase().slice(0, 11);
  return `${row.props.selected ? '›' : ' '} ${name}  ${resources}  ${installed}  ${status}`;
}

function pointerCatalogOption({ displayLabel, onSelect, actions }, active) {
  return createElement(
    Box,
    { gap: 1, flexWrap: 'wrap' },
    createElement(PointerAction, { label: displayLabel, onAction: active ? onSelect : undefined }),
    actions.map(({ label, onAction }, index) =>
      createElement(PointerAction, {
        key: label,
        label: `[${['E', 'D', 'R'][index]} ${label.toLocaleLowerCase()}]`,
        dimColor: true,
        onAction: active ? onAction : undefined,
      }),
    ),
  );
}

function navigateCatalog(input, key, rows, props, setEditing, setSort, setDialog) {
  if (key.escape) return props.onBack?.();
  if (key.upArrow || key.downArrow) {
    const current = rows.current.findIndex(({ props: row }) => row.selected);
    const next = Math.max(0, Math.min(rows.current.length - 1, current + (key.downArrow ? 1 : -1)));
    return rows.current[next]?.props.onSelect();
  }
  return activate(key.delete ? 'Delete' : input, rows, props, setEditing, setSort, setDialog);
}

function useCatalogViewport(onBack) {
  const spacious = useSpaciousDashboard();
  return spacious && onBack ? { flexGrow: 1, flexShrink: 1 } : null;
}

function CatalogScreen(props) {
  const viewport = useCatalogViewport(props.onBack);
  const [query, setQuery] = useState(props.query ?? '');
  const [sort, setSort] = useState(props.sort ?? 'name');
  const [editing, setEditing] = useState(false);
  const [dialog, setDialog] = useState(null);
  useBlockNavigation(editing || Boolean(dialog));
  const rows = useRef([]);
  useInput(
    (input, key) =>
      editing
        ? changeFilter(input, key, query, props, setQuery, setEditing)
        : dialog
          ? runDialog(input, key, dialog, props, setDialog)
          : navigateCatalog(input, key, rows, props, setEditing, setSort, setDialog),
    { isActive: props.active ?? true },
  );
  const CatalogManager = createCatalogManager({
    Section: ({ children }) => createElement(ScreenPanel, viewport, children),
    Heading: ({ children }) => createElement(SectionTitle, null, viewport ? 'CONNECTED CATALOGS' : children),
    Search: ({ value }) => createElement(Text, null, `Search: ${value} (F to edit)`),
    Sort: ({ value }) => createElement(Text, null, `Sort: ${value} (S to change)`),
    Actions: ({ children }) => createElement(Box, { flexWrap: 'wrap', gap: 1 }, children),
    CatalogLayout: ({ children }) => createElement(Box, { flexDirection: 'row', gap: 1 }, children),
    List: ({ children }) => {
      rows.current = Children.toArray(children);
      return createElement(
        Box,
        { flexDirection: 'column', flexGrow: 1, flexShrink: 1 },
        createElement(Text, { dimColor: true }, 'CATALOG                 RESOURCES  INSTALLED   STATUS'),
        ...rows.current.map((row) => cloneElement(row, { displayLabel: catalogDisplayLabel(row) })),
      );
    },
    Option: (option) => pointerCatalogOption(option, !dialog),
    Details: ({ title, children }) =>
      createElement(
        Box,
        { flexDirection: 'column', width: 31, flexShrink: 0, overflow: 'hidden' },
        createElement(Text, { bold: true }, title.toLocaleUpperCase()),
        children,
      ),
    Detail: ({ label, value }) => createElement(Text, null, `${label}: ${value}`),
    Action: ({ label }) =>
      createElement(PointerAction, {
        label: `${label} (${actionShortcut(label)})`,
        onAction: dialog
          ? undefined
          : () =>
              activate(
                actionShortcut(label).startsWith('Shift-')
                  ? actionShortcut(label).at(-1)
                  : actionShortcut(label).toLowerCase(),
                rows,
                props,
                setEditing,
                setSort,
                setDialog,
              ),
      }),
  });
  return createElement(
    Box,
    { flexDirection: 'column', ...viewport },
    props.onBack ? createElement(Action, { label: 'Back to Catalog', onActivate: props.onBack }) : null,
    createElement(CatalogManager, {
      ...props,
      query,
      sort,
      selectFirst: true,
      onEdit: (catalog) => editCatalog(catalog, props, setDialog),
      onRemove: (id) => {
        const catalog = props.catalogs?.find((item) => item.id === id);
        if (catalog) setDialog({ kind: 'remove', index: props.catalogs.indexOf(catalog) });
      },
      onQueryChange: setQuery,
      onSortChange: setSort,
    }),
    dialog ? createElement(DashboardOverlay, null, renderDialog(dialog, props, setDialog)) : null,
  );
}

export function renderCatalogManager(props) {
  return createElement(CatalogScreen, props);
}
