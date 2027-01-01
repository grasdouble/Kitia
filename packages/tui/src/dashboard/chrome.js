import { Box, Text } from 'ink';
import { createElement as h, useLayoutEffect } from 'react';

import { usePanelRows, useSearchEdited } from './ownership.js';
import { ShortcutsPanel, wrapHints } from './shortcuts.js';
import { useTerminalSize } from './size-gate.js';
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

const searchHints = {
  Filters: ['TYPE to search', 'BACKSPACE edit', 'ENTER apply', 'ESC clear'],
  Navigation: ['↑↓ navigate'],
};

// The panel of a page that builds its hints from its state. `groups` holds the hints of each category; false ones are
// left out, and so is a category without any. While the search is edited, only its own keys work, which a `steady` panel
// does not tell. `compact` leaves out the rule under the title.
export function PageShortcuts({ groups, compact, steady }) {
  const searching = useSearchEdited() && !steady;
  const lines = Object.entries(searching ? searchHints : groups).flatMap(([category, hints]) => {
    const shown = hints.filter(Boolean);
    return shown.length ? [`${category}: ${shown.join(' · ')}`] : [];
  });
  return h(PanelLines, { lines, compact });
}

// Tells a wait how many rows it leaves to the panel: its frame, its title, the rule and the wrapped lines.
function PanelLines({ lines, compact }) {
  const { columns } = useTerminalSize();
  const rows = usePanelRows();
  const height = wrapHints(lines, columns - 4).length + 4;
  useLayoutEffect(() => {
    if (!rows) return;
    rows.current = height;
    return () => {
      rows.current = 0;
    };
  }, [height, rows]);
  return h(ShortcutsPanel, { lines, width: columns, compact });
}

function Tally({ label, value, tone, summary, width }) {
  return h(
    Panel,
    { tone, width },
    h(Text, { bold: true, color: semantic[tone] }, label),
    h(
      Box,
      { justifyContent: 'space-between' },
      h(Text, { dimColor: true }, summary),
      h(Text, { color: semantic[tone], bold: true }, value),
    ),
  );
}

function scopeBreakdown(resources = []) {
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
  // Three cards one column apart; the first one takes the columns left over.
  const { columns } = useTerminalSize();
  const width = Math.floor((columns - 2) / 3);
  return h(
    Box,
    { gap: 1, marginTop: 1, flexShrink: 0 },
    h(Tally, {
      label: 'PROJECT',
      width: columns - 2 - 2 * width,
      value: project?.length ?? 0,
      tone: 'panel',
      summary: scopeBreakdown(project),
    }),
    h(Tally, { width, label: 'USER', value: user?.length ?? 0, tone: 'primary', summary: scopeBreakdown(user) }),
    h(Tally, {
      label: 'UPDATES',
      width,
      value: updates,
      tone: updates + warnings ? 'warning' : 'success',
      summary: `${current} current · ${warnings} warning(s)`,
    }),
  );
}
