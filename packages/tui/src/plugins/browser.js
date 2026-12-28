import { useFocusManager, useInput } from 'ink';
import { createElement as h, useEffect, useRef, useState } from 'react';

import { handleMenuInput } from '../catalogs/facet-menu.js';
import { useControlFocused, useListFocus } from '../dashboard/focus.js';
import { tabsFocus } from '../dashboard/navigation.js';
import { useKeyboardOwners } from '../dashboard/ownership.js';
import { Action, Box, useDashboardActive, useSearching } from '../dashboard/primitives.js';
import {
  clampedIndex,
  DetailsPane,
  TableNote,
  TablePane,
  TableRow,
  TableRows,
  useListWheel,
} from '../dashboard/workspace.js';
import { clientsOf } from './offer-list.js';

// What the pages of the native marketplaces have in common: their list, their details, their actions and their keys.

// The title, the tabs, the filters and the actions.
export const rowsAbove = 15;

// The marker, the name, and room for the three clients.
const clientsWidth = 19;
const clientsColumns = (width) => [1, Math.max(8, width - clientsWidth - 3), clientsWidth];
const clientTags = { claude: 'Claude', copilot: 'Copilot', omp: 'OMP' };

const taggedClients = (markets) =>
  clientsOf(markets)
    .map((client) => clientTags[client])
    .join('/') || 'Not registered';

// The row an arrow moves to.
function rowBeside(rows, selected, key) {
  const step = Number(key.downArrow) - Number(key.upArrow);
  return step ? rows[clampedIndex(rows.indexOf(selected), step, rows.length)] : undefined;
}

// The list stops at both ends. An arrow or the wheel takes the focus from any control, the search included. `marketsOf` gives the
// registrations of a row.
export function MarketTable({ title, heading, rows, selected, marketsOf, tone, onSelect, empty }) {
  const owners = useKeyboardOwners();
  const searching = useSearching();
  const focusList = useListFocus();
  const select = (row) => {
    focusList();
    onSelect(row.key);
  };
  // An open filter keeps the arrows and the wheel.
  const held = () => Boolean(owners?.size) && !searching();
  const wheel = useListWheel(rows.indexOf(selected), rows.length, (index) => held() || select(rows[index]));
  useInput(
    (_input, key) => {
      if (held()) return;
      const row = rowBeside(rows, selected, key);
      if (row) select(row);
    },
    { isActive: useDashboardActive() && rows.length > 0 },
  );
  return h(
    TablePane,
    { title, count: rows.length, columns: clientsColumns, headings: ['', heading, 'CLIENTS'], pointer: wheel },
    h(
      TableRows,
      {
        selected: rows.indexOf(selected),
        rows: rows.map((row) =>
          h(TableRow, {
            key: row.key,
            values: [row.name, taggedClients(marketsOf(row))],
            tone,
            selected: selected === row,
            onActivate: () => onSelect(row.key),
          }),
        ),
        onPage: (index) => {
          focusList();
          onSelect(rows[index].key);
        },
      },
      rows.length ? null : h(TableNote, null, empty),
    ),
  );
}

// The details of the selected row over its actions.
export function ActionPane({ scrollKey, actions, priorityRows, children }) {
  const buttons = actions.map((action) => h(Action, { key: action.label, ...action }));
  const footer = buttons.length ? h(Box, { controls: 'details' }, buttons) : undefined;
  return h(DetailsPane, { inventory: true, scrollKey, footer, priorityRows }, children);
}

// The listing of the session. The first read shows in the list; `reload` covers the page, and keeps what it had until it
// ends. `onRead` tells the rest of the dashboard about the inventory that came with it.
export function useListing(listing, onRead) {
  const [state, setState] = useState(() => ({ value: listing.current() }));
  const mounted = useRef(true);
  const read = async () => {
    const value = await listing.read();
    if (mounted.current) setState({ value });
  };
  useEffect(() => {
    mounted.current = true;
    if (!listing.current())
      read().then(onRead, (error) => {
        if (mounted.current) setState({ error });
      });
    return () => {
      mounted.current = false;
    };
  }, []);
  const reload = async () => {
    listing.invalidate();
    await read();
    onRead();
  };
  return { ...state, loading: !state.value && !state.error, reload };
}

// The keys of the page that belong to no control. As in the legacy TUI, the open tab goes back to its first page.
// `press` gets the other ones, and whether a control has the focus.
export function useBrowserKeys({ menu, onBack, press }) {
  const owners = useKeyboardOwners();
  const controlFocused = useControlFocused();
  const { activeId } = useFocusManager();
  const reopens = (input, key) => activeId === tabsFocus && (key.return || input === ' ');
  useInput(
    (input, key) => {
      if (menu?.input) return handleMenuInput(input, key, menu.input);
      if (owners?.size) return;
      if (key.escape || reopens(input, key)) return onBack();
      press(input, key, controlFocused);
    },
    { isActive: useDashboardActive() },
  );
}

// `register` is only for the page that manages the marketplaces.
export function BrowserToolbar({ onBack, register, loading, reload, reloadKey, issues, openIssues }) {
  return h(
    Box,
    { row: true, controls: 'toolbar', flush: true },
    h(Action, { label: 'Back to Marketplace', onActivate: onBack }),
    register && h(Action, { label: 'Register marketplace', shortcut: 'a', onActivate: register }),
    h(Action, { label: 'Reload list', shortcut: reloadKey, disabled: loading, onActivate: reload }),
    issues.length > 0 && h(Action, { label: `Client / marketplace issues (${issues.length})`, onActivate: openIssues }),
  );
}
