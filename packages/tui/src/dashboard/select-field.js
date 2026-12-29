import { Box, measureElement, Text, useFocus, useFocusManager } from 'ink';
import { createElement as h, Fragment, useContext, useLayoutEffect, useRef, useState } from 'react';

import { useAnswerKeys, verticalStep } from './dialog-keys.js';
import { fitText } from './layout.js';
import { useKeyboardOwner } from './ownership.js';
import { usePointer, usePointerLayer } from './pointer.js';
import { DialogText, useDashboardActive } from './primitives.js';
import { safeText } from './safe-text.js';
import { useTerminalSize } from './size-gate.js';
import { DASHBOARD_THEME } from './theme.js';

// A field of a dialog that opens a list, which `SelectMenu` draws as the `menu` of the dialog.

const { semantic } = DASHBOARD_THEME;
const { background, foreground } = semantic.modal;
// The columns of a frame and its padding.
const frameColumns = 4;

export function FieldLabel({ focused, color, children }) {
  return h(Text, { bold: true, color, backgroundColor: background }, `${focused ? '› ' : ''}${children}`);
}

// The open list and its marked line. `start` is the line marked first. `onChoose` takes a line, then the list closes
// unless it is `multiple`.
export function useSelectMenu({ items, start = 0, multiple = false, onChoose }) {
  const [index, mark] = useState(null);
  const anchor = useRef(null);
  const close = () => mark(null);
  return {
    items,
    index,
    multiple,
    anchor,
    isOpen: index !== null,
    close,
    toggle: () => mark(index === null ? start : null),
    move: (step) => mark(Math.max(0, Math.min(items.length - 1, index + step))),
    choose(position) {
      mark(multiple ? position : null);
      onChoose(position);
    },
  };
}

function menuKey(input, key, menu, refocus) {
  if (key.escape || key.tab) {
    menu.close();
    // Ink drops the focus on Escape.
    if (key.escape) refocus();
    return;
  }
  const step = verticalStep(key);
  if (step) return menu.move(step);
  if (input === ' ' || (key.return && !menu.multiple)) menu.choose(menu.index);
}

function arrowOf({ items, multiple, isOpen }) {
  if (items.length < 2 && !multiple) return '';
  return isOpen ? '▴' : '▾';
}

// A field with nothing to choose from only shows its value.
export function SelectField({ id, label, value, menu }) {
  const arrow = arrowOf(menu);
  const enabled = Boolean(arrow);
  const { isFocused } = useFocus({ id, isActive: useDashboardActive() && enabled });
  const { focus } = useFocusManager();
  const { width } = useContext(DialogText);
  // The list keeps Escape for itself.
  useKeyboardOwner(menu.isOpen, { close: menu.close });
  const click = usePointer(enabled, () => {
    focus(id);
    menu.toggle();
  });
  useAnswerKeys(
    (input, key) => {
      if (menu.isOpen) return menuKey(input, key, menu, () => focus(id));
      if (key.return || input === ' ') menu.toggle();
    },
    { isActive: isFocused || menu.isOpen },
  );
  const inner = width - frameColumns;
  const borderColor = semantic[isFocused ? 'primary' : 'muted'];
  return h(
    Fragment,
    null,
    h(FieldLabel, { focused: isFocused, color: semantic[isFocused ? 'primary' : 'label'] }, label),
    h(
      Box,
      { ref: click, flexShrink: 0 },
      h(
        Box,
        {
          ref: menu.anchor,
          flexGrow: 1,
          borderStyle: 'round',
          borderColor,
          borderBackgroundColor: background,
          paddingX: 1,
        },
        h(
          Text,
          { color: semantic.label, backgroundColor: background },
          `${fitText(safeText(value), inner - 1)}${arrow}`.padEnd(inner),
        ),
      ),
    ),
  );
}

// A detail that does not fit beside its label takes a second row, on every line.
function lineRowsOf(items, inner) {
  return items.some(({ label, detail }) => detail && label.length + detail.length + 5 > inner) ? 2 : 1;
}

// Where an open list goes: under its field, or over it where there is more room. One that is still too long shows the
// lines around the marked one.
function menuPlace({ items, index }, field, rows, inner) {
  const wantedRows = lineRowsOf(items, inner);
  const wanted = Math.max(1, items.length * wantedRows) + 2;
  const under = rows - field.y - field.height;
  const over = under < wanted && field.y > under;
  const room = Math.max(3, over ? field.y : under) - 2;
  const lineRows = Math.min(wantedRows, room);
  const count = Math.min(items.length, Math.floor(room / lineRows));
  const first = Math.max(0, Math.min(index - count + 1, items.length - count));
  const height = Math.max(1, count * lineRows) + 2;
  return { y: over ? field.y - height : field.y + field.height, first, count, lineRows };
}

function MenuLine({ item, marked, inner, lineRows }) {
  const { label, detail = '', color = foreground } = item;
  const style = { backgroundColor: background, color: marked ? semantic.selected : color };
  const row = (text) => `│ ${text.padEnd(inner)} │`;
  const text = lineRows === 1 && detail ? `${label} · ${detail}` : label;
  return h(
    Fragment,
    null,
    h(Text, { ...style, bold: marked }, row(`${marked ? '› ' : '  '}${fitText(safeText(text), inner - 2)}`)),
    lineRows === 2 ? h(Text, { ...style, dimColor: !marked }, row(`  ${fitText(safeText(detail), inner - 2)}`)) : null,
  );
}

// Drawn over the dialog, beside its field. `empty` is what a list without lines says.
function OpenMenu({ menu }) {
  const { items, empty } = menu;
  const { width } = useContext(DialogText);
  const { rows } = useTerminalSize();
  const [field, setField] = useState();
  const inner = width - frameColumns;
  const place = field && menuPlace(menu, field, rows, inner);
  const element = usePointerLayer({
    // Line 0 is the upper edge.
    onClick: (line) => {
      const position = Math.floor((line - 1) / place.lineRows);
      if (line > 0 && position < place.count) menu.choose(place.first + position);
    },
    onWheel: menu.move,
    onOutside: menu.close,
  });
  useLayoutEffect(() => {
    const { y, height } = measureElement(menu.anchor.current);
    setField((current) => (current?.y === y && current.height === height ? current : { y, height }));
  });
  const parent = field && measureElement(element.current.parentNode).y;
  const edge = (start, end, more) =>
    h(
      Text,
      { color: semantic.primary, backgroundColor: background },
      `${start}${'─'.repeat(width - 2 - more.length)}${more}${end}`,
    );
  return h(
    Box,
    { ref: element, position: 'absolute', top: field && place.y - parent, left: 2, flexDirection: 'column' },
    field &&
      h(
        Box,
        { flexDirection: 'column' },
        edge('╭', '╮', place.first ? ' ↑ ' : ''),
        items.length
          ? null
          : h(
              Text,
              { backgroundColor: background, color: semantic.muted },
              `│ ${fitText(empty, inner).padEnd(inner)} │`,
            ),
        items.slice(place.first, place.first + place.count).map((item, offset) =>
          h(MenuLine, {
            key: item.key ?? place.first + offset,
            item,
            marked: place.first + offset === menu.index,
            inner,
            lineRows: place.lineRows,
          }),
        ),
        edge('╰', '╯', place.first + place.count < items.length ? ' ↓ ' : ''),
      ),
  );
}

export function SelectMenu({ menu }) {
  return menu.isOpen ? h(OpenMenu, { menu }) : null;
}
