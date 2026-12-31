import { CATALOG_PRESETS } from '@grasdouble/kitia-domain/catalog-management';
import { createElement as h } from 'react';

import { isAltKey, onOneLine, verticalStep } from '../dashboard/dialog-keys.js';
import { Busy, Dialog, DialogOption } from '../dashboard/dialog.js';
import { accept, back, blank, cancel, close, commit, line, Modal } from './modal.js';
import { exporting, importing } from './transfer.js';
import { addWizard, save, wizard } from './wizard.js';

const plural = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;
const cycled = (index, direction, length) => (index + direction + length) % length;

export function removeDialog(index) {
  return { kind: 'remove', step: 'select', index };
}

export function presetDialog() {
  return { kind: 'preset', index: 0 };
}

function refreshResult(message, details = []) {
  return { kind: 'refresh', step: 'result', message, details };
}

function refresh(target, change, done, set, summary = 'Catalog refresh failed.') {
  commit(set, { kind: 'refresh', step: 'working', message: `Refreshing ${target}...` }, change, done, (detail) =>
    refreshResult(summary, [`${target}: ${detail}`]),
  );
}

export function refreshCatalog({ id, name }, { props, set }) {
  const done = (result) => {
    const count = result?.resources;
    const indexed = count === undefined ? '' : ` · ${plural(count, 'resource')} indexed`;
    return refreshResult(`Refreshed ${name}${indexed}.`);
  };
  refresh(name, () => props.onRefresh?.(id), done, set, `Catalog ${name} was not refreshed. Failed: 1 catalog.`);
}

// Refreshing all catalogs resolves with the ones that failed. Ids can be hashes: the report names the catalog.
function refreshedAll({ results = [], errors = [] } = {}, catalogs) {
  const count = results.reduce((total, { resources = 0 }) => total + resources, 0);
  const summary = results.length
    ? `Refreshed ${plural(results.length, 'catalog')} · ${plural(count, 'resource')} indexed.`
    : 'No catalogs were refreshed.';
  if (!errors.length) return refreshResult(summary);
  const nameOf = (id) => catalogs.find((catalog) => catalog.id === id)?.name ?? id;
  const details = errors.map(({ catalog, message }) => `${nameOf(catalog)}: ${message}`);
  return refreshResult(`${summary} Failed: ${plural(errors.length, 'catalog')}.`, details);
}

export function refreshAllCatalogs({ props, catalogs, set }) {
  refresh(
    'all catalogs',
    () => props.onRefreshAll?.(),
    (result) => refreshedAll(result, catalogs),
    set,
  );
}

const refreshInputs = {
  result(dialog, input, key, { set }) {
    if (dialog.details.length && input.toLocaleLowerCase() === 's') return set({ ...dialog, step: 'errors' });
    if (key.return || key.escape || input === ' ') set(null);
  },
  errors(dialog, _input, key, { set }) {
    if (key.return || key.escape) set({ ...dialog, step: 'result' });
  },
  working() {},
};

const refreshViews = {
  working: ({ message }) => ({ message }),
  result: (dialog) => {
    const failed = dialog.details.length > 0;
    return {
      body: [line(dialog.message)],
      buttons: [...(failed ? [{ label: 'Show details', input: 's' }] : []), close],
      hint: failed ? 'S SHOW DETAILS · ENTER / ESC CLOSE' : 'ENTER / ESC CLOSE',
    };
  },
  errors: (dialog) => ({
    title: 'CATALOG REFRESH ERRORS',
    body: [line('Refresh error details:'), ...dialog.details.map((text, index) => line(text, null, index))],
    buttons: [back],
    hint: 'ENTER / ESC BACK',
  }),
};

function refreshTone({ step, details }) {
  if (step === 'working') return 'warning';
  return details.length ? 'danger' : 'success';
}

const refreshing = {
  input: (dialog, input, key, context) => refreshInputs[dialog.step](dialog, input, key, context),
  view: (dialog) => ({ title: 'REFRESH CATALOG', tone: refreshTone(dialog), ...refreshViews[dialog.step](dialog) }),
};

function removeSelected(dialog, { props, set }) {
  const { catalog } = dialog;
  const finished = (message, failed) => ({ ...dialog, step: 'result', message, failed });
  commit(
    set,
    { ...dialog, step: 'working', message: `Removing catalog ${catalog.name}...` },
    () => props.onRemove?.(catalog.id),
    () => finished(`Removed catalog ${catalog.name}. Installed artifacts were not removed.`, false),
    (detail) => finished(`Catalog removal failed: ${detail}`, true),
  );
}

// Legacy highlights Back but removes on Enter: here Enter takes what is highlighted.
function RemovalQuestion({ name, onConfirm, onClose }) {
  return h(
    Dialog,
    {
      title: 'CONFIRM CATALOG REMOVAL',
      kind: 'confirm',
      question: {},
      tone: 'warning',
      width: 80,
      right: true,
      sideways: true,
      closeLabel: 'Back',
      actions: [{ label: 'Remove', shortcut: 'y', tone: 'danger', onActivate: onConfirm }],
      onClose,
    },
    line(`Remove catalog ${name}?`),
    line('This removes its local definition and index.'),
    line('Already-installed artifacts are not removed.'),
    blank,
  );
}

const removeInputs = {
  select(dialog, _input, key, { catalogs, set }) {
    if (key.escape) return set(null);
    if (verticalStep(key)) return set({ ...dialog, index: cycled(dialog.index, verticalStep(key), catalogs.length) });
    if (key.return) set({ ...dialog, step: 'confirm', catalog: catalogs[dialog.index] });
  },
  // The question answers its own keys.
  confirm() {},
  result(_dialog, input, key, { set }) {
    if (key.return || key.escape || input === ' ') set(null);
  },
  working() {},
};

const removeViews = {
  select: (dialog, { catalogs, set }) => ({
    body: [
      line('Choose a user catalog to remove:'),
      ...catalogs.map(({ id, name, url }, index) =>
        h(DialogOption, {
          key: id,
          label: `${name} (${url})`,
          selected: index === dialog.index,
          onPress: () => set({ ...dialog, index }),
        }),
      ),
      blank,
    ],
    buttons: [accept('Continue'), cancel],
    hint: '↑↓ SELECT · ENTER CONTINUE · ESC CANCEL',
  }),
  confirm: (dialog, context) => ({
    element: h(RemovalQuestion, {
      name: dialog.catalog.name,
      onConfirm: () => removeSelected(dialog, context),
      onClose: () => context.set({ ...dialog, step: 'select' }),
    }),
  }),
  working: ({ message }) => ({ message }),
  result: (dialog) => ({
    tone: dialog.failed ? 'danger' : 'success',
    body: [line(dialog.message)],
    buttons: [close],
    hint: 'ENTER / ESC CLOSE',
  }),
};

const removing = {
  input: (dialog, input, key, context) => removeInputs[dialog.step](dialog, input, key, context),
  view: (dialog, context) => ({
    title: 'REMOVE CATALOG',
    tone: 'warning',
    ...removeViews[dialog.step](dialog, context),
  }),
};

function presetsFor({ presets }) {
  return presets?.length ? presets : CATALOG_PRESETS;
}

function addPreset(preset, { props, set }) {
  save(
    addWizard(),
    preset.catalogName ?? preset.name,
    () => props.onAddPreset?.(preset.id),
    set,
    props.onRefreshCatalogs,
  );
}

const preset = {
  input(dialog, _input, key, context) {
    const presets = presetsFor(context.props);
    if (key.escape) return context.set(null);
    if (verticalStep(key))
      return context.set({ ...dialog, index: cycled(dialog.index, verticalStep(key), presets.length) });
    if (key.return) addPreset(presets[dialog.index], context);
  },
  view: (dialog, { props, set }) => ({
    title: 'ADD CATALOG PRESET',
    tone: 'selected',
    body: [
      line('Choose a catalog preset:'),
      presetsFor(props).map(({ id, name, url }, index) =>
        h(DialogOption, {
          key: id,
          label: `${name} · ${url}`,
          selected: index === dialog.index,
          onPress: () => set({ ...dialog, index }),
        }),
      ),
      blank,
    ],
    width: 88,
    buttons: [accept('Add'), cancel],
    hint: '↑↓ SELECT · ENTER ADD · ESC CANCEL',
  }),
};

const dialogs = { wizard, import: importing, export: exporting, refresh: refreshing, remove: removing, preset };

const wizardTexts = ['name', 'url', 'path'];

// Whether the key edits a text. Enter goes on from the texts of the wizard, and is a line of a pasted configuration.
function editsText({ kind, step }, key) {
  return kind === 'wizard' ? wizardTexts.includes(step) && !key.return : step === 'paste';
}

// What a paste adds to the text of the dialog, if it has one.
export function dialogPaste(dialog, text, context) {
  if (!editsText(dialog, {})) return;
  dialogInput(dialog, dialog.kind === 'wizard' ? onOneLine(text) : text, {}, context);
}

export function dialogInput(dialog, input, key, context) {
  if (isAltKey(key) && !editsText(dialog, key)) return;
  return dialogs[dialog.kind].input(dialog, input, key, context);
}

export function CatalogDialog({ dialog, context }) {
  const view = dialogs[dialog.kind].view(dialog, context);
  if (view.element) return view.element;
  // A change in progress has no dialog of its own.
  if (!view.body) return h(Busy, null, view.message);
  // What is typed ahead goes to the text of the next step.
  const question = editsText(dialog, {}) ? undefined : `${dialog.kind} ${dialog.step}`;
  return h(Modal, { ...view, question, press: (input, key) => dialogInput(dialog, input, key, context) });
}
