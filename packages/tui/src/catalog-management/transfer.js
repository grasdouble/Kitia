import { copyTextToClipboard } from '@grasdouble/kitia-node-adapters/clipboard';
import {
  catalogImportConflict,
  catalogImportSelection,
  catalogImportSummary,
  parseCatalogConfiguration,
} from '@grasdouble/kitia-react-ui/catalog-management';
import { createElement as h } from 'react';

import { accept, back, cancel, close, commit, DialogScroll, line, Option, warning } from './modal.js';

export function importDialog() {
  return { kind: 'import', step: 'paste', content: '', message: '' };
}

export function exportDialog() {
  return { kind: 'export', step: 'confirm', message: '' };
}

const isSave = (input, key) => key.ctrl && input.toLocaleLowerCase() === 's';
const working = { body: [line('PLEASE WAIT')] };
// JSON has few spaces to break at: a long line continues where the dialog ends.
const hard = { wrap: 'hard' };
const closing = { buttons: [close], hint: 'ENTER / ESC CLOSE' };

function closeResult(_dialog, input, key, { set }) {
  if (key.return || input === ' ') set(null);
}

function pasted(content, input, key) {
  if (key.backspace || key.delete) return content.slice(0, -1);
  if (key.return) return `${content}\n`;
  return key.ctrl || key.meta ? content : content + input.replace(/\r\n?/gu, '\n');
}

function review(dialog, { catalogs, set }) {
  try {
    const configuration = parseCatalogConfiguration(dialog.content);
    const selected = configuration.sources.map((source) => !catalogImportConflict(source, catalogs));
    set({ ...dialog, step: 'select', configuration, selected, index: 0, message: '' });
  } catch (error) {
    set({ ...dialog, message: error.message });
  }
}

function submitImport(dialog, { props, catalogs, set }) {
  const document = catalogImportSelection(dialog.configuration, (index) => dialog.selected[index], catalogs);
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
  paste(dialog, input, key, context) {
    if (isSave(input, key)) return review(dialog, context);
    context.set({ ...dialog, content: pasted(dialog.content, input, key), message: '' });
  },
  select(dialog, input, key, context) {
    if (isSave(input, key)) return submitImport(dialog, context);
    const { length } = dialog.selected;
    if (key.upArrow || key.downArrow) {
      return context.set({ ...dialog, index: (dialog.index + (key.downArrow ? 1 : length - 1)) % length });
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

function choice(dialog, source, index, { catalogs, set }) {
  const conflict = catalogImportConflict(source, catalogs);
  const name = source?.name ?? `Entry ${index + 1}`;
  const note = conflict ? ' · already configured' : '';
  return h(Option, {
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
      // Following the length keeps the end of the text, where typing goes, in view.
      h(
        DialogScroll,
        { key: 'content', follow: dialog.content.length },
        dialog.content.split('\n').map((text, index) => line(`│ ${text}`, hard, index)),
      ),
      warning(dialog.message),
    ],
    buttons: [{ label: 'Review', input: 's', key: { ctrl: true } }, cancel],
    hint: 'CTRL+S REVIEW · ENTER NEW LINE · ESC CANCEL',
  }),
  select: (dialog, context) => ({
    body: [
      line('Choose which catalogs to import:'),
      h(
        DialogScroll,
        { key: 'sources', follow: dialog.index },
        dialog.configuration.sources.map((source, index) => choice(dialog, source, index, context)),
      ),
      warning(dialog.message),
    ],
    buttons: [{ label: 'Import', input: 's', key: { ctrl: true } }, back],
    hint: 'SPACE/ENTER TOGGLE · CTRL+S IMPORT · ESC BACK',
  }),
  working: () => working,
  result: (dialog) => ({
    body: h(
      DialogScroll,
      null,
      dialog.summary.map((text, index) => line(text, null, index)),
    ),
    ...closing,
  }),
};

async function copyConfiguration(props) {
  const text = `${JSON.stringify(await props.onExportConfiguration?.(), null, 2)}\n`;
  try {
    await (props.onCopyConfiguration ?? copyTextToClipboard)(text);
    return { message: 'Configuration copied to clipboard.' };
  } catch (error) {
    // Without a clipboard, the configuration is shown to be copied by hand.
    return { message: error.message, text };
  }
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
    body: [line('Copy the current catalog configuration to the clipboard?')],
    buttons: [accept('Copy'), cancel],
    hint: 'ENTER COPY TO CLIPBOARD · ESC CANCEL',
  }),
  working: () => working,
  result: (dialog) => ({
    body: [line(dialog.message), dialog.text ? h(DialogScroll, { key: 'text' }, line(dialog.text.trimEnd())) : null],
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
