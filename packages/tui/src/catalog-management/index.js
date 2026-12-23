import { CATALOG_PRESETS } from '@grasdouble/kitia-application/catalog-management';
import { copyTextToClipboard } from '@grasdouble/kitia-node-adapters/clipboard';
import { createCatalogManager } from '@grasdouble/kitia-react-ui/catalog-management';
import { Box, Text, useInput } from 'ink';
import { Children, cloneElement, createElement, useRef, useState } from 'react';

import { ScreenPanel, SectionTitle } from '../dashboard/chrome.js';
import { usePointer } from '../dashboard/pointer.js';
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
  return value === 'name' ? 'url' : value === 'url' ? 'freshness' : 'name';
}

const screenActions = new Map([
  ['f', (_props, setEditing) => setEditing(true)],
  ['s', (_props, _setEditing, setSort) => setSort(toggleSort)],
  ['a', (_props, _setEditing, _setSort, setDialog) => setDialog(catalogDraft())],
  ['p', (_props, _setEditing, _setSort, setDialog) => setDialog({ kind: 'preset', index: 0, message: '' })],
  ['i', (_props, _setEditing, _setSort, setDialog) => setDialog({ kind: 'import', content: '', message: '' })],
  ['x', (props, _setEditing, _setSort, setDialog) => exportConfiguration(props, setDialog)],
  ['R', (props) => props.onRefreshAll?.()],
]);

function activate(input, rows, props, setEditing, setSort, setDialog) {
  const action = screenActions.get(input);
  if (action) return action(props, setEditing, setSort, setDialog);
  if (input === 'r' && !rows.current[Number(input) - 1] && !selectedRow(rows)) return props.onRefreshAll?.();
  activateSelection(input, rows);
}

function actionShortcut(label) {
  return {
    'Add catalog': 'A',
    'Add from preset': 'P',
    'Import configuration': 'I',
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

function runDialog(input, key, dialog, props, setDialog) {
  if (key.escape) return setDialog(null);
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
    createElement(Text, { bold: true }, 'Import configuration (paste JSON, Ctrl-S to review)'),
    createElement(Text, null, dialog.content),
    createElement(PointerAction, { label: '[Review]', onAction: () => controls.key('s', { ctrl: true }) }),
    dialog.message ? createElement(Text, { color: 'red' }, dialog.message) : null,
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
    createElement(Text, { bold: true }, 'Review catalogs (Space toggles, Ctrl-S imports)'),
    dialog.message ? createElement(Text, { color: 'red' }, dialog.message) : null,
    choices,
    createElement(PointerAction, { label: '[Import selected]', onAction: () => controls.key('s', { ctrl: true }) }),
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
    createElement(Text, { bold: true }, 'Add from preset'),
    choices,
    createElement(PointerAction, {
      label: '[Add selected preset]',
      onAction: () => controls.key('', { return: true }),
    }),
  );
}

function setupTitle(dialog) {
  if (dialog.kind === 'result') return 'Catalog result';
  return dialog.originalId ? 'Edit catalog' : 'Add catalog (Enter continues, C Custom, B Basic)';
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
    createElement(Text, null, setupLabel(dialog)),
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
  ['import', renderImportDialog],
  ['import-review', renderImportReview],
  ['preset', renderPresetDialog],
  ['result', renderSetupDialog],
  ['setup', renderSetupDialog],
]);

function renderDialog(dialog, props, setDialog) {
  if (!dialog) return null;
  const use = (view, input, key) => runDialog(input, key, view, props, setDialog);
  const controls = { use, key: (input, key) => use(dialog, input, key), pick: setDialog };
  return createElement(
    Box,
    { flexDirection: 'column', borderStyle: 'round', paddingX: 1 },
    dialogRenderers.get(dialog.kind)(dialog, presetsFor(props), props.catalogs ?? [], controls),
    dialog.kind === 'result'
      ? null
      : createElement(PointerAction, { label: '[Cancel]', onAction: () => setDialog(null) }),
  );
}

function pointerCatalogOption({ displayLabel, onSelect, actions }, active) {
  return createElement(
    Box,
    { gap: 1, flexWrap: 'wrap' },
    createElement(PointerAction, { label: displayLabel, onAction: active ? onSelect : undefined }),
    actions.map(({ label, onAction }, index) =>
      createElement(PointerAction, {
        key: label,
        label: `[${['E', 'D', 'R'][index]} ${label.toLowerCase()}]`,
        dimColor: true,
        onAction: active ? onAction : undefined,
      }),
    ),
  );
}

function CatalogScreen(props) {
  const [query, setQuery] = useState(props.query ?? '');
  const [sort, setSort] = useState(props.sort ?? 'name');
  const [editing, setEditing] = useState(false);
  const [dialog, setDialog] = useState(null);
  const rows = useRef([]);
  useInput(
    (input, key) =>
      editing
        ? changeFilter(input, key, query, props, setQuery, setEditing)
        : dialog
          ? runDialog(input, key, dialog, props, setDialog)
          : activate(input, rows, props, setEditing, setSort, setDialog),
    { isActive: props.active ?? true },
  );
  const CatalogManager = createCatalogManager({
    Section: ScreenPanel,
    Heading: SectionTitle,
    Search: ({ value }) => createElement(Text, null, `Search: ${value} (F to edit)`),
    Sort: ({ value }) => createElement(Text, null, `Sort: ${value} (S to change)`),
    Actions: ({ children }) => createElement(Box, { flexWrap: 'wrap', gap: 1 }, children),
    List: ({ children }) => {
      rows.current = Children.toArray(children);
      return createElement(
        Box,
        { flexDirection: 'column' },
        ...rows.current.map((row, index) => cloneElement(row, { displayLabel: `${index + 1}. ${row.props.label}` })),
      );
    },
    Option: (option) => pointerCatalogOption(option, !dialog),
    Details: ({ title, children }) =>
      createElement(Box, { flexDirection: 'column' }, createElement(Text, { bold: true }, title), children),
    Detail: ({ label, value }) => createElement(Text, null, `${label}: ${value}`),
    Action: ({ label }) =>
      createElement(PointerAction, {
        label: `${label} (${actionShortcut(label)})`,
        onAction: dialog
          ? undefined
          : () =>
              activate(
                actionShortcut(label) === 'Shift-R' ? 'R' : actionShortcut(label).toLowerCase(),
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
    { flexDirection: 'column' },
    createElement(CatalogManager, {
      ...props,
      query,
      sort,
      onEdit: (catalog) => editCatalog(catalog, props, setDialog),
      onQueryChange: setQuery,
      onSortChange: setSort,
    }),
    renderDialog(dialog, props, setDialog),
  );
}

export function renderCatalogManager(props) {
  return createElement(CatalogScreen, props);
}
