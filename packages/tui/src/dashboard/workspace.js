import { Box, Text, useBoxMetrics, useFocusManager, useInput } from 'ink';
import { createContext, createElement as h, memo, useContext, useRef, useState, useEffect } from 'react';

import { useMascot } from './mascot.js';
import { useKeyboardOwners } from './ownership.js';
import { usePointer } from './pointer.js';
import {
  ActionFrames,
  RowListed,
  safeText,
  ScrollContent,
  useDashboardActive,
  useDialogOpen,
  useNavigationBlocked,
  useSearching,
} from './primitives.js';
import { useTerminalSize } from './size-gate.js';
import { DASHBOARD_THEME } from './theme.js';

const { semantic, titleGradientStops } = DASHBOARD_THEME;
const wordmark = [
  '██ ▄█▀  ████  ██████  ████  ▄█▀▀█▄',
  '███▀     ██     ██     ██   ██▄▄██',
  '██▀█▄   ▄██▄    ██    ▄██▄  ██▀▀██',
  '▀▀  ▀▀  ▀▀▀▀    ▀▀    ▀▀▀▀  ▀▀  ▀▀',
];
const mascot = ['  /\\_/\\', ' (=o.o=)', ' /:>^<:\\    )', '/ .| |. \\  /', '\\__|_|__/_/'];
const JoinedPanels = createContext(false);
const DetailsBounds = createContext(null);
// Columns available to the panels; zero until measured or outside a workspace.
const WorkspaceWidth = createContext(0);
// Whether the details pane of the workspace has pages to scroll, which gives it the page keys.
const DetailsPaged = createContext(null);

// Progressive color animation: 96 phases cycling through titleGradientStops (hex strings).
const hexToRgb = (hex) => {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
};
const rgbToHex = (rgb) => rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('');
const gradientStopsRgb = titleGradientStops.map(hexToRgb);
const titleColors = Array.from({ length: 96 }, (_, index) => {
  const segment = Math.floor(index / 32);
  const start = gradientStopsRgb[segment];
  const end = gradientStopsRgb[(segment + 1) % gradientStopsRgb.length];
  return `#${rgbToHex(start.map((c, i) => c + ((end[i] - c) * (index % 32)) / 32))}`;
});

const AnimatedBrandLine = memo(function AnimatedBrandLine({ line, phase }) {
  return h(
    Text,
    null,
    [...line].map((character, column) =>
      h(Text, { key: column, color: titleColors[(phase + column * 2) % titleColors.length] }, character),
    ),
  );
});

function Mascot() {
  const active = useDashboardActive();
  const { face, paws } = useMascot(active);
  const lines = [mascot[0], face ? ` (${face})` : mascot[1], paws || mascot[2], ...mascot.slice(3)];
  return h(
    Box,
    { width: 13, flexDirection: 'column' },
    lines.map((line, index) => h(AnimatedBrandLine, { key: index, line, phase: 0 })),
  );
}

export function Brand({ label }) {
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setPhase((value) => (value + 1) % titleColors.length), 60);
    return () => clearInterval(timer);
  }, []);
  return h(
    Box,
    { flexDirection: 'row', gap: 2, paddingLeft: 6 },
    h(Mascot),
    h(
      Box,
      { flexDirection: 'column' },
      ...wordmark.map((line) => h(AnimatedBrandLine, { key: line, line, phase })),
      h(Text, { color: semantic.primary }, label.replace('Kitia ', 'Version ')),
    ),
  );
}

const compactWorkspace = { gap: 1 };
const expandedWorkspace = { marginTop: 1, flexGrow: 1, flexShrink: 1, minHeight: 6 };
const boundedWorkspace = { flexGrow: 1, flexShrink: 1, flexBasis: 0, overflow: 'hidden' };
function workspaceSize(bounded, inventory) {
  const size = inventory ? expandedWorkspace : compactWorkspace;
  if (!bounded) return size;
  return { ...size, ...boundedWorkspace, gap: inventory ? 0 : 1 };
}

export function Workspace({ children, inventory, joined, bounded }) {
  const sharedBorder = Boolean(inventory && joined);
  const workspace = useRef(null);
  const { width, height } = useBoxMetrics(workspace);
  const detailsPaged = useRef(false);
  const border = sharedBorder ? 2 : 0;
  return h(
    Box,
    {
      ref: workspace,
      flexDirection: 'row',
      alignItems: 'stretch',
      ...workspaceSize(bounded, inventory),
      borderStyle: sharedBorder ? 'single' : undefined,
      borderColor: semantic.panel,
    },
    h(
      JoinedPanels.Provider,
      { value: sharedBorder },
      h(
        DetailsBounds.Provider,
        // The panes of a bounded workspace get its height, whatever they hold.
        { value: bounded ? { height: height - border } : null },
        h(
          DetailsPaged.Provider,
          { value: detailsPaged },
          h(WorkspaceWidth.Provider, { value: Math.max(0, width - border) }, children),
        ),
      ),
    ),
  );
}

// Framed buttons take three lines each. A shorter pane would leave only a few lines to the details.
const framedActionsHeight = 24;

function framedActionsFit(paneHeight) {
  // Zero until the pane is measured.
  return !paneHeight || paneHeight >= framedActionsHeight;
}

// Rows of a height-bounded pane not available to its content: its borders and the scroll position line.
function reservedRows(bounds, joined) {
  return bounds && joined ? 1 : 3;
}

export function DetailsPane({ children, inventory, footer, scrollKey, hidden }) {
  const { columns } = useTerminalSize();
  const joined = useContext(JoinedPanels);
  const bounds = useContext(DetailsBounds);
  const paged = useContext(DetailsPaged);
  const available = useContext(WorkspaceWidth);
  const panel = useRef(null);
  const footerRef = useRef(null);
  const { height } = useBoxMetrics(panel);
  const { height: footerHeight } = useBoxMetrics(footerRef);
  // A bounded workspace gives its panes their height; elsewhere the pane is measured.
  const paneHeight = bounds?.height ?? height;
  const maxHeight = Math.max(1, paneHeight - footerHeight - reservedRows(bounds, joined));
  return h(
    Box,
    {
      ref: panel,
      // Whole columns: a fractional width wraps text one column wider than the clipped scroll viewport. The workspace
      // can be narrower than the terminal, for example inside a dialog; until it is measured, the terminal stands in.
      width: Math.floor(((available || columns) * 26) / 100),
      // A hidden pane stays mounted, so that its actions keep their Tab order.
      display: hidden ? 'none' : 'flex',
      flexDirection: 'column',
      borderStyle: 'single',
      borderColor: semantic.panel,
      ...joinedDetailBorder(joined),
      paddingX: 1,
    },
    bounds || inventory ? h(ScrollContent, { key: scrollKey, maxHeight, pageKeys: true, paged }, children) : children,
    footer &&
      h(
        ActionFrames,
        { value: framedActionsFit(paneHeight) },
        h(Box, { ref: footerRef, flexDirection: 'column', flexShrink: 0 }, footer),
      ),
  );
}

function joinedDetailBorder(joined) {
  return joined ? { borderTop: false, borderBottom: false, borderRight: false } : null;
}

// As in the legacy TUI, a row takes the color of its kind.
function TableCells({ name, kind, status, selected, pointer }) {
  const color = selected ? semantic.selectedForeground : semantic.kind[kind];
  const truncate = { wrap: 'truncate-end', bold: selected, color };
  return h(
    Box,
    { ref: pointer, width: '100%', gap: 1, backgroundColor: selected ? semantic.selected : undefined },
    h(Box, { flexGrow: 1, flexBasis: 0 }, h(Text, truncate, safeText(name))),
    h(Box, { width: '14%' }, h(Text, truncate, kind)),
    h(Box, { width: '20%' }, h(Text, truncate, status)),
  );
}

// A row is no Tab stop of its own: the list is one.
export function ResourceRow({ name, kind, status, selected, onActivate }) {
  const active = useDashboardActive();
  const pointer = usePointer(active, onActivate);
  return h(TableCells, { name: `${selected ? '›' : ' '} ${name}`, kind, status, selected, pointer });
}

// The window keeps its first row until the selection leaves it, and never ends with blank rows.
export function windowStart(previous, selected, capacity, length) {
  const latest = Math.min(selected, length - capacity);
  return Math.max(0, Math.min(Math.max(previous, selected - capacity + 1), latest));
}

// Returns the index of the first visible row. A zero capacity means the list is not measured yet.
export function useResourceWindow(selected, capacity, length) {
  const first = useRef(0);
  if (capacity > 0) first.current = windowStart(first.current, selected, capacity, length);
  return first.current;
}

// As in the legacy TUI, arrows wrap around a list where it did, and the wheel stops at the ends.
export function wrappedIndex(index, direction, length) {
  // From no selection (-1), down starts at the first row and up at the last.
  const from = index < 0 && direction < 0 ? 0 : index;
  return (from + direction + length) % length;
}

export function clampedIndex(index, direction, length) {
  return Math.max(0, Math.min(length - 1, index + direction));
}

// The wheel over the returned element moves a list's selection, one row per notch, including the notches received
// before the next render.
export function useListWheel(selected, length, select, active = true, step = clampedIndex) {
  const dialogOpen = useDialogOpen();
  const cursor = useRef(selected);
  cursor.current = selected;
  const move = (direction) => {
    if (dialogOpen()) return;
    cursor.current = step(cursor.current, direction, length);
    select(cursor.current);
  };
  // A selection hidden from the list (-1) can be brought back to its only row.
  return usePointer(active && length > (selected < 0 ? 0 : 1), move, true);
}

function arrowStep({ shift, upArrow, downArrow }) {
  if (shift) return 0;
  if (upArrow) return -1;
  return downArrow ? 1 : 0;
}

function useResourceArrows(rows, selected, listId) {
  const active = useDashboardActive();
  const { activeId } = useFocusManager();
  const owners = useKeyboardOwners();
  const searching = useSearching();
  useInput(
    (_input, key) => {
      // Arrows move the list from no focus or its own Tab stop, and while its search field is edited.
      const elsewhere = owners?.size || (activeId && activeId !== listId);
      const step = arrowStep(key);
      if (!step || (elsewhere && !searching())) return;
      rows[wrappedIndex(selected, step, rows.length)]?.props.onActivate();
    },
    { isActive: active && rows.length > (selected < 0 ? 0 : 1) },
  );
}

export function TablePane({ title, count, pointer, children }) {
  const joined = useContext(JoinedPanels);
  return h(
    Box,
    {
      ref: pointer,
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

// Rows outside the window are hidden rather than unmounted: Ink orders Tab stops by mounting, and a row may own a
// number key. Hidden rows are not Tab stops.
export function windowedRows(rows, first, capacity) {
  return rows.map((row, index) => {
    const listed = index >= first && index < first + capacity;
    return h(
      Box,
      { key: row.key, display: listed ? 'flex' : 'none', flexDirection: 'column', flexShrink: 0 },
      h(RowListed, { value: listed }, row),
    );
  });
}

// As in the legacy marketplace lists, the page keys move the selection by the rows listed, stopping at both ends,
// unless they page the details.
function usePageSelection(selected, page, length, select) {
  const active = useDashboardActive();
  const blocked = useNavigationBlocked();
  const detailsPaged = useContext(DetailsPaged);
  useInput(
    (_input, key) => {
      const direction = Number(key.pageDown) - Number(key.pageUp);
      if (!direction || detailsPaged?.current || blocked()) return;
      select(clampedIndex(selected, direction * page, length));
    },
    { isActive: active && Boolean(select) && length > 1 },
  );
}

const listedRows = { flexDirection: 'column' };
// Takes the height left in the pane, so that measuring it gives the number of rows that fit.
const measuredRows = { flexDirection: 'column', flexGrow: 1, flexBasis: 0, overflow: 'hidden' };

// The rows of a table pane, windowed so that the selected one stays in view, with the notes under them. Only a
// workspace fitted to the terminal bounds its panes: elsewhere every row is shown. `onPage` lets the page keys move the
// selection.
export function TableRows({ selected, rows, onPage, children }) {
  const bounded = Boolean(useContext(DetailsBounds));
  const viewport = useRef(null);
  const notes = useRef(null);
  const { height } = useBoxMetrics(viewport);
  const { height: notesHeight } = useBoxMetrics(notes);
  // Zero until the pane is measured, which leaves the window where it is.
  const capacity = bounded ? height && Math.max(1, height - notesHeight) : rows.length;
  const first = useResourceWindow(selected, capacity, rows.length);
  usePageSelection(selected, capacity, rows.length, onPage);
  return h(
    Box,
    { ref: viewport, ...(bounded ? measuredRows : listedRows) },
    windowedRows(rows, first, capacity),
    h(Box, { ref: notes, flexDirection: 'column', flexShrink: 0 }, children),
  );
}

function rowColors(selected, focused, tone) {
  if (focused) return { background: semantic.primary, foreground: semantic.modal.background };
  if (selected) return { background: semantic.selected, foreground: semantic.selectedForeground };
  return { foreground: tone };
}

export function TableColumns({ cells, selected = false, focused = false, pointer, heading = false, tone }) {
  const { background, foreground } = rowColors(selected, focused, tone);
  return h(
    Box,
    // A row that does not fit is cut at the end: shrunk, it would vanish from the middle of the table.
    { ref: pointer, width: '100%', flexShrink: 0, gap: 1, backgroundColor: background },
    cells.map(({ value, width }, index) =>
      h(
        Box,
        { key: index, ...(width ? { width } : { flexGrow: 1, flexBasis: 0 }), minWidth: 0 },
        h(Text, { wrap: 'truncate-end', color: foreground, dimColor: heading, bold: selected }, safeText(value)),
      ),
    ),
  );
}

function resourceBorder(joined) {
  return joined ? undefined : 'single';
}

function listTitle(title, count) {
  return h(
    Box,
    { justifyContent: 'space-between' },
    h(Text, { bold: true, color: semantic.primary }, title),
    h(Text, { color: semantic.muted }, count),
  );
}

const headings = { name: '  RESOURCE', kind: 'KIND', status: 'STATUS' };

export function ResourceList({
  children,
  listId,
  empty,
  title = 'INSTALLED RESOURCES',
  count = `${children.length} results`,
  header = h(TableCells, headings),
  wheelStep,
}) {
  const joined = useContext(JoinedPanels);
  const panel = useRef(null);
  const { height } = useBoxMetrics(panel);
  // Borders, title, column headings and the position line are not rows.
  const capacity = Math.max(2, height - 5);
  // -1 while a filter hides the selected row: the arrows and the wheel then enter the list from its ends.
  const selected = children.findIndex(({ props }) => props.selected);
  useResourceArrows(children, selected, listId);
  const select = (index) => children[index].props.onActivate();
  const wheel = useListWheel(selected, children.length, select, true, wheelStep);
  const first = useResourceWindow(Math.max(0, selected), capacity, children.length);
  return h(
    Box,
    {
      ref: panel,
      flexGrow: 1,
      flexBasis: 0,
      flexDirection: 'column',
      borderStyle: resourceBorder(joined),
      borderColor: semantic.panel,
      paddingX: 1,
    },
    h(
      Box,
      { ref: wheel, flexDirection: 'column' },
      listTitle(title, count),
      header,
      children.slice(first, first + capacity),
      children.length ? null : h(Text, { color: semantic.muted }, empty),
      children.length > capacity
        ? h(Text, { color: semantic.muted }, `${first + 1}–${first + capacity} of ${children.length}  ↑/↓`)
        : null,
    ),
  );
}
