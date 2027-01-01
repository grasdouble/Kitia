import { Box, Text, useFocus, useInput } from 'ink';
import { createElement as h } from 'react';

import { useMarkedFocus } from './focus.js';
import { useKeyboardOwners } from './ownership.js';
import { usePointer } from './pointer.js';
import { useDashboardActive, useDialogOpen, useNavigationBlocked } from './primitives.js';
import { useTerminalSize } from './size-gate.js';
import { DASHBOARD_THEME } from './theme.js';

const { semantic } = DASHBOARD_THEME;
export const tabsFocus = 'tabs';

function Tab({ label, selected, focused, active, padding, onSelect }) {
  const hit = usePointer(active, onSelect);
  return h(
    Box,
    { ref: hit, paddingX: padding, flexShrink: 0 },
    h(Text, { color: selected ? semantic.primary : semantic.muted, bold: focused }, label),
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

// A letter works with Shift or Caps Lock too, but Shift+I imports catalogs on their page.
const commandLetter = (input, page) => (input === 'I' && page === 'catalogs' ? input : input.toLocaleLowerCase());

export function DashboardTabs({ page, installed, onCatalog, onMarketplace, onGuide, onExit }) {
  const { columns } = useTerminalSize();
  const active = useDashboardActive();
  const blocked = useNavigationBlocked();
  const dialogOpen = useDialogOpen();
  const clicked = (select) => () => {
    if (!dialogOpen()) select?.();
  };
  const marketplace = page === 'marketplace';
  // As in the legacy TUI, the tab bar is the first Tab stop of every page, and the arrows change section there.
  const { isFocused } = useFocus({ id: tabsFocus, isActive: active });
  const marked = useMarkedFocus(isFocused);
  const owners = useKeyboardOwners();
  const marker = (selected) => (selected && marked ? '› ' : '');
  const catalogLabel = `${marker(!marketplace)}Catalog ${installed}`;
  const marketLabel = `${marker(marketplace)}Marketplace`;
  const padding = 1;
  const gap = 2;
  const catalogWidth = catalogLabel.length + 2 * padding;
  const commands = { i: onCatalog, m: onMarketplace, '?': () => !owners?.withoutGuide && onGuide?.(), q: onExit };
  useInput(
    (input, key) => {
      if (blocked()) return;
      if (isFocused && (key.leftArrow || key.rightArrow)) return marketplace ? onCatalog() : onMarketplace();
      if (input.length === 1) commands[commandLetter(input, page)]?.();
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
        borderStyle: 'single',
        borderColor: semantic.muted,
        borderBottom: false,
      },
      h(Tab, {
        label: catalogLabel,
        selected: !marketplace,
        focused: !marketplace && marked,
        active,
        padding,
        onSelect: clicked(onCatalog),
      }),
      h(Tab, {
        label: marketLabel,
        selected: marketplace,
        focused: marketplace && marked,
        active,
        padding,
        onSelect: clicked(onMarketplace),
      }),
    ),
    underline(
      columns,
      padding + (marketplace ? catalogWidth + gap : 0),
      marketplace ? marketLabel.length + 2 * padding : catalogWidth,
    ),
  );
}
