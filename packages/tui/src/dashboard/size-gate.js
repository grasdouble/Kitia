import { Box, Text, useWindowSize } from 'ink';
import { createContext, createElement as h, Fragment, useContext, useMemo, useRef } from 'react';

import { DASHBOARD_THEME } from './theme.js';

export const MINIMUM_SIZE = { columns: 140, rows: 50 };
const quitHint = 'Press q to quit';
// Empty columns on each side of the dashboard.
const margin = 1;
const LaidOutSize = createContext(null);

export function isTooSmall({ columns, rows }) {
  return columns < MINIMUM_SIZE.columns || rows < MINIMUM_SIZE.rows;
}

// The size to lay the dashboard out in: the terminal's without its margins, or the last usable one while the terminal is too small.
// Under the gate it comes from the gate alone, so the dashboard listens for resizes once instead of once per caller,
// which Node reports on screen as a leak. The gate is there for a component's whole life or never, so the order of
// hooks does not change.
export function useTerminalSize() {
  return useContext(LaidOutSize) ?? useWindowSize();
}

// The warning comes first: what does not fit is cut from the end, and the hint only shows when it fits.
function warningLines({ columns, rows }) {
  const lines = [
    'Terminal too small',
    `Current: ${columns} × ${rows}`,
    `Required: ${MINIMUM_SIZE.columns} × ${MINIMUM_SIZE.rows}`,
  ];
  return columns >= quitHint.length && rows > lines.length ? [...lines, quitHint] : lines;
}

function SizeWarning({ size }) {
  const title = { bold: true, color: DASHBOARD_THEME.semantic.warning };
  return h(
    Box,
    { flexDirection: 'column', maxHeight: size.rows, overflow: 'hidden' },
    warningLines(size).map((line, index) => h(Box, { key: line, flexShrink: 0 }, h(Text, index ? null : title, line))),
  );
}

// Whether the terminal is too small to draw anything of the dashboard.
export const TooSmall = createContext(false);

// While the terminal is too small the dashboard stays mounted and laid out as before, only clipped out of view, so
// that no screen, filter, selection, dialog or editor changes. Its input is discarded by the terminal input.
export function SizeGate({ children }) {
  const terminal = useWindowSize();
  const usable = useRef(MINIMUM_SIZE);
  const hidden = isTooSmall(terminal);
  if (!hidden) usable.current = terminal;
  const { columns, rows } = usable.current;
  const laidOut = useMemo(() => ({ columns: columns - 2 * margin, rows }), [columns, rows]);
  return h(
    Fragment,
    null,
    h(
      Box,
      { flexDirection: 'column', height: hidden ? 0 : undefined, overflow: 'hidden' },
      h(
        Box,
        { flexDirection: 'column', flexShrink: 0, width: columns, paddingX: margin },
        h(LaidOutSize.Provider, { value: laidOut }, h(TooSmall, { value: hidden }, children)),
      ),
    ),
    hidden && h(SizeWarning, { size: terminal }),
  );
}
