import { Box, Text as InkText, useApp, useBoxMetrics, useFocus, useFocusManager } from 'ink';
import {
  createElement as h,
  Fragment,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useAnswerKeys } from './dialog-keys.js';
import { fitText, wrapText } from './layout.js';
import { useKeyboardOwners, usePanelRows } from './ownership.js';
import { usePointer } from './pointer.js';
import {
  DialogText,
  LoadingPublisher,
  LoadingVisible,
  OpenDialogs,
  ScrollContent,
  Text,
  useDashboardActive,
  useOpenPage,
  usePageTop,
  useRevealed,
} from './primitives.js';
import { useQuestionGate } from './question-gate.js';
import { safeText } from './safe-text.js';
import { hintLines, ShortcutsPanel } from './shortcuts.js';
import { useTerminalSize } from './size-gate.js';
import { DASHBOARD_THEME } from './theme.js';

const { semantic } = DASHBOARD_THEME;
const { background, foreground } = semantic.modal;

// The columns a dialog leaves on both sides together, inside the margins of the page.
const sideColumns = 2;
const frameColumns = 4;

function FrameEdge({ start, end, tone, width, children = '' }) {
  return h(
    InkText,
    { bold: true, color: semantic[tone], backgroundColor: background },
    `${start}${children}${'─'.repeat(Math.max(0, width - children.length - 2))}${end}`,
  );
}

// A frame with its title in the upper edge. The keys of the dialog have their own panel under it.
export function DialogFrame({ title, tone, width, hint, children }) {
  const inner = width - frameColumns;
  const text = useMemo(() => ({ color: foreground, width: inner }), [inner]);
  return h(
    Fragment,
    null,
    h(FrameEdge, { start: '┌', end: '┐', tone, width }, `─ ${fitText(safeText(title), width - 5)} `),
    h(
      Box,
      {
        flexDirection: 'column',
        flexShrink: 0,
        borderStyle: 'single',
        borderTop: false,
        borderBottom: false,
        borderColor: semantic[tone],
        borderBackgroundColor: background,
        paddingX: 1,
      },
      h(DialogText.Provider, { value: text }, children),
    ),
    h(FrameEdge, { start: '└', end: '┘', tone, width }),
    hint
      ? h(Fragment, null, h(InkText, null, ' '), h(ShortcutsPanel, { lines: hintLines(hint), width, tone, background }))
      : null,
  );
}

function ScrollHint({ position, limit }) {
  const arrows = ` ${position > 0 ? '↑' : ' '} ${position < limit ? '↓' : ' '}`;
  return h(InkText, { color: semantic.label }, `${arrows} Shift+↑/↓ scroll`);
}

function dialogTop(height, rows, pageTop) {
  const boundary = Math.min(pageTop, Math.max(0, rows - Math.min(height, 10)));
  return Math.max(boundary, Math.floor((rows - height) / 2));
}

// Places a dialog in the middle of the terminal, but below the controls of the page while at least ten rows are left
// to it, or in the middle of `room` rows. What does not fit scrolls as a whole. A dialog that knows its height is in its
// place from the first frame; another one is measured first. An open `menu` can be longer than the dialog.
export function DialogLayout({ width = 64, hidden, room, height: expected = 0, menu, onWheel, children }) {
  const { columns, rows: terminalRows } = useTerminalSize();
  const rows = room ?? terminalRows;
  const pageTop = usePageTop();
  const [height, setHeight] = useState(expected);
  const [scroll, setScroll] = useState({ position: 0, limit: 0 });
  const overflow = useMemo(
    () => (_overflows, position, limit) =>
      setScroll((current) =>
        current.position === position && current.limit === limit ? current : { position, limit },
      ),
    [],
  );
  const top = dialogTop(height, rows, room ? 0 : pageTop);
  const available = Math.max(1, rows - top);
  const clipped = height > available;
  const outer = dialogWidth(width, columns);
  const wheel = usePointer(Boolean(onWheel), onWheel, true);
  return h(
    Box,
    {
      ref: wheel,
      width: outer,
      marginTop: height ? top : 0,
      flexShrink: 0,
      flexDirection: 'column',
      alignSelf: 'center',
      backgroundColor: background,
      display: hidden ? 'none' : 'flex',
    },
    h(
      ScrollContent,
      { maxHeight: clipped ? available - 1 : available, silent: true, onOverflow: overflow },
      h(Measured, { onHeight: setHeight }, children),
    ),
    clipped ? h(ScrollHint, scroll) : null,
    menu,
  );
}

export function dialogWidth(width, columns) {
  return Math.max(20, Math.min(width, columns - sideColumns));
}

function Measured({ onHeight, children }) {
  const element = useRef(null);
  const { height } = useBoxMetrics(element);
  useLayoutEffect(() => {
    if (height) onHeight(height);
  }, [height, onHeight]);
  return h(Box, { ref: element, flexDirection: 'column', flexShrink: 0 }, children);
}

// One line of a list of choices, and under it what tells it from the others. The chosen one stays in view.
export function DialogOption({ label, details = [], selected, onPress }) {
  const hit = usePointer(Boolean(onPress), onPress);
  useRevealed(hit, selected, label);
  return h(
    Box,
    { ref: hit, flexDirection: 'column', flexShrink: 0 },
    h(
      InkText,
      { wrap: 'truncate-end', color: selected ? semantic.selected : foreground, bold: selected },
      `${selected ? '›' : ' '} ${safeText(label)}`,
    ),
    details.map((text, index) =>
      h(InkText, { key: index, color: foreground, dimColor: true, wrap: 'truncate-end' }, `  ${safeText(text)}`),
    ),
  );
}

// The drawing of a dialog button. `active` is the one Enter takes.
export function ButtonFace({ hit, label, tone = 'primary', active, focused = active, disabled }) {
  const behind = useContext(DialogText) ? background : undefined;
  const color = active && !disabled ? semantic[tone] : semantic[disabled ? 'muted' : 'neutral'];
  const text = label.toUpperCase();
  const edge = { color: active ? color : semantic.muted, backgroundColor: behind };
  const rule = '─'.repeat(text.length + 2);
  return h(
    Box,
    { ref: hit, flexDirection: 'column', flexShrink: 0 },
    h(InkText, edge, `╭${rule}╮`),
    h(InkText, { color, backgroundColor: behind, bold: active && focused }, `│ ${text} │`),
    h(InkText, edge, `╰${rule}╯`),
  );
}

export function ButtonRow({ right, children }) {
  const { width = 60 } = useContext(DialogText) ?? {};
  const labels = children.map(({ props }) => props.label);
  const needed = labels.reduce((sum, label) => sum + label.length + frameColumns + 1, -1);
  const layout =
    needed > width ? { flexDirection: 'column', alignItems: right ? 'flex-end' : 'flex-start' } : { gap: 1 };
  return h(Box, { flexShrink: 0, justifyContent: right ? 'flex-end' : 'flex-start', ...layout }, children);
}

// The buttons the arrows of a key go over, if `arrows` do. `sideways` leaves up and down to the body, and Shift to the
// scrolling.
function buttonStep({ shift, rightArrow, downArrow, leftArrow, upArrow }, { arrows, sideways }) {
  if (!arrows) return 0;
  const vertical = !sideways && !shift;
  return Number(Boolean(rightArrow || (vertical && downArrow))) - Number(Boolean(leftArrow || (vertical && upArrow)));
}

function DialogButton({ id, label, shortcut, tone, bold, disabled, hidden, onActivate, ...row }) {
  const { unfocused, passive, sideways, arrows, siblings } = row;
  const clickable = useDashboardActive() && !disabled && !hidden;
  const active = clickable && !passive;
  const owners = useKeyboardOwners();
  const { focus } = useFocusManager();
  const { isFocused } = useFocus({ id, isActive: active });
  const hit = usePointer(clickable, onActivate);
  useAnswerKeys(
    (input, key) => {
      if (owners?.size) return;
      if (shortcut && input.toLowerCase() === shortcut) return onActivate();
      if (!isFocused) return;
      const step = buttonStep(key, { arrows, sideways });
      if (step) return focus(siblings[(siblings.indexOf(id) + step + siblings.length) % siblings.length]);
      if (key.return || input === ' ') onActivate();
    },
    { isActive: active },
  );
  // A hidden button keeps its place in the order of Tab.
  if (hidden) return null;
  return h(ButtonFace, { hit, label, tone, disabled, active: isFocused || unfocused, focused: isFocused || bold });
}

// The buttons of a dialog. The one at `start` has the focus when they appear, or the first control of the body when
// there is no `start`.
function DialogButtons({ buttons, right, start, passive, sideways, arrows }) {
  const id = useId();
  const { activeId, focus, focusNext } = useFocusManager();
  const ids = buttons.map((_button, index) => `${id}${index}`);
  const enabled = ids.filter((_id, index) => !buttons[index].disabled && !buttons[index].hidden);
  const bodyFirst = typeof start !== 'number';
  const first = enabled[start] ?? enabled[0];
  useEffect(() => {
    if (passive) return;
    if (bodyFirst) focusNext();
    else if (first) focus(first);
    // Only when the buttons appear.
  }, []);
  return h(ButtonRow, {
    right,
    children: buttons.map((button, index) =>
      h(DialogButton, {
        ...button,
        key: button.label,
        id: ids[index],
        siblings: enabled,
        passive,
        sideways,
        arrows,
        unfocused: !activeId && !bodyFirst && ids[index] === first,
      }),
    ),
  });
}

// The arrows go round the buttons, or stop at the first and the last when they are `bounded`.
function nextButton(marked, step, count, bounded) {
  return bounded ? Math.max(0, Math.min(count - 1, marked + step)) : (marked + step + count) % count;
}

// The buttons of a question: the arrows mark one, and Enter takes it. Tab does nothing, nor Space without `space`, so
// that neither accepts a change by accident. Whoever gives `marked` moves it. Nothing answers before the user can see it.
function QuestionButtons({ buttons, right, start, sideways, space, bounded, marked: given }) {
  useQuestionGate();
  const [chosen, mark] = useState(start);
  const marked = given ?? chosen;
  const active = useDashboardActive();
  const owners = useKeyboardOwners();
  useAnswerKeys(
    (input, key) => {
      if (owners?.size) return;
      const typed = buttons.find(({ shortcut }) => shortcut && input.toLowerCase() === shortcut);
      if (typed) return typed.onActivate();
      const step = buttonStep(key, { arrows: given === undefined, sideways });
      if (step) return mark(nextButton(marked, step, buttons.length, bounded));
      if (key.return || (space && input === ' ')) buttons[marked].onActivate();
    },
    { isActive: active },
  );
  return h(ButtonRow, {
    right,
    children: buttons.map(({ label, tone, onActivate }, index) =>
      h(QuestionButton, { key: label, label, tone, active: active && index === marked, onActivate }),
    ),
  });
}

function QuestionButton({ onActivate, ...face }) {
  const hit = usePointer(useDashboardActive(), onActivate);
  return h(ButtonFace, { hit, ...face });
}

function DialogActions({ question, ...props }) {
  return h(question ? QuestionButtons : DialogButtons, { ...props, ...question });
}

// Ctrl+C belongs to the last dialog opened. Without `cancel` it leaves.
export function useDialogCancel(cancel) {
  const dialogs = useContext(OpenDialogs);
  useLayoutEffect(() => {
    if (!dialogs) return;
    const entry = { cancel };
    dialogs.current.push(entry);
    return () => {
      dialogs.current = dialogs.current.filter((dialog) => dialog !== entry);
    };
  }, [cancel, dialogs]);
}

// As in the legacy TUI, `q` and Ctrl+C leave from a dialog of options, N and Ctrl+C cancel a confirmation, where `q`
// does nothing, and any other dialog only closes. `exits` makes another dialog leave on Ctrl+C, and on `q` when it is
// `quit`. `declines` is whether N closes it.
function useDialogKeys({ kind, onClose, exits, declines }) {
  const owners = useKeyboardOwners();
  const { exit } = useApp();
  const leaves = kind === 'options' || exits === 'quit';
  const letters = { q: leaves ? exit : undefined, n: declines ? onClose : undefined };
  useDialogCancel(leaves || exits ? undefined : onClose);
  useAnswerKeys((input, key) => {
    const held = [...(owners ?? [])];
    if (key.escape && !held.some(({ handlesEscape }) => handlesEscape)) return onClose?.();
    if (!held.length) letters[input.toLocaleLowerCase()]?.();
  });
}

export const confirmHint = 'ENTER CONFIRM · Y/N SHORTCUTS · ←/→ CHOOSE';
const dialogHints = {
  confirm: confirmHint,
  close: 'ENTER / ESC CLOSE',
  options: 'TAB MOVE · ENTER CHOOSE · ESC BACK',
};

function dialogButtons({ kind, actions, closeLabel, onClose }) {
  const close = onClose ? [{ label: closeLabel, onActivate: onClose }] : [];
  // Cancel comes first in a confirmation.
  if (kind === 'confirm') return [...close, ...actions];
  const buttons = [...actions, ...close];
  return kind === 'options' ? buttons.map((button) => ({ tone: 'selected', ...button })) : buttons;
}

function dialogKind({ kind, actions, onClose }) {
  if (kind) return kind;
  return onClose && !actions.length ? 'close' : undefined;
}

// What is drawn over a dialog is as wide as its text.
function DialogMenu({ outer, children }) {
  return h(DialogText.Provider, { value: { width: outer - frameColumns } }, children);
}

// `actions` are the buttons beside the one that closes the dialog: `{ label, shortcut, tone, bold, disabled, onActivate }`.
// `start` is the button that has the focus first. `hint` replaces the usual keys, and null leaves them out; `footer` comes
// under the buttons, which `right` moves to the right edge, and `menu` is drawn over the dialog. `passive` buttons only
// take clicks: whoever opened the dialog handles its keys. A `question` only takes the keys of QuestionButtons, and holds
// their options. `onWheel` is what the wheel does over a dialog that fits.
export function Dialog({
  title,
  subtitle,
  closeLabel,
  kind,
  tone = 'selected',
  width = 64,
  actions = [],
  start = kind === 'options' ? undefined : 0,
  hint,
  footer,
  menu,
  passive,
  right = kind !== 'confirm',
  sideways,
  question,
  onWheel,
  exits,
  declines = kind === 'confirm',
  onClose,
  children,
}) {
  useDialogKeys({ kind, onClose, exits, declines });
  const { columns } = useTerminalSize();
  const waiting = useContext(LoadingVisible);
  const shape = dialogKind({ kind, actions, onClose });
  const buttons = dialogButtons({
    kind,
    actions,
    onClose,
    closeLabel: closeLabel ?? (shape === 'close' ? 'Close' : 'Cancel'),
  });
  const outer = dialogWidth(width, columns);
  return h(
    DialogLayout,
    { width, hidden: waiting, onWheel, menu: h(DialogMenu, { outer }, menu) },
    h(
      DialogFrame,
      { title, tone, width: outer, hint: hint === undefined ? dialogHints[shape] : hint },
      subtitle ? h(Text, null, subtitle) : null,
      children,
      buttons.length
        ? h(DialogActions, {
            key: kind === 'options' ? title : `${title}:${buttons.map(({ label }) => label).join()}`,
            buttons,
            right,
            start,
            passive,
            sideways,
            arrows: kind !== 'options',
            question,
          })
        : null,
      footer,
    ),
  );
}

const dreams = [
  ['', 'z'],
  [' z', ''],
  ['   Z', ''],
  ['    z', ''],
];
const catWidth = 16;

// The cat of a wait, on one line.
export function sleepingCat(frame) {
  const phase = frame % dreams.length;
  const [upper, lower] = dreams[phase];
  return `(-.-) ${' '.repeat(phase)}${(upper || lower).trimStart()}`;
}

export function useAnimationFrame(animate = true, interval = 450) {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (!animate) return;
    const timer = setInterval(() => setFrame((value) => value + 1), interval);
    return () => clearInterval(timer);
  }, [animate, interval]);
  return frame;
}

function LoadingModal({ message, room, interval }) {
  const { columns } = useTerminalSize();
  const [upper, lower] = dreams[useAnimationFrame(true, interval) % dreams.length];
  const width = dialogWidth(72, columns);
  const inner = width - frameColumns;
  const margin = ' '.repeat(Math.floor((inner - catWidth) / 2));
  const cat = [` /\\_/\\     ${upper}`, `(-.-  )___ ${lower}`, ' (___/____)'];
  const lines = wrapText(safeText(message), inner);
  return h(
    DialogLayout,
    { width, room, height: lines.length + cat.length + 2 },
    h(
      DialogFrame,
      { title: 'LOADING', tone: 'selected', width },
      lines.map((line, index) => h(InkText, { key: index, bold: true, color: semantic.selected }, line)),
      cat.map((line) => h(InkText, { key: line.trim(), color: semantic.primary }, margin + line)),
    ),
  );
}

// The first row a wait may cover on the pages where it stays between the filters and the shortcuts.
const loadingTops = { catalogs: 17 };

function LoadingLayer({ message, interval, centered }) {
  const { columns, rows } = useTerminalSize();
  const page = useOpenPage();
  const pageTop = usePageTop();
  const panelRows = usePanelRows();
  const covered = page === 'inventory' ? pageTop : loadingTops[page];
  const top = centered ? undefined : covered;
  const area = top ? { top, height: rows - top - (panelRows?.current ?? 0) } : { top: 0, height: rows };
  return h(
    Box,
    { position: 'absolute', left: 0, width: columns, flexDirection: 'column', ...area },
    h(LoadingModal, { message, interval, room: top && area.height }),
  );
}

// A wait covers the page, and the dialog or the full screen view it belongs to. The cat moves at each `interval`. A full
// screen view has no controls to leave in view: its wait is `centered`.
export function Busy({ interval, centered, children }) {
  const publish = useContext(LoadingPublisher);
  const message = [children].flat().join('');
  useLayoutEffect(() => {
    if (!publish) return;
    publish(h(LoadingLayer, { message, interval, centered }));
    return () => publish(null);
  }, [centered, interval, message, publish]);
  return publish ? null : h(LoadingModal, { message, interval });
}
