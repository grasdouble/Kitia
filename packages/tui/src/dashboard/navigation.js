import { Box, Text, useInput, useWindowSize } from 'ink';
import { createElement as h } from 'react';

import { usePointer } from './pointer.js';
import { useDashboardActive, useNavigationBlocked } from './primitives.js';
import { DASHBOARD_THEME } from './theme.js';

const { semantic } = DASHBOARD_THEME;

function Tab({ label, selected, active, padding, onSelect }) {
  const hit = usePointer(active, onSelect);
  return h(
    Box,
    { ref: hit, paddingX: padding, flexShrink: 0 },
    h(Text, { color: selected ? semantic.primary : semantic.muted, bold: selected }, label),
  );
}

function underline(columns, before, selectedWidth) {
  return h(
    Text,
    { color: semantic.muted },
    `└${'─'.repeat(before)}`,
    h(Text, { color: semantic.primary }, '─'.repeat(selectedWidth)),
    `${'─'.repeat(columns - 2 - before - selectedWidth)}┘`,
  );
}

export function DashboardTabs({ page, installed, onCatalog, onMarketplace, onGuide, onExit }) {
  const { columns } = useWindowSize();
  const active = useDashboardActive();
  const blocked = useNavigationBlocked();
  const marketplace = page === 'marketplace';
  const catalogLabel = `Catalog ${installed}`;
  const marketLabel = columns < 43 ? 'Market' : 'Marketplace';
  const framed = columns >= 43;
  const padding = columns >= 64 ? 1 : 0;
  const gap = columns >= 64 ? 2 : 1;
  const catalogWidth = catalogLabel.length + 2 * padding;
  const commands = { i: onCatalog, m: onMarketplace, '?': onGuide, q: onExit };
  useInput(
    (input) => {
      if (input.length === 1 && !blocked()) commands[input]?.();
    },
    { isActive: active },
  );
  return h(
    Box,
    { flexDirection: 'column' },
    h(
      Box,
      {
        columnGap: gap,
        paddingX: padding,
        borderStyle: framed ? 'single' : undefined,
        borderColor: semantic.muted,
        borderBottom: false,
      },
      h(Tab, { label: catalogLabel, selected: !marketplace, active, padding, onSelect: onCatalog }),
      h(Tab, { label: marketLabel, selected: marketplace, active, padding, onSelect: onMarketplace }),
    ),
    framed &&
      underline(
        columns,
        padding + (marketplace ? catalogWidth + gap : 0),
        marketplace ? marketLabel.length + 2 * padding : catalogWidth,
      ),
  );
}
