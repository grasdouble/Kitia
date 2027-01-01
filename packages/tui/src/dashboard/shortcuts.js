import { Box, Text } from 'ink';
import { createElement as h } from 'react';

import { fitText, wrapText } from './layout.js';
import { DASHBOARD_THEME } from './theme.js';

const { semantic } = DASHBOARD_THEME;

const categories = ['Actions', 'Filters', 'Display', 'Navigation'];
// The first group a hint matches, and Actions otherwise.
const categoryWords = [
  ['Filters', /FILTER|SEARCH|TYPE TO|BACKSPACE|APPLY|CLEAR/u],
  ['Display', /DETAILS|PANEL/u],
  ['Navigation', /↑|↓|←|→|PGUP|PGDN|TAB|NAVIGATE|SELECT|CHOOSE|MOVE|GUIDE|QUIT|BACK|NEXT|FINISH|INVENTORY/u],
];
const emphasized = /((?:Actions|Filters|Display|Navigation):|Delete|BACKSPACE|ENTER|ESC|PgUp|PgDn|↑↓|[A-Z])/u;

function categoryOf(hint) {
  const words = hint.toUpperCase();
  return categoryWords.find(([, pattern]) => pattern.test(words))?.[0] ?? 'Actions';
}

// The lines of the keys of a dialog, written `KEY ACTION · KEY ACTION`: each group is under its own heading.
export function hintLines(hint) {
  const hints = hint.split(' · ');
  return categories.flatMap((category) => {
    const group = hints.filter((entry) => categoryOf(entry) === category);
    return group.length ? [category, group.join(' · ')] : [];
  });
}

// Lines break between two shortcuts, never inside one that fits.
export function wrapHints(lines, width) {
  return lines.flatMap((line) => {
    const rows = [];
    for (const hint of line.split(' · ')) {
      const joined = `${rows.at(-1)} · ${hint}`;
      if (rows.length && joined.length <= width) rows[rows.length - 1] = joined;
      else rows.push(hint);
    }
    return rows.flatMap((row) => wrapText(row, width));
  });
}

function ShortcutLine({ line, width }) {
  const text = fitText(line, width);
  if (categories.includes(text)) return h(Text, { bold: true, color: semantic.shortcut }, text);
  return h(
    Text,
    { dimColor: true },
    text
      .split(new RegExp(emphasized, 'gu'))
      .map((part, index) =>
        index % 2
          ? h(Text, { key: index, bold: true, color: part.endsWith(':') ? semantic.shortcut : semantic.primary }, part)
          : part,
      ),
  );
}

// A border, so that a dialog does not color what is behind the line.
export function Rule({ tone }) {
  const sides = { borderTop: false, borderLeft: false, borderRight: false };
  return h(Box, { flexShrink: 0, borderStyle: 'single', borderColor: semantic[tone], ...sides });
}

// `compact` leaves out the rule under the title. `background` is the color of the dialog the panel belongs to.
export function ShortcutsPanel({ lines, width, tone = 'primary', compact, background }) {
  const inner = Math.max(1, width - 4);
  return h(
    Box,
    {
      flexDirection: 'column',
      flexShrink: 0,
      width,
      borderStyle: 'single',
      borderColor: semantic[tone],
      backgroundColor: background,
      paddingX: 1,
    },
    h(Text, { bold: true, color: semantic[tone] }, 'SHORTCUTS'),
    compact ? null : h(Rule, { tone }),
    wrapHints(lines, inner).map((line, index) => h(ShortcutLine, { key: index, line, width: inner })),
  );
}
