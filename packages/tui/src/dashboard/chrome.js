import { Box, Text, useWindowSize } from 'ink';
import { createElement as h } from 'react';

import { DASHBOARD_THEME } from './theme.js';

const { semantic } = DASHBOARD_THEME;

export function useSpaciousDashboard() {
  const { columns, rows } = useWindowSize();
  return columns >= 100 && rows >= 45;
}

export function Panel({ children, tone = 'panel', ...layout }) {
  return h(
    Box,
    { flexDirection: 'column', borderStyle: 'single', borderColor: semantic[tone], paddingX: 1, ...layout },
    children,
  );
}

export function ScreenPanel({ children, ...layout }) {
  const { rows } = useWindowSize();
  if (rows < 30) return h(Box, { flexDirection: 'column', ...layout }, children);
  return h(Panel, layout, children);
}

export function SectionTitle({ children }) {
  return h(Text, { bold: true, color: semantic.primary }, children);
}

export function NavigationBar({ children }) {
  const spacious = useSpaciousDashboard();
  return h(
    Box,
    {
      flexWrap: 'wrap',
      columnGap: 2,
      borderStyle: spacious ? 'single' : undefined,
      borderColor: semantic.muted,
      paddingX: spacious ? 1 : 0,
    },
    children,
  );
}

const shortcuts = {
  inventory: [
    ['Actions', 'A Add · G Manage Catalog · R refresh inventory · H unmanaged · P preview · D remove'],
    ['Navigation', '1 User / 2 Project · ↑↓ select · Tab focus · ? guide · Q quit'],
  ],
  browse: [
    ['Actions', 'I install · P preview · V revisions · F search'],
    ['Filters', 'C catalog · K kind · L license · T tag · S status · O sort'],
  ],
  catalogs: [
    ['Actions', 'A add · P presets · I import · X export · Shift-R refresh all'],
    ['Navigation', 'F search · S sort · 1–9 select'],
  ],
  marketplace: [
    ['Actions', 'A add · G manage marketplace · I installed plugins'],
    ['Navigation', 'B back to Catalog · Tab focus · ? guide'],
  ],
};

export function ShortcutPanel({ page }) {
  const { rows } = useWindowSize();
  if (rows < 38) return null;
  return h(
    Panel,
    { tone: 'primary', marginTop: 1 },
    h(SectionTitle, null, 'SHORTCUTS'),
    shortcuts[page].map(([label, hint]) =>
      h(Text, { key: label }, h(Text, { bold: true, color: semantic.shortcut }, `${label}: `), hint),
    ),
  );
}

function Tally({ label, status, value, tone }) {
  return h(
    Panel,
    { tone, flexGrow: 1, flexBasis: 0 },
    h(Text, { bold: true, color: semantic[tone] }, label),
    h(
      Box,
      { justifyContent: 'space-between', gap: 1 },
      h(Text, { color: semantic.muted, wrap: 'truncate-end' }, status),
      h(Text, { color: semantic[tone], bold: true }, value),
    ),
  );
}

function ScopeTally({ resources, label, tone }) {
  const managed = resources?.filter((item) => item.managed).length;
  return h(Tally, {
    label,
    tone,
    value: resources?.length ?? '…',
    status: resources ? `${managed} managed · ${resources.length - managed} unmanaged` : 'Loading…',
  });
}

export function DetailMetadata({ children }) {
  return useSpaciousDashboard() ? children : null;
}

export function InventorySummary({ project, user, updates, children }) {
  const spacious = useSpaciousDashboard();
  if (!spacious) return children;
  return h(
    Box,
    { gap: 2, marginTop: 1 },
    h(ScopeTally, { label: 'PROJECT', resources: project, tone: 'panel' }),
    h(ScopeTally, { label: 'USER', resources: user, tone: 'primary' }),
    h(Tally, { label: 'UPDATES', status: 'In the selected scope', value: updates, tone: 'warning' }),
  );
}
