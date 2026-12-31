import { Text } from 'ink';
import { createElement as h, useContext, useMemo, useState } from 'react';

import { useAnswerKeys, verticalStep } from '../dashboard/dialog-keys.js';
import { Dialog, DialogOption, dialogWidth } from '../dashboard/dialog.js';
import { fitText, wrapText } from '../dashboard/layout.js';
import { isUnseen, useKeyboardOwners } from '../dashboard/ownership.js';
import { DialogText, usePageTop } from '../dashboard/primitives.js';
import { safeText } from '../dashboard/safe-text.js';
import { useTerminalSize } from '../dashboard/size-gate.js';
import { DASHBOARD_THEME } from '../dashboard/theme.js';

const { semantic } = DASHBOARD_THEME;
const dialogColumns = 64;
const frameColumns = 4;
// The rows of the frame, the page number and the buttons around the text, and those of the keys under them.
const frameRows = 7;
const panelRows = 7;

function useTextWidth() {
  return dialogWidth(dialogColumns, useTerminalSize().columns) - frameColumns;
}

// A line of a dialog, cut unless it `wraps`.
export function DialogLine({ children, wraps, ...style }) {
  const { width } = useContext(DialogText);
  const text = safeText(children);
  const lines = wraps ? wrapText(text, width) : [fitText(text, width)];
  return lines.map((line, index) => h(Text, { key: index, color: semantic.modal.foreground, ...style }, line));
}

function wrappedLines(lines, width) {
  return lines.flatMap((line) => line.split(/\r?\n/)).flatMap((text) => wrapText(safeText(text), width));
}

// The keys under the dialog, on its last page and on the others.
function panelHint(pages, last, action) {
  if (!last) return 'PGUP / PGDN PAGE · ESC BACK';
  const keys = action ? '←/→ CHOOSE · ENTER CONFIRM · Y/N SHORTCUTS' : 'ENTER / ESC CLOSE';
  return pages > 1 ? `PGUP / PGDN PAGE · ${keys}` : keys;
}

const pageStep = (key) => Number(Boolean(key.pageDown)) - Number(Boolean(key.pageUp)) || verticalStep(key);

const dim = (text, key) => h(Text, { key, color: semantic.modal.foreground, dimColor: true }, text);

// The lines of the page shown, and where it is among the others.
function useReviewPages(lines, panel) {
  const { rows } = useTerminalSize();
  const width = useTextWidth();
  const size = Math.max(1, rows - usePageTop() - frameRows - (panel ? panelRows : 0));
  const text = useMemo(() => wrappedLines(lines, width), [lines, width]);
  const [turned, turn] = useState(0);
  const pages = Math.max(1, Math.ceil(text.length / size));
  const page = Math.min(turned, pages - 1);
  const move = (step) => turn(Math.max(0, Math.min(pages - 1, page + step)));
  return { shown: text.slice(page * size, (page + 1) * size), page, pages, last: page === pages - 1, move };
}

const marksOther = ({ leftArrow, rightArrow, tab }) => leftArrow || rightArrow || tab;

// The pages, and whether the action is marked. As in the legacy TUI, a review with a panel keeps its mark while its pages
// are turned; without one, a key that turns them goes back to Cancel.
function useReview({ lines, panel, action }) {
  const { move, ...pages } = useReviewPages(lines, panel);
  const [marked, mark] = useState(false);
  const owners = useKeyboardOwners();
  const turn = (step) => {
    move(step);
    if (!panel) mark(false);
  };
  useAnswerKeys((_input, key) => {
    if (isUnseen(owners)) return;
    const step = pageStep(key);
    if (step) turn(step);
    else if (marksOther(key)) mark(!marked && Boolean(panel || (action && pages.last)));
  });
  return { ...pages, turn, marked: Number(Boolean(marked && action && pages.last)) };
}

// What a dialog without a panel tells under its text and under its buttons.
function pageNumber({ page, pages }, panel) {
  if (pages === 1) return null;
  return dim(`Page ${page + 1}/${pages}${panel ? '' : ' · ↑↓ / PgUp / PgDn'}`, 'page');
}

// Where the keys of the dialog are told: in their panel, or in a line under the buttons.
function reviewKeys({ action, panel }, { pages, last }) {
  if (panel) return { hint: panelHint(pages, last, action) };
  return { hint: null, footer: action && pages === 1 ? dim('←/→ choose · Y / Esc') : null };
}

// Its `action` can only be chosen on the last page. A result has none, and only closes.
function reviewButtons({ action, panel, onAccept }, { last }) {
  return {
    closeLabel: action || !(last || panel) ? 'Cancel' : 'Close',
    actions: action && last ? [{ ...action, shortcut: 'y', onActivate: onAccept }] : [],
  };
}

function ReviewPages(props) {
  const { title, tone, panel, exits, right = true, onClose } = props;
  const pages = useReview(props);
  return h(
    Dialog,
    {
      title,
      tone,
      kind: 'confirm',
      right,
      question: { space: true, marked: pages.marked },
      onWheel: pages.pages > 1 ? pages.turn : undefined,
      exits,
      onClose,
      ...reviewButtons(props, pages),
      ...reviewKeys(props, pages),
    },
    pages.shown.map((line, index) => h(Text, { key: index, color: semantic.modal.foreground }, line || ' ')),
    pageNumber(pages, panel),
  );
}

// A review, page by page when it is long.
export function PluginReview(props) {
  // Each question starts from its first page, on Cancel.
  return h(ReviewPages, { key: props.title, ...props });
}

function choiceStep(key) {
  if (key.leftArrow || (key.tab && key.shift)) return -1;
  return Number(Boolean(key.rightArrow || key.tab)) || verticalStep(key);
}

// One choice among several: `options` holds the label of each, and the details that tell it from the others. `note`
// comments the marked one, `cut` keeps the prompt on one line, and `keys` replaces the usual hint.
export function ChoiceDialog({ title, prompt, cut, options, note, keys, onChoose, onClose }) {
  const [index, mark] = useState(0);
  const width = useTextWidth() - 2;
  useAnswerKeys((input, key) => {
    const step = choiceStep(key);
    if (step) return mark((index + step + options.length) % options.length);
    if (key.return || input === ' ') onChoose(index);
  });
  return h(
    Dialog,
    {
      title,
      closeLabel: 'Cancel',
      start: null,
      passive: true,
      exits: 'interrupt',
      hint: null,
      footer: dim(keys ?? '↑↓ select · Enter continue · Esc cancel'),
      onClose,
    },
    (cut ? [fitText(safeText(prompt), width + 2)] : wrappedLines([prompt], width)).map((line) =>
      h(Text, { key: line, color: semantic.modal.foreground }, line),
    ),
    options.map(({ label, details = [] }, position) => {
      const [first, ...others] = details.length ? wrapText(safeText(label), width) : [fitText(safeText(label), width)];
      return h(DialogOption, {
        key: position,
        label: first,
        details: [...others, ...wrappedLines(details, width)],
        selected: position === index,
        onPress: () => onChoose(position),
      });
    }),
    note?.(index) &&
      wrappedLines([note(index)], width + 2).map((line) =>
        h(Text, { key: line, color: semantic.modal.foreground }, line),
      ),
  );
}
