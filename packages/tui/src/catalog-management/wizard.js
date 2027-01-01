import { catalogRepositoryId } from '@grasdouble/kitia-domain/catalog-management';
import { createElement as h } from 'react';

import { verticalStep } from '../dashboard/dialog-keys.js';
import { DialogOption } from '../dashboard/dialog.js';
import { accept, blank, cancel, choices, close, commit, field, line, warning } from './modal.js';

const kinds = ['skill', 'agent', 'instruction'];
const verbs = {
  add: { present: 'Adding', past: 'added', name: 'ADD' },
  edit: { present: 'Updating', past: 'updated', name: 'EDIT' },
};
const emptyWizard = {
  kind: 'wizard',
  step: 'name',
  name: '',
  url: '',
  setup: 'basic',
  artifact: 'skill',
  path: '',
  entries: [],
  entryIndex: 0,
  message: '',
};

export function addWizard() {
  return { ...emptyWizard, intent: 'add' };
}

export function editWizard({ id, name, url, setup = 'basic', entries = [] }) {
  return {
    ...emptyWizard,
    intent: 'edit',
    id,
    name,
    url,
    setup,
    artifact: entries[0]?.kind ?? 'skill',
    entries: setup === 'custom' ? [...entries] : [],
  };
}

function savedText(verb, name, result) {
  const count = result?.resources;
  const indexed = count === undefined ? '' : ` · ${count} resource${count === 1 ? '' : 's'} indexed`;
  return `Catalog ${verb}: ${result?.catalog ?? name}${indexed}.`;
}

export function save(dialog, name, change, set, refresh) {
  const { present, past } = verbs[dialog.intent];
  commit(
    set,
    { ...dialog, step: 'submitting', message: `${present} catalog ${name}...` },
    change,
    (result) => ({ ...dialog, step: 'result', saved: true, message: savedText(past, name, result) }),
    (detail) => ({ ...dialog, step: 'result', message: `Catalog ${dialog.intent} failed: ${detail}` }),
    refresh,
  );
}

function submit(dialog, { props, set }) {
  const { intent, id, setup } = dialog;
  const definition = {
    name: dialog.name.trim(),
    url: dialog.url.trim(),
    setup,
    entries: setup === 'custom' ? dialog.entries : [],
  };
  const change = () => (intent === 'edit' ? props.onEdit?.(id, definition) : props.onAdd?.(definition));
  save(dialog, definition.name, change, set, props.onRefreshCatalogs);
}

// The value after a key, or nothing when the key does not edit it.
function typed(value, input, key) {
  if (key.backspace || key.delete) return Array.from(value).slice(0, -1).join('');
  return input && !key.ctrl && !key.meta && input >= ' ' ? value + input : undefined;
}

function type(dialog, name, input, key, { set }) {
  const value = typed(dialog[name], input, key);
  if (value !== undefined) set({ ...dialog, [name]: value, message: '' });
}

function urlError(url) {
  try {
    catalogRepositoryId(url);
    return '';
  } catch {
    return 'Enter an HTTPS GitHub repository URL.';
  }
}

function withEntry(dialog) {
  const path = dialog.path.trim().replace(/\/+$/u, '');
  // A leading slash leaves an empty first segment.
  const unsafe = path.includes('\\') || path.split('/').some((segment) => ['', '.', '..'].includes(segment));
  if (unsafe) return { ...dialog, message: 'Enter a safe repository-relative directory or Markdown file path.' };
  const entries = [...dialog.entries, { kind: dialog.artifact, path }];
  return { ...dialog, entries, entryIndex: entries.length - 1, step: 'entries', path: '', message: '' };
}

function movedEntry(dialog, direction) {
  const { length } = dialog.entries;
  return length ? { ...dialog, entryIndex: (dialog.entryIndex + direction + length) % length } : dialog;
}

function withoutEntry(dialog) {
  const entries = dialog.entries.filter((_, index) => index !== dialog.entryIndex);
  const entryIndex = Math.max(0, Math.min(dialog.entryIndex, entries.length - 1));
  return { ...dialog, entries, entryIndex, message: '' };
}

function finish(dialog, context) {
  if (dialog.setup === 'basic' || dialog.entries.length) return submit(dialog, context);
  context.set({ ...dialog, message: 'Add at least one explicit entry before finishing a custom catalog.' });
}

function afterMode(dialog, context) {
  if (dialog.setup === 'basic') return submit(dialog, context);
  context.set({ ...dialog, step: dialog.intent === 'edit' ? 'entries' : 'kind' });
}

function addEntry(dialog, { set }) {
  set({ ...dialog, step: 'kind', artifact: 'skill', path: '', message: '' });
}

const horizontal = (key) => Number(Boolean(key.rightArrow)) - Number(Boolean(key.leftArrow));

const inputs = {
  name(dialog, input, key, context) {
    if (!key.return) return type(dialog, 'name', input, key, context);
    if (dialog.name.trim()) context.set({ ...dialog, step: 'url' });
  },
  url(dialog, input, key, context) {
    if (!key.return) return type(dialog, 'url', input, key, context);
    const message = urlError(dialog.url.trim());
    context.set(message ? { ...dialog, message } : { ...dialog, step: 'mode' });
  },
  mode(dialog, _input, key, context) {
    if (horizontal(key)) return context.set({ ...dialog, setup: dialog.setup === 'basic' ? 'custom' : 'basic' });
    if (key.return) afterMode(dialog, context);
  },
  kind(dialog, _input, key, context) {
    const direction = horizontal(key);
    if (direction) {
      const artifact = kinds[(kinds.indexOf(dialog.artifact) + direction + kinds.length) % kinds.length];
      return context.set({ ...dialog, artifact });
    }
    if (key.return) context.set({ ...dialog, step: 'path' });
  },
  path(dialog, input, key, context) {
    if (!key.return) return type(dialog, 'path', input, key, context);
    context.set(withEntry(dialog));
  },
  entries(dialog, input, key, context) {
    if (input.toLocaleLowerCase() === 'a') return addEntry(dialog, context);
    if (verticalStep(key)) return context.set(movedEntry(dialog, verticalStep(key)));
    if (key.delete && dialog.entries.length) return context.set(withoutEntry(dialog));
    if (key.return) finish(dialog, context);
  },
  result(_dialog, input, key, { set }) {
    if (key.return || input === ' ') set(null);
  },
};

function input(dialog, text, key, context) {
  if (dialog.step === 'submitting') return;
  if (key.escape) return context.set(null);
  inputs[dialog.step](dialog, text, key, context);
}

function textStep(label, value, message) {
  return {
    body: [field(label, value), warning(message), blank],
    buttons: [accept('Continue'), cancel],
    hint: 'ENTER CONTINUES · ESC CANCEL',
  };
}

const views = {
  name: (dialog) => textStep('Catalog name', dialog.name, dialog.message),
  url: (dialog) => textStep('HTTPS GitHub URL', dialog.url, dialog.message),
  mode: (dialog, { set }) => ({
    body: [
      line('Choose catalog setup:'),
      choices(['Basic', 'Custom'], dialog.setup === 'basic' ? 0 : 1, (index) =>
        set({ ...dialog, setup: index ? 'custom' : 'basic' }),
      ),
      line('Basic detects skills, agents, and instructions in common repository paths.'),
      line('Custom lets you specify other paths explicitly.'),
      blank,
    ],
    buttons: [accept('Continue'), cancel],
    hint: '← → CHOOSE · ENTER CONTINUES · ESC CANCEL',
  }),
  kind: (dialog, { set }) => ({
    body: [
      line('Artifact kind:'),
      choices(kinds, kinds.indexOf(dialog.artifact), (index) => set({ ...dialog, artifact: kinds[index] })),
    ],
    buttons: [accept('Continue'), cancel],
    hint: '← → CHOOSE · ENTER CONTINUES · ESC CANCEL',
  }),
  path: (dialog) => ({
    body: [
      field('Repository-relative source path', dialog.path),
      line(
        dialog.artifact === 'skill'
          ? 'Enter a skill folder with SKILL.md or a parent folder containing multiple skills.'
          : 'Enter a Markdown file or a folder containing multiple artifacts of this kind.',
      ),
      warning(dialog.message),
    ],
    buttons: [accept('Add entry'), cancel],
    hint: 'ENTER ADDS ENTRY · ESC CANCEL',
  }),
  entries: (dialog, { set }) => ({
    body: [
      line(`Entries configured: ${dialog.entries.length}`),
      ...dialog.entries.map(({ kind, path }, index) =>
        h(DialogOption, {
          key: `${kind}:${path}:${index}`,
          label: `${kind} ← ${path}`,
          selected: index === dialog.entryIndex,
          onPress: () => set({ ...dialog, entryIndex: index }),
        }),
      ),
      warning(dialog.message),
      blank,
    ],
    buttons: [
      accept('Save'),
      { label: 'Add entry', input: 'a' },
      ...(dialog.entries.length ? [{ label: 'Remove entry', key: { delete: true } }] : []),
      cancel,
    ],
    hint: '[ A ] ADD ENTRY · [ DELETE ] REMOVE SELECTED · [ ENTER ] SAVE · [ ESC ] CANCEL',
  }),
  submitting: ({ message }) => ({ message }),
  result: (dialog) => ({ body: [line(dialog.message)], buttons: [close], hint: 'ENTER / ESC CLOSE' }),
};

function view(dialog, context) {
  const result = dialog.step === 'result';
  return {
    title: `${verbs[dialog.intent].name} CATALOG${result ? ' RESULT' : ''}`,
    tone: result && dialog.saved ? 'success' : 'selected',
    ...views[dialog.step](dialog, context),
  };
}

export const wizard = { input, view };
