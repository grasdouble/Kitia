import { Box, Text } from 'ink';
import { createElement as h } from 'react';

import { fitText } from '../dashboard/layout.js';
import { usePointer } from '../dashboard/pointer.js';
import { safeText } from '../dashboard/safe-text.js';
import { DASHBOARD_THEME } from '../dashboard/theme.js';

const { semantic } = DASHBOARD_THEME;

// The columns of the frame of a pane, and its rows without the rows of the header under the title.
export const paneColumns = 4;
export const paneRows = 4;

export function PaneLine({ children, ...style }) {
  return h(Text, { wrap: 'truncate-end', ...style }, safeText(children) || ' ');
}

// A framed pane. The one that takes the keys is blue, with a mark before its title. `tone` gives a pane that never does
// its own colour.
export function Pane({ title, header, focused, width, tone, onClick, onWheel, children }) {
  const click = usePointer(Boolean(onClick), onClick);
  const wheel = usePointer(Boolean(onWheel), onWheel, true);
  const color = semantic[tone ?? (focused ? 'selected' : 'muted')];
  const rule = { borderStyle: 'single', borderColor: color, borderTop: false, borderLeft: false, borderRight: false };
  return h(
    Box,
    { ref: click, flexDirection: 'column', flexShrink: 0, width },
    h(
      Box,
      { ref: wheel, flexDirection: 'column', borderStyle: 'single', borderColor: color, paddingX: 1 },
      h(
        Box,
        { flexDirection: 'column', flexShrink: 0, ...rule },
        h(PaneLine, { bold: true, color }, fitText(`${focused ? '› ' : ''}${title}`, width - paneColumns)),
        header,
      ),
      children,
    ),
  );
}
