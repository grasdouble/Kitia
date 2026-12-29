import { Box, Text } from 'ink';
import { createElement as h, Fragment, useMemo, useRef } from 'react';

import { Dialog, sleepingCat, useAnimationFrame } from '../dashboard/dialog.js';
import { fitText, wrapText } from '../dashboard/layout.js';
import { usePointer } from '../dashboard/pointer.js';
import { DashboardOverlay, Text as DialogLine } from '../dashboard/primitives.js';
import { safeText } from '../dashboard/safe-text.js';
import { SelectMenu } from '../dashboard/select-field.js';
import { useTerminalSize } from '../dashboard/size-gate.js';
import { DASHBOARD_THEME } from '../dashboard/theme.js';
import { FileTreePane } from '../source-inspection/file-tree.js';
import { Pane } from '../source-inspection/pane.js';
import { numberedRows, SourceRow, sourceRows, textLines, wrapSpans } from '../source-inspection/source-pane.js';
import { includeFile, toggleFile } from './flow.js';
import { Buttons, Gap, Line, Note, Screen, ScreenField } from './frame.js';
import {
  blockedLine,
  canContinue,
  exclusions,
  fileSign,
  foundFiles,
  openedFile,
  problemOf,
  publicationLines,
  reviewSizes,
  scrollTree,
  shownFile,
  targetLines,
  treeOf,
} from './model.js';
import { openFile, showPage, togglePicker, turnPage } from './review-keys.js';
import { identityLine } from './setup.js';

const { semantic } = DASHBOARD_THEME;
const { background } = semantic.modal;
const paneColumns = 4;

const plain = (text) => textLines(text).map((line) => [{ text: line }]);
const plainRows = (text, width) =>
  plain(text)
    .flatMap((line) => wrapSpans(line, width))
    .map((spans) => ({ spans }));

// A file that cannot be read here is known by its digest.
function hiddenText(review, { path, relative }) {
  if (review.secrets.has(path)) return 'Content hidden: potential secret';
  return review.excluded.has(relative) ? 'Excluded file; no content will be sent.' : 'Binary file';
}

function fileText(review, file, width) {
  if (!file) return { digits: 0, rows: [] };
  if (file.patch !== undefined) return numberedRows(plain(file.patch), width);
  if (file.text === null) {
    const lines = [...wrapText(`SHA-256 ${file.digest}`, width), hiddenText(review, file)];
    return { digits: 0, rows: lines.map((text) => ({ spans: [{ text }] })) };
  }
  return sourceRows({ path: file.path, contents: file.text ?? '' }, width);
}

// What the state gives on this terminal, which the keys need too.
export function useReviewView(review, size) {
  const sizes = useMemo(() => reviewSizes(size, review), [size.columns, size.rows, review]);
  const file = openedFile(review);
  const found = useMemo(() => foundFiles(review, review.picker?.query ?? ''), [review]);
  const rows = useMemo(() => {
    const keys = new Set(found.map(({ key }) => key));
    return treeOf(review.pool.filter(({ relative }) => keys.has(relative)));
  }, [found, review.pool]);
  const details = review.page === 'details';
  const width = (details ? sizes.width : sizes.source) - paneColumns;
  const caret = review.editor === 'body' ? '▏' : '';
  const shown = useMemo(
    () => (details ? { digits: 0, rows: plainRows(review.body + caret, width) } : fileText(review, file, width)),
    [details, details && review.body, caret, width, file, review.excluded],
  );
  const { kind, mode } = review.proposal.request;
  return {
    sizes,
    file,
    found,
    rows,
    digits: shown.digits,
    text: shown.rows,
    height: sizes[review.page],
    // The entry of a new artifact stays in its proposal.
    excludable: Boolean(file) && (mode === 'installed' || (kind === 'skill' && file.relative !== 'SKILL.md')),
  };
}

function Preview({ review, view, width }) {
  const { text, digits, height, file } = view;
  const start = review.textOffset;
  const part =
    file?.text !== null && text.length > height
      ? ` · ${start + 1}–${Math.min(text.length, start + height)} / ${text.length}`
      : '';
  return h(
    Pane,
    { title: `File preview${part}`, tone: 'selected', width },
    Array.from({ length: height }, (_value, index) => h(SourceRow, { key: index, row: text[start + index], digits })),
  );
}

function FilePanes({ review, view, flow }) {
  const { sizes, rows, height, found } = view;
  const marked = review.picker ? found[review.picker.index]?.key : (review.cursor ?? review.opened);
  return h(
    Box,
    { paddingX: 2, gap: 1, flexShrink: 0 },
    h(FileTreePane, {
      title: 'FILE TREE',
      tone: 'primary',
      width: sizes.tree,
      bodyRows: height,
      rows,
      selected: marked,
      opened: review.opened,
      offset: review.picker ? undefined : review.treeOffset,
      statusOf: (path) =>
        fileSign(
          review,
          review.pool.find(({ relative }) => relative === path),
        ),
      onOpen: (path) => flow.set(openFile(path)),
      onWheel: (step) => flow.set((now) => scrollTree(now, rows, height, step)),
    }),
    h(Preview, { review, view, width: sizes.source }),
  );
}

function FilesPage({ review, view, flow, anchor }) {
  const { file, sizes, found } = view;
  const { picker, pool } = review;
  if (!file) return null;
  const count = found.length;
  const inner = sizes.width - 6;
  const value = picker
    ? `${picker.query ? picker.query.slice(2 - inner) : 'Filter by name or path'}▏ ▴`
    : shownFile(review, file, inner);
  return [
    h(
      Line,
      { key: 'count', bold: true },
      `${pool.indexOf(file) + 1} / ${pool.length} files · ${review.proposal.review.visibility} repository`,
    ),
    h(ScreenField, {
      key: 'file',
      label: picker ? `Find a file · ${count} ${count === 1 ? 'match' : 'matches'}` : 'File',
      value,
      focused: Boolean(picker),
      anchor,
      onPress: () => flow.set(togglePicker),
    }),
    h(
      Line,
      { key: 'from', color: 'muted' },
      `From ${file.source} · ${file.size} bytes${file.executable ? ' · executable' : ''}`,
    ),
    h(Gap, { key: 'gap' }),
  ];
}

function TextArea({ view, start, focused, onPress }) {
  const { text, height, sizes } = view;
  const hit = usePointer(true, onPress);
  const color = semantic[focused ? 'selected' : 'label'];
  const width = sizes.width;
  const lines = Array.from({ length: height }, (_value, index) =>
    (text[start + index]?.spans ?? []).map((span) => span.text).join(''),
  );
  const shown = [
    `╭${'─'.repeat(width - 2)}╮`,
    ...lines.map((line) => `│ ${line.padEnd(width - 4)} │`),
    `╰${'─'.repeat(width - 2)}╯`,
  ];
  return h(
    Box,
    { ref: hit, flexDirection: 'column', flexShrink: 0 },
    shown.map((line, index) => h(Text, { key: index, color, backgroundColor: background }, line || ' ')),
  );
}

function DetailsPage({ review, view, flow }) {
  const { sizes, text, height } = view;
  const { editor, title } = review;
  const target = targetLines(review);
  const last = Math.max(0, text.length - height);
  const start = editor === 'body' ? last : Math.min(review.textOffset, last);
  const edit = (field) => () => flow.set({ editor: field });
  return [
    h(Line, { key: 'published', bold: true }, target.published),
    target.source ? h(Line, { key: 'source' }, target.source) : null,
    h(Line, { key: 'base', color: 'muted' }, target.base),
    h(Line, { key: 'push' }, target.push),
    h(Gap, { key: 'gap' }),
    h(ScreenField, {
      key: 'title',
      label: 'Pull request title',
      value: editor === 'title' ? `${title.slice(6 - sizes.width)}▏` : title,
      focused: editor === 'title',
      onPress: edit('title'),
    }),
    h(Gap, { key: 'body-gap' }),
    h(Line, { key: 'body-label', color: editor === 'body' ? 'selected' : 'label', bold: true }, 'Description'),
    h(TextArea, { key: 'body', view, start, focused: editor === 'body', onPress: edit('body') }),
  ];
}

function Exclusion({ entry, marked, onPress }) {
  const hit = usePointer(true, onPress);
  const text = `${marked ? '›' : ' '} [${entry.manual ? 'Manual' : 'Automatic'}] ${entry.source}`;
  return h(
    Box,
    { ref: hit, flexShrink: 0 },
    // The mark keeps its column, which a fitted text would lose.
    h(
      Text,
      {
        color: semantic[marked ? 'selected' : 'label'],
        backgroundColor: background,
        bold: marked,
        wrap: 'truncate-end',
      },
      marked ? safeText(text) : fitText(safeText(text), 1_000),
    ),
  );
}

function ExcludedPage({ review, view, flow }) {
  const list = exclusions(review);
  const { height, sizes } = view;
  const first = Math.max(0, review.exclusion - height + 1);
  return [
    h(Line, { key: 'count', bold: true }, `${list.length} excluded ${list.length === 1 ? 'file' : 'files'}`),
    list.length ? h(Gap, { key: 'gap' }) : h(Line, { key: 'none', color: 'muted' }, 'All eligible files are included.'),
    list.slice(first, first + height).map((entry, offset) =>
      h(Exclusion, {
        key: entry.source,
        entry,
        marked: first + offset === review.exclusion,
        onPress: () => flow.set({ exclusion: first + offset }),
      }),
    ),
    list.length && !list[review.exclusion]?.manual
      ? h(Line, { key: 'automatic', color: 'muted' }, 'Automatic exclusions cannot be restored here.')
      : null,
  ];
}

const pageHints = {
  details: 'T / B: edit · [ ]: page description · Tab: switch view · S: continue',
  excluded: '↑/↓: select · Enter: include · [ ]: page · Tab: switch view',
};

function hintOf({ editor, page, picker }) {
  if (editor) return 'Tab / Esc: finish editing · Ctrl+U: clear field';
  if (pageHints[page]) return pageHints[page];
  if (picker) return 'Type to filter · ↑/↓: move · Enter: select · Esc: dismiss';
  return '/: find · ↑/↓: move · Enter: open · Space: exclude · [ ]: page';
}

function pageButtons(review, view, flow) {
  if (review.editor) return [];
  const excluded = review.page === 'excluded';
  const offset = excluded ? Math.max(0, review.exclusion - view.height + 1) : review.textOffset;
  const length = excluded ? exclusions(review).length : view.text.length;
  const turn = (step) => () => flow.set((now) => turnPage(now, view, step));
  return [
    offset > 0 && { label: 'Previous', onPress: turn(-1) },
    offset + view.height < length && { label: 'Next', onPress: turn(1) },
  ];
}

function reviewButtons(review, view, flow) {
  const files = review.page === 'files';
  const left = view.file && review.excluded.has(view.file.relative);
  const manual = review.page === 'excluded' && exclusions(review)[review.exclusion]?.manual;
  return [
    manual && { label: 'Include file', onPress: () => flow.set(includeFile) },
    ...pageButtons(review, view, flow),
    files &&
      view.excludable && {
        label: left ? 'Include file' : 'Exclude file',
        onPress: () => flow.set((now) => toggleFile(now, view.file)),
      },
    { label: 'Back', onPress: flow.back },
    canContinue(review) && { label: 'Continue', onPress: () => flow.review(true) },
  ].filter(Boolean);
}

function ReviewFooter({ review, view, flow }) {
  const blocked = blockedLine(review);
  const problem = problemOf(review);
  const clear = !blocked && !problem && !review.message;
  return [
    blocked ? h(Line, { key: 'blocked', color: 'danger', bold: true }, blocked) : null,
    problem ? h(Note, { key: 'problem', color: 'danger' }, problem) : null,
    review.message ? h(Note, { key: 'message', color: 'warning' }, review.message) : null,
    clear ? h(Gap, { key: 'gap' }) : null,
    h(Buttons, { key: 'buttons', buttons: reviewButtons(review, view, flow) }),
    h(Line, { key: 'hint', color: 'muted' }, hintOf(review)),
  ];
}

const tabs = [
  { page: 'files', label: 'Files' },
  { page: 'details', label: 'PR details' },
  { page: 'excluded', label: 'Excluded' },
];
const pages = { files: FilesPage, details: DetailsPage, excluded: ExcludedPage };

// The columns of the text of the last question, and of its frame.
const questionColumns = 60;
const questionTitle = 'CREATE PULL REQUEST';

function questionLines(review) {
  return [
    h(Text, { key: 'question', bold: true, color: semantic.primary }, 'Confirm publication'),
    ...publicationLines(review).map((text, index) => h(DialogLine, { key: index }, text)),
    review.message
      ? h(Text, { key: 'message', color: semantic.warning }, fitText(safeText(review.message), questionColumns))
      : null,
  ];
}

// The last question before the pull request, which `Enter` answers. It tells why GitHub refused the contribution.
function Publication({ review, flow }) {
  return h(
    Dialog,
    {
      title: questionTitle,
      tone: 'primary',
      kind: 'confirm',
      hint: null,
      closeLabel: 'Back',
      start: 1,
      passive: true,
      exits: 'interrupt',
      actions: [{ label: 'Create PR', bold: true, onActivate: flow.submit }],
      onClose: () => flow.set({ confirming: false, message: '' }),
    },
    questionLines(review),
  );
}

// The question stays alone while the contribution is sent.
export function SendingScreen({ review, sending }) {
  const frame = useAnimationFrame();
  return h(
    Screen,
    { title: questionTitle, width: questionColumns + paneColumns },
    questionLines(review),
    h(Text, { bold: true, color: semantic.selected }, `LOADING · ${sending}`),
    h(Text, { color: semantic.primary }, sleepingCat(frame)),
    h(Buttons, {
      buttons: [{ label: 'Back' }, { label: 'Create PR', active: true, disabled: true }],
    }),
  );
}

function ReviewPage({ request, review, view, flow }) {
  const anchor = useRef(null);
  const files = review.page === 'files' && view.file;
  const footer = h(ReviewFooter, { review, view, flow });
  const menu = review.picker && {
    items: view.found,
    index: review.picker.index,
    empty: 'No matching files',
    anchor,
    isOpen: true,
    close: () => flow.set({ picker: undefined }),
    choose: (index) => flow.set(openFile(view.found[index].key)),
    move: (step) =>
      flow.set(({ picker }) => ({
        picker: { ...picker, index: Math.max(0, Math.min(view.found.length - 1, picker.index + step)) },
      })),
  };
  return h(
    Screen,
    {
      title: 'REVIEW CONTRIBUTION',
      middle: files ? h(FilePanes, { review, view, flow }) : null,
      after: footer,
      menu: menu && h(SelectMenu, { menu }),
    },
    h(Line, { color: 'muted' }, identityLine(request)),
    h(Line, { color: 'primary', bold: true }, '2 / 3   Review your proposal'),
    h(Gap),
    h(Buttons, {
      buttons: tabs.map(({ page, label }) => ({
        label,
        active: page === review.page,
        onPress: () => flow.set(showPage(page)),
      })),
    }),
    h(Gap),
    h(pages[review.page], { review, view, flow, anchor }),
    files ? null : footer,
  );
}

export function ReviewScreen(page) {
  const { review, flow } = page;
  return h(
    Fragment,
    null,
    h(ReviewPage, page),
    review.confirming ? h(DashboardOverlay, null, h(Publication, { review, flow })) : null,
  );
}

export function SubmittedScreen({ request, url, onClose }) {
  return h(
    Screen,
    { title: 'PULL REQUEST CREATED', tone: 'success' },
    h(Line, { color: 'muted' }, identityLine(request)),
    h(Gap),
    h(DialogLine, null, url),
    h(Gap),
    h(Buttons, { buttons: [{ label: 'Close', active: true, onPress: onClose }] }),
  );
}
