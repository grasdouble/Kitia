import { Box, Text } from 'ink';
import { createElement as h } from 'react';

import { usePointer } from '../dashboard/pointer.js';
import { safeText, ScrollContent } from '../dashboard/primitives.js';
import { useTerminalSize } from '../dashboard/size-gate.js';
import { DASHBOARD_THEME } from '../dashboard/theme.js';

const { semantic } = DASHBOARD_THEME;

// Rows a dialog keeps around its scrolled part: borders, title, hint, buttons and the scroll position.
const dialogChrome = 16;

export const cancel = { label: 'Cancel', key: { escape: true } };
export const back = { label: 'Back', key: { escape: true } };
export const close = { label: 'Close', key: { escape: true } };
export const accept = (label, tone) => ({ label, key: { return: true }, tone });

// What grows with the catalogs scrolls, so that the title and the buttons of the dialog stay in view.
export function DialogScroll({ follow, children }) {
  const { rows } = useTerminalSize();
  const maxHeight = Math.max(1, rows - dialogChrome);
  return h(ScrollContent, { follow, pageKeys: true, maxHeight }, children);
}

export function line(text, style, key = text) {
  return h(Text, { key, ...style }, safeText(text));
}

export function warning(message) {
  return message ? line(message, { color: semantic.warning }) : null;
}

export function field(label, value) {
  return line(`${label}: ${value || '…'}▏`, { color: semantic.selected, bold: true }, label);
}

export function Option({ label, selected, onPress }) {
  const hit = usePointer(Boolean(onPress), onPress);
  return h(
    Box,
    { ref: hit, flexShrink: 0 },
    h(
      Text,
      { wrap: 'truncate-end', color: selected ? semantic.primary : undefined, bold: selected },
      `${selected ? '›' : ' '} ${safeText(label)}`,
    ),
  );
}

export function choices(labels, selected, onPick) {
  return h(
    Box,
    { key: 'choices', gap: 3 },
    labels.map((label, index) =>
      h(Option, { key: label, label, selected: index === selected, onPress: () => onPick(index) }),
    ),
  );
}

function Button({ label, tone, onPress }) {
  const hit = usePointer(true, onPress);
  const color = semantic[tone];
  return h(Box, { ref: hit, borderStyle: 'round', borderColor: color, paddingX: 1 }, h(Text, { color }, label));
}

// A button stands for the key that does the same: `press` hands it to the dialog.
export function Modal({ title, tone, body, buttons = [], hint, press }) {
  return h(
    Box,
    {
      flexDirection: 'column',
      borderStyle: 'single',
      borderColor: semantic[tone],
      paddingX: 1,
      backgroundColor: 'default',
    },
    h(Text, { bold: true, color: semantic[tone] }, title),
    body,
    h(
      Box,
      { justifyContent: 'flex-end', gap: 1 },
      buttons.map(({ label, input = '', key = {}, tone: color }) =>
        h(Button, { key: label, label, tone: color, onPress: () => press(input, key) }),
      ),
    ),
    hint ? h(Text, { dimColor: true }, hint) : null,
  );
}

// A change can clone repositories: the dialog waits for it, and nothing repeats or leaves it meanwhile.
export function commit(set, working, change, done, failed) {
  set(working);
  Promise.resolve()
    .then(change)
    .then(
      (result) => set(done(result)),
      (error) => set(failed(error instanceof Error ? error.message : String(error))),
    );
}
