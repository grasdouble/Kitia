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

const navigationHints = 'I Catalog · M Marketplace · ? guide · Q quit';

const shortcuts = {
  inventory: [
    ['Actions', 'A Add · G Manage Catalog · R refresh inventory · H unmanaged · P preview · Delete remove'],
    ['Filters', 'F search'],
    ['Navigation', '1 User / 2 Project · ↑↓ select · Tab focus'],
  ],
  browse: [
    ['Actions', 'Enter install · P preview · V revisions · F search'],
    ['Filters', 'C catalog · K kind · L license · T tag · S status · O sort · Esc back'],
  ],
  catalogs: [
    ['Actions', 'A add · P presets · Shift-I import · X export · Shift-R refresh all'],
    ['Navigation', 'F search · S sort · 1–9 select'],
  ],
  marketplace: [
    ['Actions', 'A Add · G Manage Marketplace · R refresh inventory'],
    ['Filters', 'F search · Tab to sort'],
    ['Navigation', '1 User / 2 Project · ↑↓ select'],
  ],
  'marketplace-offers': [
    ['Actions', 'N install · P preview/audit · R reload · Esc back'],
    ['Filters', 'F search · Tab to Client / Marketplace / Sort by'],
    ['Navigation', '↑↓ select · Tab focus'],
  ],
  'marketplace-management': [
    ['Actions', 'A register · L reload · 1–9 details actions · Esc back'],
    ['Filters', 'F search · S sort'],
    ['Navigation', '↑↓ select · Tab focus'],
  ],
};

export function ShortcutPanel({ page }) {
  const { rows, columns } = useWindowSize();
  if (rows < 38 && (columns < 76 || rows < 29)) return h(Text, { dimColor: true }, navigationHints);
  const entries = shortcuts[page];
  return h(
    Panel,
    { tone: 'primary', marginTop: 1 },
    h(SectionTitle, null, 'SHORTCUTS'),
    entries.map(([label, hint], index) =>
      h(
        Text,
        { key: label },
        h(Text, { bold: true, color: semantic.shortcut }, `${label}: `),
        hint,
        index === entries.length - 1 ? ` · ${navigationHints}` : null,
      ),
    ),
  );
}

function Tally({ label, value, tone, summary }) {
  return h(
    Panel,
    { tone, flexGrow: 1, flexBasis: 0, paddingX: summary === undefined ? 0 : 1 },
    summary === undefined ? null : h(Text, { bold: true, color: semantic[tone] }, label),
    h(
      Box,
      { justifyContent: 'space-between' },
      h(
        Text,
        { bold: summary === undefined, color: summary === undefined ? semantic[tone] : undefined },
        summary ?? label,
      ),
      h(Text, { color: semantic[tone], bold: true }, value),
    ),
  );
}

export function DetailHeading({ children }) {
  const spacious = useSpaciousDashboard();
  return h(SectionTitle, null, spacious ? children.toUpperCase() : children);
}

export function DetailMetadata({ children }) {
  const spacious = useSpaciousDashboard();
  const { rows } = useWindowSize();
  return spacious && rows >= 55 ? children : null;
}

function inventoryBreakdown(resources) {
  if (!resources) return 'Loading inventory…';
  let managed = 0;
  for (const resource of resources) if (resource.managed) managed += 1;
  return `${managed} managed · ${resources.length - managed} unmanaged`;
}

function updateBreakdown(resources) {
  let current = 0;
  let warnings = 0;
  for (const resource of resources) {
    if (resource.status === 'current' && !resource.updateAvailable) current += 1;
    if (resource.issues?.length) warnings += 1;
  }
  return `${current} current · ${warnings} warning(s)`;
}

export function InventoryHeading({ children }) {
  const { rows } = useWindowSize();
  const spacious = useSpaciousDashboard();
  if (rows >= 55 && spacious) return null;
  return h(Text, { bold: true }, children);
}

export function InventorySummary({ project, user, updates, active, children }) {
  const spacious = useSpaciousDashboard();
  const { rows } = useWindowSize();
  const expanded = rows >= 55;
  if (!spacious) return children;
  return h(
    Box,
    { gap: 1, marginTop: 1 },
    h(Tally, {
      label: 'PROJECT',
      value: project?.length ?? '…',
      tone: 'panel',
      summary: expanded ? inventoryBreakdown(project) : undefined,
    }),
    h(Tally, {
      label: 'USER',
      value: user?.length ?? '…',
      tone: 'primary',
      summary: expanded ? inventoryBreakdown(user) : undefined,
    }),
    h(Tally, {
      label: 'UPDATES',
      value: updates,
      tone: 'warning',
      summary: expanded ? updateBreakdown(active) : undefined,
    }),
  );
}
