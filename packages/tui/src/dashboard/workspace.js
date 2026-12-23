import { Box, Text, useBoxMetrics, useFocusManager, useInput, useWindowSize } from 'ink';
import { createElement as h, memo, useRef } from 'react';

import { useSpaciousDashboard } from './chrome.js';
import { useMascot } from './mascot.js';
import { Action, Heading, safeText, ScrollContent, useDashboardActive } from './primitives.js';
import { DASHBOARD_THEME } from './theme.js';

const { semantic, titleGradientStops } = DASHBOARD_THEME;
const wordmark = [
  '██ ▄█▀  ████  ██████  ████  ▄█▀▀█▄',
  '███▀     ██     ██     ██   ██▄▄██',
  '██▀█▄   ▄██▄    ██    ▄██▄  ██▀▀██',
  '▀▀  ▀▀  ▀▀▀▀    ▀▀    ▀▀▀▀  ▀▀  ▀▀',
];
const mascot = ['  /\\_/\\', ' (=o.o=)', ' /:>^<:\\    )', '/ .| |. \\  /', '\\__|_|__/_/'];
const compactMascot = ['  /\\_/\\', ' ( o.o )', ' /|   |\\', '(_|___|_)'];
const wide = 88;

const BrandLine = memo(function BrandLine({ line }) {
  return h(
    Text,
    null,
    [...line].map((character, column) =>
      h(
        Text,
        { key: column, color: titleGradientStops[Math.floor((column * titleGradientStops.length) / line.length)] },
        character,
      ),
    ),
  );
});

function Mascot({ spacious }) {
  const active = useDashboardActive();
  const { face, paws } = useMascot(active);
  const art = spacious ? mascot : compactMascot;
  const faceLine = spacious ? ` (${face})` : ` (${face?.slice(1, -1)} )`;
  const lines = [art[0], face ? faceLine : art[1], spacious && paws ? paws : art[2], ...art.slice(3)];
  return h(
    Box,
    { width: spacious ? 13 : 9, flexDirection: 'column' },
    lines.map((line, index) => h(BrandLine, { key: index, line })),
  );
}

export function Brand({ label }) {
  const { columns, rows } = useWindowSize();
  const showArt = columns >= 48 && rows >= (columns >= wide ? 20 : 28);
  const spacious = useSpaciousDashboard();
  return h(
    Box,
    { flexDirection: 'column' },
    h(Heading, null, label),
    showArt
      ? h(
          Box,
          { gap: 2 },
          h(Mascot, { spacious }),
          h(
            Box,
            { flexDirection: 'column' },
            wordmark.map((line) => h(BrandLine, { key: line, line })),
            spacious ? h(Text, { color: semantic.primary }, label.replace('Kitia ', 'Version ')) : null,
          ),
        )
      : null,
  );
}

export function Workspace({ children, inventory }) {
  const { columns } = useWindowSize();
  const spacious = useSpaciousDashboard() && inventory;
  return h(
    Box,
    {
      flexDirection: columns >= wide ? 'row' : 'column',
      alignItems: 'stretch',
      gap: spacious ? 0 : 1,
      marginTop: spacious ? 1 : 0,
      flexGrow: spacious ? 1 : undefined,
      flexShrink: spacious ? 1 : undefined,
      minHeight: spacious ? 6 : undefined,
    },
    children,
  );
}

export function DetailsPane({ children, inventory }) {
  const { columns } = useWindowSize();
  const spacious = useSpaciousDashboard();
  const panel = useRef(null);
  const { height } = useBoxMetrics(panel);
  return h(
    Box,
    {
      ref: panel,
      width: spacious ? '26%' : columns >= wide ? '42%' : '100%',
      flexDirection: 'column',
      borderStyle: 'round',
      borderColor: semantic.panel,
      paddingX: 1,
    },
    spacious && inventory
      ? h(ScrollContent, { maxHeight: Math.max(1, height - 3), pageKeys: true }, children)
      : children,
  );
}

const compactColumns = { kindWidth: '25%', statusWidth: '30%' };
const spaciousColumns = { kindWidth: '14%', statusWidth: '20%' };

function TableCells({ name, kind, status, selected, focused }) {
  const spacious = useSpaciousDashboard();
  const { kindWidth, statusWidth } = spacious ? spaciousColumns : compactColumns;
  const highlight = spacious && selected;
  const selectedColor = highlight ? semantic.selectedForeground : semantic.selected;
  const kindColor = selected ? selectedColor : semantic.kind[kind];
  const statusColor = selected ? selectedColor : semantic.status[status];
  const truncate = { wrap: 'truncate-end', bold: selected, inverse: focused && !highlight };
  return h(
    Box,
    { width: '100%', gap: 1, backgroundColor: highlight ? semantic.selected : undefined },
    h(Box, { flexGrow: 1, flexBasis: 0 }, h(Text, { ...truncate, color: kindColor }, safeText(name))),
    h(Box, { width: kindWidth }, h(Text, { ...truncate, color: kindColor }, kind)),
    h(Box, { width: statusWidth }, h(Text, { ...truncate, color: statusColor }, status)),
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
  const spacious = useSpaciousDashboard();
  const panel = useRef(null);
  const { height } = useBoxMetrics(panel);
  const capacity = Math.max(2, spacious ? height - 5 : rows - (sideBySide ? 16 : 28));
  const first = useResourceWindow(children, capacity);
  return h(
    Box,
    {
      ref: panel,
      flexGrow: sideBySide ? 1 : 0,
      flexBasis: sideBySide ? 0 : 'auto',
      flexDirection: 'column',
      borderStyle: 'round',
      borderColor: semantic.panel,
      paddingX: 1,
    },
    h(
      Box,
      { justifyContent: 'space-between' },
      h(Text, { bold: true, color: semantic.primary }, 'Installed resources'),
      spacious ? h(Text, { color: semantic.muted }, `${children.length} results`) : null,
    ),
    h(TableCells, { name: 'Name', kind: 'Kind', status: 'Status' }),
    children.slice(first, first + capacity),
    children.length > capacity
      ? h(Text, { color: semantic.muted }, `${first + 1}–${first + capacity} of ${children.length}  ↑/↓`)
      : null,
  );
}
