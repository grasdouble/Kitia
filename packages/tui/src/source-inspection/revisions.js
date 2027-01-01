import { Box, Text } from 'ink';
import { createElement as h, useState } from 'react';

import { useAnswerKeys, verticalStep } from '../dashboard/dialog-keys.js';
import { Busy, DialogFrame, DialogLayout, dialogWidth, useDialogCancel } from '../dashboard/dialog.js';
import { FailureDialog } from '../dashboard/failure.js';
import { columnWidths, fitText, tableLine } from '../dashboard/layout.js';
import { isUnseen, useKeyboardOwners } from '../dashboard/ownership.js';
import { usePointer } from '../dashboard/pointer.js';
import { useQuestionGate } from '../dashboard/question-gate.js';
import { safeText } from '../dashboard/safe-text.js';
import { hintLines, Rule, ShortcutsPanel } from '../dashboard/shortcuts.js';
import { useTerminalSize } from '../dashboard/size-gate.js';
import { DASHBOARD_THEME } from '../dashboard/theme.js';
import { wrappedIndex } from '../dashboard/workspace.js';
import { historyFailure } from './preview.js';

const { semantic } = DASHBOARD_THEME;
const { background, foreground } = semantic.modal;
const listedCommits = 14;
const listedPluginRevisions = 12;
const pluginDialogWidth = 64;

// The revisions in view, with the selected one in the middle where there are enough of them.
function revisionWindow(revisions, selected, capacity) {
  const count = Math.min(capacity, revisions.length);
  const first = Math.max(0, Math.min(selected - Math.floor(count / 2), revisions.length - count));
  return { first, count, shown: revisions.slice(first, first + count) };
}

const day = ({ date = '' }) => date.slice(0, 10);

// One line for each commit: a longer subject is cut.
function commitLines(shown, isSelected, width) {
  const subjects = shown.map(({ message }) => safeText(message));
  const widths = columnWidths(width - 2, [
    { content: 9, max: 15, grow: 1 },
    { content: 10, max: 10 },
    { content: Math.max(8, ...subjects.map((subject) => subject.length)), min: 8, grow: 2, shrink: 3 },
  ]);
  return shown.map((revision, index) => {
    const reference = `${isSelected(index) ? '› ' : ''}${revision.ref.slice(0, 7)}`;
    const cells = [reference, day(revision), subjects[index]];
    return cells.map((cell, column) => tableLine([cell], [widths[column]])).join('  ');
  });
}

function pluginLines(shown, isSelected, width) {
  return shown.map((revision, index) => {
    const version = revision.versions.join(', ') || 'No declared version';
    const text = [day(revision), revision.prefix, version, safeText(revision.subject)].join(' ');
    return fitText(`${isSelected(index) ? '› ' : ''}${text}`, width);
  });
}

function RevisionLine({ line, selected, onSelect }) {
  const hit = usePointer(true, onSelect);
  const color = selected ? semantic.selected : foreground;
  return h(
    Box,
    { ref: hit },
    h(Text, { color, backgroundColor: background, bold: selected, wrap: 'truncate-end' }, line),
  );
}

function useRevisionKeys({ revisions, space, onSelect, onBack }) {
  const [selected, setSelected] = useState(0);
  const owners = useKeyboardOwners();
  useDialogCancel(onBack);
  // The list replaces a wait, during which Enter can be held.
  useQuestionGate();
  useAnswerKeys((input, key) => {
    if (key.escape) return onBack();
    if (isUnseen(owners)) return;
    if (key.return || (space && input === ' ')) return onSelect(revisions[selected]);
    const step = verticalStep(key);
    if (step) setSelected((index) => wrappedIndex(index, step, revisions.length));
  });
  return selected;
}

function RevisionLines({ lines, shown, isSelected, onSelect }) {
  return lines.map((line, index) =>
    h(RevisionLine, {
      key: index,
      line,
      selected: isSelected(index),
      onSelect: () => onSelect(shown[index]),
    }),
  );
}

// As wide as the terminal, with its title inside the frame over a rule.
function CommitDialog({ resource, revisions, updates, onSelect, onBack }) {
  const { columns } = useTerminalSize();
  const selected = useRevisionKeys({ revisions, onSelect, onBack });
  const width = dialogWidth(columns, columns);
  const { first, count, shown } = revisionWindow(revisions, selected, listedCommits);
  const isSelected = (index) => first + index === selected;
  const purpose = updates
    ? 'Select a commit to update; the catalog pin remains unchanged.'
    : 'Select a commit, then choose the installation scope.';
  const context = [
    `${resource.catalog} / ${resource.kind}:${resource.id}`,
    purpose,
    revisions.length > count && `Showing ${first + 1}-${first + count} of ${revisions.length} commits.`,
  ].filter(Boolean);
  const hint = `↑↓ SELECT · ENTER ${updates ? 'UPDATE' : 'CONTINUE'} · ESC BACK`;
  return h(
    DialogLayout,
    { width },
    h(
      Box,
      {
        flexDirection: 'column',
        flexShrink: 0,
        borderStyle: 'single',
        borderColor: semantic.selected,
        backgroundColor: background,
        paddingX: 1,
      },
      h(Text, { bold: true, color: semantic.selected }, 'RESOURCE REVISIONS'),
      context.map((line) => h(Text, { key: line, color: foreground }, fitText(safeText(line), width - 4))),
      h(Rule, { tone: 'selected' }),
      h(Text, null, ' '),
      h(RevisionLines, { lines: commitLines(shown, isSelected, width - 4), shown, isSelected, onSelect }),
    ),
    h(Text, null, ' '),
    h(ShortcutsPanel, { lines: hintLines(hint), width, tone: 'selected', background }),
  );
}

function PluginRevisionDialog({ revisions, onSelect, onBack }) {
  const { columns } = useTerminalSize();
  const selected = useRevisionKeys({ revisions, space: true, onSelect, onBack });
  const width = dialogWidth(pluginDialogWidth, columns);
  const { first, count, shown } = revisionWindow(revisions, selected, listedPluginRevisions);
  const isSelected = (index) => first + index === selected;
  const range = `Showing ${first + 1}-${first + count} of ${revisions.length} revisions.`;
  return h(
    DialogLayout,
    { width },
    h(
      DialogFrame,
      { title: 'PLUGIN REVISIONS', tone: 'selected', width, hint: '↑↓ SELECT · ENTER PREVIEW / AUDIT · ESC BACK' },
      h(RevisionLines, { lines: pluginLines(shown, isSelected, width - 4), shown, isSelected, onSelect }),
      revisions.length > count ? h(Text, { color: foreground }, range) : null,
    ),
  );
}

const pluginTexts = {
  loading: () => 'Loading plugin revisions...',
  empty: () => 'No verified plugin revisions were found.',
  failure: 'PLUGIN PREVIEW FAILED',
  reason: (_resource, { message }) => message,
};
const resourceTexts = {
  loading: ({ id }) => `Loading commit history for ${id}...`,
  empty: ({ catalog, kind, id }) => `No commits found for ${catalog}:${kind}:${id}.`,
  failure: 'VERSIONS FAILED',
  reason: historyFailure,
};

// The revisions of a resource, or of a plugin of a catalog. `updates` tells that the chosen one replaces the installed
// copy.
export function RevisionChooser({ resource, revisions, loading, error, updates, onSelect, onBack }) {
  const plugin = Boolean(resource.offers);
  const texts = plugin ? pluginTexts : resourceTexts;
  if (loading) return h(Busy, null, texts.loading(resource));
  const message = error ? texts.reason(resource, error) : revisions.length ? undefined : texts.empty(resource);
  if (message) return h(FailureDialog, { title: texts.failure, message, onClose: onBack });
  const choose = ({ ref, sha }) => onSelect(ref ?? sha);
  const list = { resource, revisions, updates, onSelect: choose, onBack };
  return h(plugin ? PluginRevisionDialog : CommitDialog, list);
}
