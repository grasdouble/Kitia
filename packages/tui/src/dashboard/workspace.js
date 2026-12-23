import { Box, Text, useFocusManager, useInput, useWindowSize } from 'ink';
import { createElement as h } from 'react';

import { Action, Heading, safeText, useDashboardActive } from './primitives.js';
import { DASHBOARD_THEME } from './theme.js';

const { semantic, titleGradientStops } = DASHBOARD_THEME;
const wordmark = [
  '██ ▄█▀  ████  ██████  ████  ▄█▀▀█▄',
  '███▀     ██     ██     ██   ██▄▄██',
  '██▀█▄   ▄██▄    ██    ▄██▄  ██▀▀██',
  '▀▀  ▀▀  ▀▀▀▀    ▀▀    ▀▀▀▀  ▀▀  ▀▀',
];
const mascot = '  /\\_/\\\n ( o.o )\n /|   |\\\n(_|___|_)';
const wide = 88;

export function Brand({ label }) {
  const { columns, rows } = useWindowSize();
  const showArt = columns >= 48 && rows >= (columns >= wide ? 20 : 28);
  return h(
    Box,
    { flexDirection: 'column' },
    h(Heading, null, label),
    showArt
      ? h(
          Box,
          { gap: 2 },
          h(Text, { color: semantic.primary }, mascot),
          h(
            Box,
            { flexDirection: 'column' },
            wordmark.map((line, index) =>
              h(Text, { key: line, color: titleGradientStops[index % titleGradientStops.length] }, line),
            ),
          ),
        )
      : null,
  );
}

export function Workspace({ children }) {
  const { columns } = useWindowSize();
  return h(Box, { flexDirection: columns >= wide ? 'row' : 'column', alignItems: 'stretch', gap: 1 }, children);
}

export function DetailsPane({ children }) {
  const { columns } = useWindowSize();
  return h(
    Box,
    {
      width: columns >= wide ? '42%' : '100%',
      flexDirection: 'column',
      borderStyle: 'round',
      borderColor: semantic.panel,
      paddingX: 1,
    },
    children,
  );
}

function TableCells({ name, kind, status, selected, focused }) {
  const kindColor = selected ? semantic.selected : semantic.kind[kind];
  const statusColor = selected ? semantic.selected : semantic.status[status];
  const truncate = { wrap: 'truncate-end', bold: selected, inverse: focused };
  return h(
    Box,
    { width: '100%', gap: 1 },
    h(Box, { flexGrow: 1, flexBasis: 0 }, h(Text, { ...truncate, color: kindColor }, safeText(name))),
    h(Box, { width: '25%' }, h(Text, { ...truncate, color: kindColor }, kind)),
    h(Box, { width: '30%' }, h(Text, { ...truncate, color: statusColor }, status)),
  );
}

export function ResourceRow({ name, kind, status, selected, onActivate }) {
  return h(Action, { label: name, onActivate, selected, fullWidth: true }, (focused) =>
    h(TableCells, { name: `${selected ? '›' : ' '} ${name}`, kind, status, selected, focused }),
  );
}

// Keep selection and the scroll window together when the terminal shrinks or a filter changes.
function useResourceWindow(rows, capacity) {
  const active = useDashboardActive();
  const { activeId } = useFocusManager();
  const selected = Math.max(
    0,
    rows.findIndex(({ props }) => props.selected),
  );
  useInput(
    (_input, key) => {
      if (activeId || key.shift || (!key.upArrow && !key.downArrow)) return;
      const next = Math.max(0, Math.min(rows.length - 1, selected + (key.upArrow ? -1 : 1)));
      if (next !== selected) rows[next]?.props.onActivate();
    },
    { isActive: active && rows.length > 1 },
  );
  return Math.max(0, Math.min(selected, rows.length - capacity));
}

export function ResourceList({ children }) {
  const { columns, rows } = useWindowSize();
  const sideBySide = columns >= wide;
  const capacity = Math.max(2, rows - (sideBySide ? 16 : 28));
  const first = useResourceWindow(children, capacity);
  return h(
    Box,
    {
      flexGrow: sideBySide ? 1 : 0,
      flexBasis: sideBySide ? 0 : 'auto',
      flexDirection: 'column',
      borderStyle: 'round',
      borderColor: semantic.panel,
      paddingX: 1,
    },
    h(Heading, null, 'Installed resources'),
    h(TableCells, { name: 'Name', kind: 'Kind', status: 'Status' }),
    children.slice(first, first + capacity),
    children.length > capacity
      ? h(Text, { color: semantic.muted }, `${first + 1}–${first + capacity} of ${children.length}  ↑/↓`)
      : null,
  );
}
