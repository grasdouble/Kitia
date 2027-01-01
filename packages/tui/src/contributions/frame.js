import { Box, Text } from 'ink';
import { createElement as h, Fragment, useContext } from 'react';

import { ButtonFace } from '../dashboard/dialog.js';
import { fitText, wrapText } from '../dashboard/layout.js';
import { usePointer } from '../dashboard/pointer.js';
import { DialogText } from '../dashboard/primitives.js';
import { safeText } from '../dashboard/safe-text.js';
import { useTerminalSize } from '../dashboard/size-gate.js';
import { DASHBOARD_THEME } from '../dashboard/theme.js';
import { titleRows } from './model.js';

// The full screen frame of a contribution, and what is in it.

const { semantic } = DASHBOARD_THEME;
const { background, foreground } = semantic.modal;
// The columns beside the frame.
const sideColumns = 2;
// The columns of the edges of the frame and of a field with their padding.
const edgeColumns = 4;

function Edge({ start, end, tone, width, children = '' }) {
  return h(
    Text,
    { bold: true, color: semantic[tone], backgroundColor: background },
    `${start}${children}${'─'.repeat(width - children.length - 2)}${end}`,
  );
}

function Part({ tone, grow, children }) {
  return h(
    Box,
    {
      flexDirection: 'column',
      flexGrow: grow ? 1 : 0,
      flexShrink: 0,
      borderStyle: 'single',
      borderTop: false,
      borderBottom: false,
      borderColor: semantic[tone],
      borderBackgroundColor: background,
      paddingX: 1,
    },
    children,
  );
}

// `middle` is as wide as the terminal, and cuts the edges of the frame. `menu` is drawn over everything.
export function Screen({ title, tone = 'primary', width: wanted, middle, after, menu, children }) {
  const { columns, rows } = useTerminalSize();
  const width = wanted ?? columns - sideColumns;
  return h(
    Box,
    {
      width,
      height: rows - titleRows,
      flexShrink: 0,
      flexDirection: 'column',
      alignSelf: 'center',
      overflow: 'hidden',
      backgroundColor: background,
    },
    h(
      DialogText.Provider,
      { value: { color: foreground, width: width - edgeColumns } },
      h(Edge, { start: '┌', end: '┐', tone, width }, `─ ${title} `),
      h(Part, { tone, grow: !middle }, children),
      middle,
      middle ? h(Part, { tone, grow: true }, after) : null,
      h(Edge, { start: '└', end: '┘', tone, width }),
      menu,
    ),
  );
}

export function Line({ color = 'label', bold, children }) {
  const { width } = useContext(DialogText);
  return h(
    Text,
    { color: semantic[color], backgroundColor: background, bold },
    fitText(safeText(children), width) || ' ',
  );
}

// A message on one or two lines, cut after them.
export function Note({ color, children }) {
  const { width } = useContext(DialogText);
  const [first, ...rest] = wrapText(safeText(children), width);
  const lines = rest.length ? [first, fitText(rest.join(' '), width)] : [first];
  return lines.map((line, index) => h(Text, { key: index, color: semantic[color], backgroundColor: background }, line));
}

export const Gap = () => h(Text, null, ' ');

// A value under its label. `anchor` is where its list opens.
export function ScreenField({ label, value, focused, anchor, onPress }) {
  const { width } = useContext(DialogText);
  const hit = usePointer(Boolean(onPress), onPress);
  const inner = width - edgeColumns;
  const text = fitText(safeText(value) || '—', inner).padEnd(inner);
  const edge = { color: semantic[focused ? 'primary' : 'muted'], backgroundColor: background };
  const content = h(Text, { color: semantic.label, backgroundColor: background }, text);
  return h(
    Fragment,
    null,
    h(Line, { color: focused ? 'selected' : 'label', bold: true }, label),
    h(
      Box,
      { ref: hit, flexShrink: 0 },
      h(
        Box,
        { ref: anchor, flexDirection: 'column' },
        h(Text, edge, `╭${'─'.repeat(inner + 2)}╮`),
        h(Text, { backgroundColor: background }, h(Text, edge, '│ '), content, h(Text, edge, ' │')),
        h(Text, edge, `╰${'─'.repeat(inner + 2)}╯`),
      ),
    ),
  );
}

function ScreenButton({ label, active, disabled, onPress }) {
  const hit = usePointer(Boolean(onPress), onPress);
  return h(ButtonFace, { hit, label, tone: 'selected', active, disabled });
}

// Buttons on one row, or one per line where they do not fit. The page handles their keys.
export function Buttons({ buttons }) {
  const { width } = useContext(DialogText);
  const needed = buttons.reduce((sum, { label }) => sum + label.length + edgeColumns + 1, -1);
  return h(
    Box,
    needed <= width ? { gap: 1, flexShrink: 0 } : { flexDirection: 'column', flexShrink: 0 },
    buttons.map((button) => h(ScreenButton, { key: button.label, ...button })),
  );
}
