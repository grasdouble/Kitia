import { Box, measureElement, Text, useFocus, useFocusManager, useInput } from 'ink';
import { createElement as h, useLayoutEffect, useState } from 'react';

import { useKeyboardOwner, useKeyboardOwners } from '../dashboard/ownership.js';
import { usePointer, usePointerLayer } from '../dashboard/pointer.js';
import { safeText } from '../dashboard/primitives.js';
import { useTerminalSize } from '../dashboard/size-gate.js';
import { DASHBOARD_THEME } from '../dashboard/theme.js';
import { useResourceWindow } from '../dashboard/workspace.js';

const { semantic } = DASHBOARD_THEME;
const maxOptions = 5;

// Under its control; moved up, and shortened, when the terminal has no room below.
function menuPlace(anchor, origin, { columns, rows }, labels) {
  const longest = Math.max(...labels.map((label) => label.length));
  const width = Math.min(columns, Math.max(anchor.width, Math.min(32, longest + 7)));
  const below = anchor.y + anchor.height;
  const count = Math.min(maxOptions, labels.length, Math.max(1, rows - below - 2));
  return {
    width,
    count,
    left: Math.min(anchor.x, columns - width) - origin.x,
    top: Math.min(below, rows - count - 2) - origin.y,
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
  const text = ` ${active ? '›' : ' '} ${checked ? '✓' : ' '} ${label}`;
  return h(Text, { ...optionStyle(active, checked), wrap: 'truncate-end' }, text.padEnd(width));
}

function FacetMenu({ anchor, labels, index, checked, onChoose, onDismiss }) {
  const screen = useTerminalSize();
  const [place, setPlace] = useState();
  const count = place?.count ?? 0;
  const first = useResourceWindow(index, count, labels.length);
  const element = usePointerLayer({
    // Line 0 is the frame's top edge.
    onClick: (line) => (line > 0 && line <= count ? onChoose(first + line - 1) : onDismiss()),
    onOutside: onDismiss,
  });
  useLayoutEffect(() => {
    const next = menuPlace(measureElement(anchor.current), measureElement(element.current.parentNode), screen, labels);
    if (!samePlace(place, next)) setPlace(next);
  });
  const frame = place && {
    left: place.left,
    top: place.top,
    width: place.width,
    borderStyle: 'round',
    borderColor: semantic.primary,
    backgroundColor: semantic.modal.background,
  };
  return h(
    Box,
    { ref: element, position: 'absolute', flexDirection: 'column', ...frame },
    labels.slice(first, first + count).map((label, offset) =>
      h(MenuOption, {
        key: label,
        label: safeText(label),
        active: first + offset === index,
        checked: first + offset === checked,
        width: place.width - 2,
      }),
    ),
  );
}

// A control with a `focusId` takes part in Tab order and opens from the keyboard.
export function FacetControl({ label, value, width = 17, focusId, active, onActivate }) {
  const owners = useKeyboardOwners();
  const { isFocused } = useFocus({ isActive: Boolean(focusId) && active, id: focusId });
  const activate = onActivate && (() => onActivate(hit));
  const hit = usePointer(Boolean(activate), activate);
  useInput(
    (input, key) => {
      if ((key.return || input === ' ') && !owners?.size) activate?.();
    },
    { isActive: isFocused },
  );
  const color = isFocused ? semantic.primary : semantic.muted;
  return h(
    Box,
    { ref: hit, flexDirection: 'column', width: width ?? undefined, flexShrink: 1, flexGrow: width ? undefined : 1 },
    h(Text, { color }, isFocused ? `› ${label}` : label),
    h(Box, { borderStyle: 'round', borderColor: color, paddingX: 1 }, h(Text, { wrap: 'truncate-end' }, value)),
  );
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
  const { activeId, focus } = useFocusManager();
  const close = () => setMenu(null);
  useKeyboardOwner(Boolean(menu), { close });
  const open = (facet, anchor, focusId) => {
    const index = Math.max(0, ['', ...values[facet.values]].indexOf(view[facet.field]));
    // Ink drops focus on Escape; a control that had it gets it back.
    setMenu({ facet, anchor, index, focusId: activeId === focusId ? focusId : undefined });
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
    dismiss: (refocus) => {
      close();
      if (refocus && focusId) focus(focusId);
    },
  };
  return { open, element, input };
}
