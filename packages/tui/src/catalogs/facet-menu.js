import { Box, measureElement, Text, useFocus, useFocusManager, useInput } from 'ink';
import { createElement as h, useId, useLayoutEffect, useState } from 'react';

import { useMarkedFocus } from '../dashboard/focus.js';
import { controlWidth, sortWidth } from '../dashboard/layout.js';
import { useKeyboardOwner, useKeyboardOwners } from '../dashboard/ownership.js';
import { usePointer, usePointerLayer } from '../dashboard/pointer.js';
import { Control, safeText, useDashboardActive } from '../dashboard/primitives.js';
import { useTerminalSize } from '../dashboard/size-gate.js';
import { DASHBOARD_THEME } from '../dashboard/theme.js';

const { semantic } = DASHBOARD_THEME;
const maxOptions = 5;

// Over the lower edge of its control; moved up when the terminal has no room below.
function menuPlace(anchor, origin, { columns, rows }, labels) {
  const longest = Math.max(...labels.map((label) => label.length));
  const width = Math.min(columns, Math.max(anchor.width, Math.min(32, longest + 7)));
  const edge = anchor.y + anchor.height - 1;
  const count = Math.min(maxOptions, labels.length, Math.max(1, rows - edge - 2));
  return {
    width,
    count,
    left: Math.min(anchor.x - origin.x, columns - width),
    top: Math.min(edge, rows - count - 2) - origin.y,
  };
}

function samePlace(left, right) {
  return ['left', 'top', 'width', 'count'].every((side) => left?.[side] === right[side]);
}

function optionStyle(active, checked) {
  if (active) return { color: semantic.selectedForeground, backgroundColor: semantic.selected, bold: true };
  const color = checked ? semantic.success : semantic.modal.foreground;
  return { color, backgroundColor: semantic.modal.background, bold: checked };
}

function MenuOption({ label, active, checked, width }) {
  const marker = ` ${active ? '›' : ' '} ${checked ? '✓' : ' '} `;
  const room = width - marker.length;
  const text = label.length > room ? `${label.slice(0, Math.max(0, room - 1))}…` : label;
  return h(Text, { ...optionStyle(active, checked), wrap: 'truncate-end' }, `│${marker}${text.padEnd(room)}│`);
}

function FacetMenu({ anchor, labels, index, checked, onChoose, onDismiss }) {
  const screen = useTerminalSize();
  const [place, setPlace] = useState();
  const count = place?.count ?? 0;
  const first = Math.max(0, Math.min(index - count + 1, labels.length - count));
  const element = usePointerLayer({
    // Line 0 is the frame's top edge.
    onClick: (line) => (line > 0 && line <= count ? onChoose(first + line - 1) : onDismiss()),
  });
  useLayoutEffect(() => {
    const next = menuPlace(measureElement(anchor.current), measureElement(element.current.parentNode), screen, labels);
    if (!samePlace(place, next)) setPlace(next);
  });
  const frame = place && {
    left: place.left,
    top: place.top,
    width: place.width,
  };
  const edge = (start, end) =>
    place &&
    h(
      Text,
      { color: semantic.primary, backgroundColor: semantic.modal.background },
      `${start}${'─'.repeat(place.width - 2)}${end}`,
    );
  return h(
    Box,
    { ref: element, position: 'absolute', flexDirection: 'column', ...frame },
    edge('╭', '╮'),
    labels.slice(first, first + count).map((label, offset) =>
      h(MenuOption, {
        key: label,
        label: safeText(label),
        active: first + offset === index,
        checked: first + offset === checked,
        width: place.width - 2,
      }),
    ),
    edge('╰', '╯'),
  );
}

// A control with a `focusId` takes part in Tab order and opens from the keyboard.
export function FacetControl({ label, value, width, arrow, focused = false, focusId, active, onActivate }) {
  const owners = useKeyboardOwners();
  const { isFocused } = useFocus({ isActive: Boolean(focusId) && active, id: focusId });
  const marked = useMarkedFocus(isFocused);
  const { focus } = useFocusManager();
  const activate = onActivate && (() => onActivate(hit));
  const click =
    activate &&
    (() => {
      if (focusId) focus(focusId);
      activate();
    });
  const hit = usePointer(Boolean(activate), click);
  useInput(
    (input, key) => {
      if ((key.return || input === ' ') && !owners?.size) activate?.();
    },
    { isActive: isFocused },
  );
  return h(Control, { label, value, focused: marked || focused, hit, width, arrow });
}

// A filter that opens its menu with `open`, from `useFacetMenu`.
export function FilterControl({ facet, value, open }) {
  const focusId = useId();
  const active = useDashboardActive();
  const shown = value || `All ${facet.values}`;
  return h(FacetControl, {
    label: facet.label,
    value: shown,
    arrow: true,
    width: controlWidth(facet.label, shown),
    focusId,
    active,
    onActivate: active ? (anchor) => open(facet, anchor, focusId) : undefined,
  });
}

// The order of a list: Enter, Space or a click takes the next one. `alone` is the only control beside the search.
export function SortControl({ id, value, options, alone, onChange }) {
  const ownId = useId();
  const active = useDashboardActive();
  const { columns } = useTerminalSize();
  const index = options.findIndex((option) => option.value === value);
  const { label } = options[index];
  return h(FacetControl, {
    label: 'Sort by',
    value: label,
    width: sortWidth(label, columns, alone),
    focusId: id ?? ownId,
    active,
    onActivate: active ? () => onChange(options[(index + 1) % options.length].value) : undefined,
  });
}

export function handleMenuInput(input, key, { count, index, move, choose, dismiss }) {
  if (key.upArrow || key.downArrow) return move((index + (key.downArrow ? 1 : count - 1)) % count);
  if (key.return || input === ' ') return choose(index);
  if (key.escape || key.tab) dismiss(key.escape);
}

// The menu of one facet at a time. It owns the keyboard while it is open: the screen passes its keys to
// `handleMenuInput` with `input`.
export function useFacetMenu(view, values, choose) {
  const [menu, setMenu] = useState(null);
  const { focus } = useFocusManager();
  const close = () => setMenu(null);
  useKeyboardOwner(Boolean(menu), { close });
  const open = (facet, anchor, focusId) => {
    const index = Math.max(0, ['', ...values[facet.values]].indexOf(view[facet.field]));
    // Ink drops focus on Escape; the control gets it back.
    setMenu({ facet, anchor, index, focusId });
  };
  if (!menu) return { open };
  const { facet, anchor, index, focusId } = menu;
  const choices = ['', ...values[facet.values]];
  const chooseOption = (position) => {
    choose(facet, choices[position]);
    close();
  };
  const element = h(FacetMenu, {
    anchor,
    index,
    labels: choices.map((value) => value || `All ${facet.values}`),
    checked: choices.indexOf(view[facet.field]),
    onChoose: chooseOption,
    onDismiss: close,
  });
  const input = {
    index,
    count: choices.length,
    move: (position) => setMenu({ ...menu, index: position }),
    choose: chooseOption,
    // Tab goes on to the next control instead.
    dismiss: (refocus) => {
      close();
      if (refocus && focusId) focus(focusId);
    },
  };
  return { open, element, input };
}
