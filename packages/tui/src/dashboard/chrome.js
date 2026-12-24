import { Box, Text } from 'ink';
import { createElement as h } from 'react';

import { DASHBOARD_THEME } from './theme.js';

const { semantic } = DASHBOARD_THEME;

export function Panel({ children, tone = 'panel', ...layout }) {
  return h(
    Box,
    { flexDirection: 'column', borderStyle: 'single', borderColor: semantic[tone], paddingX: 1, ...layout },
    children,
  );
}

export function SectionTitle({ children }) {
  return h(Text, { bold: true, color: semantic.primary }, children);
}

const navigationHints = 'I Catalog · M Marketplace · ? guide · Q quit';

const shortcuts = {
  inventory: [
    [
      'Actions',
      'A Add · G Manage Catalog · R refresh inventory · Shift+U update all · H unmanaged · P preview · V revisions · ' +
        'U update · Delete remove',
    ],
    ['Filters', 'F filter · C catalog · K kind · L license'],
    ['Display', '? guide · D details'],
    ['Navigation', 'I Catalog · M Marketplace · 1 User / 2 Project · ←/→ scope · ↑↓ navigate · Q quit'],
  ],
  browse: [
    ['Actions', 'Enter install · P preview · V revisions · F search'],
    ['Filters', 'C catalog · K kind · L license · T tag · S status · O sort · Esc back'],
  ],
  catalogs: [
    [
      'Actions',
      'A add · P presets · E edit · R refresh · Shift+R refresh all · Delete remove · Shift+I import · X export',
    ],
    ['Filters', 'F filter · Tab focus controls'],
    ['Display', '? guide · D details'],
    ['Navigation', 'I Catalog · M Marketplace · ↑↓ navigate · Esc back · Q quit'],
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

// The installed and managed catalogs fill the terminal and list their navigation keys themselves, in the legacy order.
const filledPages = new Set(['inventory', 'catalogs']);

export function ShortcutPanel({ page }) {
  const entries = shortcuts[page];
  const filled = filledPages.has(page);
  const last = filled ? -1 : entries.length - 1;
  return h(
    Panel,
    // As in the legacy TUI, the shortcuts of a filled page follow its workspace directly.
    { tone: 'primary', marginTop: filled ? 0 : 1, flexShrink: 0 },
    h(SectionTitle, null, 'SHORTCUTS'),
    entries.map(([label, hint], index) =>
      h(
        Text,
        { key: label },
        h(Text, { bold: true, color: semantic.shortcut }, `${label}: `),
        hint,
        index === last ? ` · ${navigationHints}` : null,
      ),
    ),
  );
}

function Tally({ label, value, tone, summary }) {
  return h(
    Panel,
    { tone, flexGrow: 1, flexBasis: 0 },
    h(Text, { bold: true, color: semantic[tone] }, label),
    h(
      Box,
      { justifyContent: 'space-between' },
      h(Text, null, summary),
      h(Text, { color: semantic[tone], bold: true }, value),
    ),
  );
}

export function DetailHeading({ children }) {
  return h(SectionTitle, null, children.toUpperCase());
}

function scopeBreakdown(resources) {
  if (!resources) return 'Loading inventory…';
  const managed = resources.filter((resource) => resource.managed).length;
  return `${managed} managed · ${resources.length - managed} unmanaged`;
}

// As in the legacy TUI, the tallies count the managed resources of both scopes.
function updateTally(resources) {
  const managed = resources.filter((resource) => resource.managed);
  const pending = managed.filter((resource) => !resource.updateAvailable);
  const current = pending.filter((resource) => resource.status === 'current').length;
  return { updates: managed.length - pending.length, current, warnings: pending.length - current };
}

export function InventorySummary({ project, user }) {
  const { updates, current, warnings } = updateTally([...(project ?? []), ...(user ?? [])]);
  return h(
    Box,
    { gap: 1, marginTop: 1, flexShrink: 0 },
    h(Tally, {
      label: 'PROJECT',
      value: project?.length ?? '…',
      tone: 'panel',
      summary: scopeBreakdown(project),
    }),
    h(Tally, { label: 'USER', value: user?.length ?? '…', tone: 'primary', summary: scopeBreakdown(user) }),
    h(Tally, {
      label: 'UPDATES',
      value: updates,
      tone: updates + warnings ? 'warning' : 'success',
      summary: `${current} current · ${warnings} warning(s)`,
    }),
  );
}
