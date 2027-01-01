import { Box, Text, useBoxMetrics, useInput } from 'ink';
import { createContext, createElement as h, memo, useCallback, useContext, useRef, useState, useEffect } from 'react';

import { DetailWidth } from './details.js';
import { useListFocus, usePagingFocus } from './focus.js';
import { columnWidths, paneWidths, tableLine } from './layout.js';
import { useMascot } from './mascot.js';
import { useKeyboardOwned, useKeyboardOwners } from './ownership.js';
import { usePointer } from './pointer.js';
import {
  DetailActionsRoom,
  RowListed,
  safeText,
  ScrollContent,
  useDashboardActive,
  useDialogOpen,
  useNavigationBlocked,
  usePanelColor,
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
const mascotWidth = 18;
// Milliseconds between two colors of the title.
export const TitleInterval = createContext();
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

// Each row starts further in the colors, so that they move diagonally.
const AnimatedBrandLine = memo(function AnimatedBrandLine({ line, phase, bold }) {
  return h(
    Text,
    { bold, wrap: 'truncate-end' },
    [...line].map((character, column) =>
      h(Text, { key: column, color: titleColors[(phase + column * 2) % titleColors.length] }, character),
    ),
  );
});

function brandLines(lines, phase, bold) {
  return lines.map((line, row) => h(AnimatedBrandLine, { key: row, line, bold, phase: phase + row * 3 }));
}

export function Brand({ label }) {
  const pose = useMascot();
  const interval = useContext(TitleInterval) ?? 60;
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setPhase((value) => (value + 1) % titleColors.length), interval);
    return () => clearInterval(timer);
  }, [interval]);
  return h(
    Box,
    { gap: 1, flexShrink: 0 },
    h(Box, { width: mascotWidth, flexDirection: 'column' }, brandLines(pose, phase, true)),
    h(
      Box,
      { flexDirection: 'column' },
      brandLines(wordmark, phase),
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
  const color = usePanelColor();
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
      borderColor: color,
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

// The two rows above the content of a pane.
function PaneHeader({ title, note, bold, width }) {
  const color = usePanelColor();
  return h(
    Box,
    { flexDirection: 'column', flexShrink: 0 },
    h(
      Box,
      { justifyContent: 'space-between' },
      h(Text, { bold: true, color: semantic.primary }, title),
      h(Text, { bold, color: semantic.muted }, note),
    ),
    h(Text, { color }, '─'.repeat(width)),
  );
}

// The title of the details names the page keys while they work. Behind a dialog it stays as it was.
function usePageHint(overflows, keepPages) {
  const active = useDashboardActive();
  const pages = usePagingFocus();
  const owned = useKeyboardOwned();
  const hinted = useRef(true);
  if (active) hinted.current = pages && !owned;
  return overflows && (keepPages || hinted.current);
}

// Rows of a details pane that are neither its content nor its actions: the header, and the frame where it has one.
const headerRows = 2;
const frameRows = 2;

// The rows and columns for the text and the actions of the details.
function useDetailsRoom(joined) {
  const { columns } = useTerminalSize();
  const bounds = useContext(DetailsBounds);
  const available = useContext(WorkspaceWidth);
  // Only a bounded workspace gives its panes a height; elsewhere they are as tall as what they show.
  const paneHeight = bounds?.height ?? 0;
  // The workspace can be narrower than the terminal, for example inside a dialog; until it is measured, the terminal
  // stands in.
  const { details } = paneWidths(available || columns - frameRows);
  return {
    measured: paneHeight > 0,
    rows: Math.max(1, paneHeight - headerRows - (joined ? 0 : frameRows)),
    width: details - 1,
  };
}

// Whether the details overflow, and the blank rows under their footer: `footerGap` leaves one on the first page.
function usePagePosition(footerGap) {
  const [page, setPage] = useState({ overflows: false, moved: false });
  const update = useCallback(
    (overflows, position, limit) =>
      setPage((current) => {
        // Moved details get one more row: a single hidden one would come back, and take it away again.
        const moved = position > 0 && (current.moved || limit > 1);
        return current.overflows === overflows && current.moved === moved ? current : { overflows, moved };
      }),
    [],
  );
  return { overflows: page.overflows, gap: footerGap && !page.moved ? 1 : 0, update };
}

// The page keys work from the list and the actions only, unless the details `keepPages`.
export function DetailsPane({ children, footer, footerGap, scrollKey, hidden, keepPages = false, priorityRows = 0 }) {
  const joined = useContext(JoinedPanels);
  const color = usePanelColor();
  const paged = useContext(DetailsPaged);
  const footerRef = useRef(null);
  const { measured, rows, width } = useDetailsRoom(joined);
  const { height: footerHeight } = useBoxMetrics(footerRef);
  const { overflows, gap: paddingBottom, update } = usePagePosition(footerGap);
  const hinted = usePageHint(overflows, keepPages);
  return h(
    Box,
    {
      width: width + (joined ? frameRows : frameRows + 1),
      flexShrink: 0,
      // A hidden pane stays mounted, so that the keys of its actions keep working.
      display: hidden ? 'none' : 'flex',
      flexDirection: 'column',
      borderStyle: 'single',
      borderColor: color,
      ...joinedDetailBorder(joined),
      paddingLeft: 1,
    },
    h(PaneHeader, {
      title: 'DETAILS',
      note: hinted ? 'PgUp/PgDn' : '',
      bold: true,
      width,
    }),
    // The rule of the list goes through the divider.
    joined && h(Box, { position: 'absolute', top: 1, left: -1 }, h(Text, { color }, '┼')),
    h(
      DetailWidth.Provider,
      { value: width },
      h(
        ScrollContent,
        {
          key: scrollKey,
          maxHeight: measured ? Math.max(1, rows - footerHeight) : undefined,
          pageKeys: true,
          keepPages,
          paged,
          onOverflow: update,
          silent: true,
        },
        children,
      ),
      footer &&
        h(
          DetailActionsRoom.Provider,
          { value: { rows: measured ? rows : Infinity, width, priorityRows } },
          h(
            RowListed,
            { value: !hidden },
            h(Box, { ref: footerRef, flexDirection: 'column', flexShrink: 0, paddingBottom }, footer),
          ),
        ),
    ),
  );
}

function joinedDetailBorder(joined) {
  return joined ? { borderTop: false, borderBottom: false, borderRight: false } : null;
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

function arrowStep({ upArrow, downArrow }) {
  if (upArrow) return -1;
  return downArrow ? 1 : 0;
}

function useResourceArrows(rows, selected) {
  const active = useDashboardActive();
  const owners = useKeyboardOwners();
  const searching = useSearching();
  useInput(
    (_input, key) => {
      // As in the legacy TUI, the arrows move the list whichever control has the focus, except from an open menu.
      const step = arrowStep(key);
      if (!step || (owners?.size && !searching())) return;
      rows[wrappedIndex(selected, step, rows.length)]?.props.onActivate();
    },
    { isActive: active && rows.length > (selected < 0 ? 0 : 1) },
  );
}

// The widths of the columns of the list around a row. `columns` holds one rule for each column, or gives the widths.
const TableLayout = createContext([]);

function tableWidths(width, columns) {
  return typeof columns === 'function' ? columns(width) : columnWidths(width, columns);
}

// A list beside its details: its title, its headings, then its rows.
export function TablePane({ title, count, columns, headings, pointer, children }) {
  const color = usePanelColor();
  const { columns: terminal } = useTerminalSize();
  const joined = useContext(JoinedPanels);
  const available = useContext(WorkspaceWidth);
  const pane = useRef(null);
  const { width: measured } = useBoxMetrics(pane);
  const width = Math.max(
    1,
    (measured || paneWidths(available || terminal - frameRows).list) - (joined ? 0 : frameRows),
  );
  const widths = tableWidths(width, columns);
  return h(
    Box,
    {
      ref: pane,
      flexDirection: 'column',
      flexGrow: 1,
      flexBasis: 0,
      minWidth: 0,
      borderStyle: joined ? undefined : 'single',
      borderColor: color,
    },
    h(
      Box,
      { ref: pointer, flexDirection: 'column', flexGrow: 1 },
      h(PaneHeader, { title, note: typeof count === 'number' ? `${count} results` : count, width }),
      h(Text, { bold: true, color: semantic.muted, wrap: 'truncate-end' }, tableLine(headings, widths)),
      h(TableLayout.Provider, { value: widths }, children),
    ),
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
  const focusList = useListFocus();
  const searching = useSearching();
  useInput(
    (_input, key) => {
      const direction = Number(key.pageDown) - Number(key.pageUp);
      if (!direction || detailsPaged?.current || blocked() || searching()) return;
      focusList();
      if (length) select(clampedIndex(selected, direction * page, length));
    },
    { isActive: active && Boolean(select) },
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

// One row of a list, as wide as the list. A click also gives the list the focus.
export function TableRow({ values, selected = false, tone, onActivate }) {
  const active = useDashboardActive();
  const widths = useContext(TableLayout);
  const focusList = useListFocus();
  const pointer = usePointer(active && Boolean(onActivate), () => {
    focusList();
    onActivate();
  });
  return h(
    Box,
    { ref: pointer, width: '100%', flexShrink: 0 },
    h(
      Text,
      {
        wrap: 'truncate-end',
        bold: selected,
        color: selected ? semantic.selectedForeground : tone,
        backgroundColor: selected ? semantic.selected : undefined,
      },
      tableLine([selected ? '›' : '', ...values.map(safeText)], widths),
    ),
  );
}

export function TableNote({ children }) {
  return h(Text, { dimColor: true }, children);
}

// The marker column, then what every resource list shows first.
export const markerColumn = { content: 2, max: 2, shrink: 0 };

export function nameColumn(names) {
  return { content: Math.max(12, ...names.map((name) => [...name].length)), min: 8, grow: 4 };
}

export const resourceHeadings = ['', 'RESOURCE', 'KIND', 'STATUS'];

export function resourceColumns(names) {
  return [markerColumn, nameColumn(names), { content: 11, min: 5, grow: 1 }, { content: 17, min: 6, grow: 2 }];
}

// A list that owns the arrows and the wheel of its page.
export function ResourceList({
  children,
  empty,
  title = 'INSTALLED RESOURCES',
  count = children.length,
  columns,
  headings = resourceHeadings,
  wheelStep,
}) {
  // -1 while a filter hides the selected row: the arrows and the wheel then enter the list from its ends.
  const selected = children.findIndex(({ props }) => props.selected);
  useResourceArrows(children, selected);
  const select = (index) => children[index].props.onActivate();
  const wheel = useListWheel(selected, children.length, select, true, wheelStep);
  return h(
    TablePane,
    { title, count, columns, headings, pointer: wheel },
    h(
      TableRows,
      { selected: Math.max(0, selected), rows: children },
      children.length ? null : h(TableNote, null, empty),
    ),
  );
}
