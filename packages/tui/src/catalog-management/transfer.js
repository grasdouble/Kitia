import { assertImportSize } from '@grasdouble/kitia-domain/catalog-management';
import { catalogImportConflict, catalogImportSummary } from '@grasdouble/kitia-react-ui/catalog-management';
import { createElement as h } from 'react';

import { verticalStep } from '../dashboard/dialog-keys.js';
import { DialogOption } from '../dashboard/dialog.js';
import { accept, back, blank, cancel, close, commit, line, warning } from './modal.js';

export function importDialog() {
  return { kind: 'import', step: 'paste', content: '', message: '' };
}

export function exportDialog() {
  return { kind: 'export', step: 'confirm', message: '' };
}

const isSave = (input, key) => key.ctrl && !key.meta && input.toLocaleLowerCase() === 's';
const closing = { buttons: [close], hint: 'ENTER / ESC CLOSE' };

function closeResult(_dialog, _input, key, { set }) {
  if (key.return) set(null);
}

// The text after a key, or nothing when the key does not edit it.
function pasted(content, input, key) {
  if (key.backspace || key.delete) return content.slice(0, -1);
  if (key.return) return `${content}\n`;
  return input && !key.ctrl && !key.meta ? content + input.replace(/\r\n?/gu, '\n') : undefined;
}

function parsed(content) {
  assertImportSize('Catalog configuration', new TextEncoder().encode(content).byteLength);
  const document = JSON.parse(content);
  if (document?.catalog_version === 1 && Array.isArray(document.sources)) return document;
  throw new Error('Configuration must include catalog_version 1 and a sources array.');
}

function reviewed(dialog, catalogs) {
  try {
    const configuration = parsed(dialog.content);
    const selected = configuration.sources.map((source) => !catalogImportConflict(source, catalogs));
    return { ...dialog, step: 'select', configuration, selected, index: 0, message: '' };
  } catch (error) {
    return { ...dialog, message: error.message };
  }
}

function edited(dialog, input, key) {
  const content = pasted(dialog.content, input, key);
  return content === undefined ? dialog : { ...dialog, content, message: '' };
}

function submitImport(dialog, { props, set }) {
  const { configuration, selected } = dialog;
  const document = { ...configuration, sources: configuration.sources.filter((_source, index) => selected[index]) };
  commit(
    set,
    { ...dialog, step: 'working' },
    () => props.onImportConfiguration?.(document),
    (result) => ({ ...dialog, step: 'result', summary: catalogImportSummary(result) }),
    (message) => ({ ...dialog, message }),
  );
}

function toggled(dialog, index, catalogs) {
  if (catalogImportConflict(dialog.configuration.sources[index], catalogs)) return { ...dialog, index };
  const selected = [...dialog.selected];
  selected[index] = !selected[index];
  return { ...dialog, index, selected };
}

const importInputs = {
  // The parts of a paste can arrive faster than the dialog is drawn: each one follows the last, not what is shown.
  paste(_dialog, input, key, { catalogs, set }) {
    const next = isSave(input, key) ? (dialog) => reviewed(dialog, catalogs) : (dialog) => edited(dialog, input, key);
    set((dialog) => (dialog?.step === 'paste' ? next(dialog) : dialog));
  },
  select(dialog, input, key, context) {
    if (isSave(input, key)) return submitImport(dialog, context);
    const { length } = dialog.selected;
    if (!length) return;
    if (verticalStep(key)) {
      return context.set({ ...dialog, index: (dialog.index + verticalStep(key) + length) % length });
    }
    if (key.return || input === ' ') context.set(toggled(dialog, dialog.index, context.catalogs));
  },
  result: closeResult,
};

function importInput(dialog, input, key, context) {
  if (dialog.step === 'working') return;
  if (!key.escape) return importInputs[dialog.step](dialog, input, key, context);
  // Leaving the review returns to the pasted text.
  context.set(dialog.step === 'select' ? { ...dialog, step: 'paste', message: '' } : null);
}

const pastedRows = 6;
const pastedColumns = 140;
const choiceRows = 8;
const more = (key) => line('…', null, key);

// The end of a line. A whole configuration on one line would push the rest of the dialog out of view.
function lineEnd(text) {
  if (text.length <= pastedColumns) return text;
  return `…${Array.from(text.slice(-2 * pastedColumns))
    .slice(-pastedColumns)
    .join('')}`;
}

// The end of the text, where typing goes.
function pastedText(content) {
  const lines = content.split('\n');
  return [
    ...lines.slice(-pastedRows).map((text, index) => line(`│ ${lineEnd(text)}`, null, index)),
    lines.length > pastedRows ? more('more') : null,
  ];
}

// The choices around the marked one.
function choices(dialog, context) {
  const { sources } = dialog.configuration;
  const first = Math.max(0, Math.min(dialog.index - 3, sources.length - choiceRows));
  const end = first + choiceRows;
  return [
    first > 0 ? more('before') : null,
    ...sources.slice(first, end).map((source, offset) => choice(dialog, source, first + offset, context)),
    end < sources.length ? more('after') : null,
  ];
}

function choice(dialog, source, index, { catalogs, set }) {
  const conflict = catalogImportConflict(source, catalogs);
  const name = typeof source?.name === 'string' ? source.name : `Entry ${index + 1}`;
  const note = conflict ? ' · already configured' : '';
  return h(DialogOption, {
    key: index,
    label: `${dialog.selected[index] ? '[x]' : '[ ]'} ${name}${note} · ${source?.repository ?? ''}`,
    selected: index === dialog.index,
    onPress: conflict ? undefined : () => set(toggled(dialog, index, catalogs)),
  });
}

const importViews = {
  paste: (dialog) => ({
    body: [
      line('Paste the JSON catalog configuration below:'),
      ...pastedText(dialog.content),
      warning(dialog.message),
      blank,
    ],
    buttons: [{ label: 'Review', input: 's', key: { ctrl: true } }, cancel],
    hint: 'CTRL+S REVIEW · ENTER NEW LINE · ESC CANCEL',
  }),
  select: (dialog, context) => ({
    body: [line('Choose which catalogs to import:'), ...choices(dialog, context), warning(dialog.message), blank],
    buttons: [{ label: 'Import', input: 's', key: { ctrl: true } }, back],
    right: false,
    hint: 'SPACE/ENTER TOGGLE · CTRL+S IMPORT · ESC BACK',
  }),
  working: () => ({ message: 'Importing catalog configuration...' }),
  // The total comes after what it counts.
  result: ({ summary: [total, ...lists] }) => ({
    body: [...lists.map((text, index) => line(text, null, index)), warning(total), blank],
    ...closing,
  }),
};

async function copyConfiguration(props) {
  const text = `${JSON.stringify(await props.onExportConfiguration?.(), null, 2)}\n`;
  await props.onCopyConfiguration(text);
  return { message: 'Configuration copied to clipboard.' };
}

const exportInputs = {
  confirm(dialog, _input, key, { props, set }) {
    if (!key.return) return;
    commit(
      set,
      { ...dialog, step: 'working' },
      () => copyConfiguration(props),
      (result) => ({ ...dialog, step: 'result', ...result }),
      (message) => ({ ...dialog, step: 'result', message }),
    );
  },
  result: closeResult,
};

function exportInput(dialog, input, key, context) {
  if (dialog.step === 'working') return;
  if (key.escape) return context.set(null);
  exportInputs[dialog.step](dialog, input, key, context);
}

const exportViews = {
  confirm: () => ({
    body: [line('Copy the current catalog configuration to the clipboard?'), blank],
    buttons: [accept('Copy'), cancel],
    hint: 'ENTER COPY TO CLIPBOARD · ESC CANCEL',
  }),
  working: () => ({ message: 'Exporting catalog configuration...' }),
  result: (dialog) => ({
    body: [warning(dialog.message), blank],
    ...closing,
  }),
};

const framed = (title, views) => (dialog, context) => ({
  title,
  tone: 'selected',
  ...views[dialog.step](dialog, context),
});

export const importing = { input: importInput, view: framed('IMPORT CATALOGS', importViews) };
export const exporting = { input: exportInput, view: framed('EXPORT CATALOGS', exportViews) };
