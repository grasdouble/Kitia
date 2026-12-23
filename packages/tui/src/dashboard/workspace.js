import { Box, Text, useBoxMetrics, useFocusManager, useInput, useWindowSize } from 'ink';
import { createContext, createElement as h, memo, useContext, useRef } from 'react';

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
const JoinedPanels = createContext(false);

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
  if (!showArt) return h(Heading, null, label);
  return h(
    Box,
    { flexDirection: 'column' },
    h(
      Box,
      { gap: 2, paddingLeft: columns >= 76 ? 6 : 0 },
      h(Mascot, { spacious: columns >= 76 }),
      h(
        Box,
        { flexDirection: 'column' },
        wordmark.map((line) => h(BrandLine, { key: line, line })),
        h(Text, { color: semantic.primary }, label.replace('Kitia ', 'Version ')),
      ),
    ),
  );
}

const compactWorkspace = { gap: 1 };
const expandedWorkspace = { marginTop: 1, flexGrow: 1, flexShrink: 1, minHeight: 6 };

export function Workspace({ children, inventory, joined }) {
  const { columns } = useWindowSize();
  const spacious = useSpaciousDashboard() && inventory;
  const sharedBorder = Boolean(spacious && joined);
  return h(
    Box,
    {
      flexDirection: columns >= wide ? 'row' : 'column',
      alignItems: 'stretch',
      ...(spacious ? expandedWorkspace : compactWorkspace),
      borderStyle: sharedBorder ? 'single' : undefined,
      borderColor: semantic.panel,
    },
    h(JoinedPanels.Provider, { value: sharedBorder }, children),
  );
}

export function DetailsPane({ children, inventory, footer }) {
  const { columns } = useWindowSize();
  const spacious = useSpaciousDashboard();
  const joined = useContext(JoinedPanels);
  const panel = useRef(null);
  const footerRef = useRef(null);
  const { height } = useBoxMetrics(panel);
  const { height: footerHeight } = useBoxMetrics(footerRef);
  return h(
    Box,
    {
      ref: panel,
      width: spacious ? '26%' : columns >= wide ? '42%' : '100%',
      flexDirection: 'column',
      borderStyle: spacious ? 'single' : 'round',
      borderColor: semantic.panel,
      ...joinedDetailBorder(joined),
      paddingX: 1,
    },
    spacious && inventory
      ? h(ScrollContent, { maxHeight: Math.max(1, height - footerHeight - 3), pageKeys: true }, children)
      : children,
    footer && h(Box, { ref: footerRef, flexDirection: 'column', flexShrink: 0 }, footer),
  );
}

function joinedDetailBorder(joined) {
  return joined ? { borderTop: false, borderBottom: false, borderRight: false } : null;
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

export function TablePane({ title, count, children }) {
  const joined = useContext(JoinedPanels);
  return h(
    Box,
    {
      flexDirection: 'column',
      flexGrow: 1,
      flexBasis: 0,
      minWidth: 0,
      borderStyle: joined ? undefined : 'round',
      borderColor: semantic.panel,
      paddingX: 1,
    },
    h(
      Box,
      { justifyContent: 'space-between' },
      h(Text, { bold: true, color: semantic.primary }, title),
      h(Text, { color: semantic.muted }, `${count} results`),
    ),
    children,
  );
}

export function TableColumns({ cells, selected = false, pointer, heading = false }) {
  const spacious = useSpaciousDashboard();
  const highlight = spacious && selected;
  const color = highlight ? semantic.selectedForeground : selected ? semantic.selected : undefined;
  return h(
    Box,
    { ref: pointer, width: '100%', gap: 1, backgroundColor: highlight ? semantic.selected : undefined },
    cells.map(({ value, width }, index) =>
      h(
        Box,
        { key: index, ...(width ? { width } : { flexGrow: 1, flexBasis: 0 }), minWidth: 0 },
        h(Text, { wrap: 'truncate-end', color, dimColor: heading, bold: selected }, safeText(value)),
      ),
    ),
  );
}

function resourceBorder(joined, spacious) {
  if (joined) return undefined;
  return spacious ? 'single' : 'round';
}

function inventoryTitle(spacious, count) {
  return h(
    Box,
    { justifyContent: 'space-between' },
    h(Text, { bold: true, color: semantic.primary }, spacious ? 'INSTALLED RESOURCES' : 'Installed resources'),
    spacious ? h(Text, { color: semantic.muted }, `${count} results`) : null,
  );
}

const spaciousHeadings = { name: 'RESOURCE', kind: 'KIND', status: 'STATUS' };
const compactHeadings = { name: 'Name', kind: 'Kind', status: 'Status' };

export function ResourceList({ children }) {
  const { columns, rows } = useWindowSize();
  const sideBySide = columns >= wide;
  const spacious = useSpaciousDashboard();
  const joined = useContext(JoinedPanels);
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
      borderStyle: resourceBorder(joined, spacious),
      borderColor: semantic.panel,
      paddingX: 1,
    },
    inventoryTitle(spacious, children.length),
    h(TableCells, spacious ? spaciousHeadings : compactHeadings),
    children.slice(first, first + capacity),
    children.length > capacity
      ? h(Text, { color: semantic.muted }, `${first + 1}–${first + capacity} of ${children.length}  ↑/↓`)
      : null,
  );
}
