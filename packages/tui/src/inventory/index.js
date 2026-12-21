import { scanInventory } from '@grasdouble/kitia-application/inventory';
import { createInventoryDirectory, resolveInventoryRoot } from '@grasdouble/kitia-node-adapters/inventory';
import {
  createInventoryView,
  createLatestRequestIdentity,
  requestLatestInventory,
} from '@grasdouble/kitia-react-ui/inventory';
import { Box, Text, useInput } from 'ink';
import { createElement, useEffect, useState } from 'react';

function Scope({ value }) {
  return createElement(Text, null, `Scope: ${value === 'user' ? 'User' : 'Project'} (1 User / 2 Project)`);
}

function Filter({ value }) {
  return createElement(Text, null, `Filter: ${value} (F to edit)`);
}

function Refresh() {
  return createElement(Text, null, 'Rescan inventory: R');
}

function editInventoryFilter(input, key, filter, props, setFilter) {
  const next = key.backspace ? filter.slice(0, -1) : filter + input;
  setFilter(next);
  props.onFilterChange(next);
}

function handleInventoryNavigation(input, props, setEditing) {
  switch (input) {
    case 'f':
      setEditing(true);
      break;
    case 'r':
      props.onRefresh();
      break;
    case '1':
      props.onScopeChange('user');
      break;
    case '2':
      props.onScopeChange('project');
      break;
  }
}

function handleInventoryInput(input, key, editing, filter, props, setEditing, setFilter) {
  if (key.escape || key.return) return setEditing(false);
  if (editing) return editInventoryFilter(input, key, filter, props, setFilter);
  handleInventoryNavigation(input, props, setEditing);
}

const defaultInventoryDirectory = createInventoryDirectory();

function InventoryScreen(props) {
  const [editing, setEditing] = useState(false);
  const [scope, setScope] = useState(props.scope);
  const [filter, setFilter] = useState(props.filter);
  const [items, setItems] = useState(props.items ?? []);
  const [state, setState] = useState(props.state ?? 'loading');
  const [message, setMessage] = useState(props.message);
  const [requestIdentity] = useState(createLatestRequestIdentity);
  const inventoryDirectory = props.inventoryDirectory ?? defaultInventoryDirectory;

  async function refreshInventory(selectedScope = scope) {
    setItems([]);
    setState('loading');
    setMessage(undefined);
    const outcome = await requestLatestInventory(
      selectedScope,
      (requestedScope) => scanInventoryScope(requestedScope, inventoryDirectory, props.root),
      requestIdentity,
    );
    if (!requestIdentity.isLatest(outcome.request, selectedScope)) return;
    if (outcome.error) {
      setState('error');
      setMessage(outcome.error.message);
      return;
    }
    setItems(outcome.result.items);
    setState('ready');
  }

  useEffect(() => {
    void refreshInventory(scope);
    return () => requestIdentity.invalidate();
  }, [scope, props.root, inventoryDirectory]);
  useInput((input, key) => {
    const actions = {
      ...props,
      onRefresh: () => {
        props.onRefresh?.();
        void refreshInventory();
      },
      onScopeChange: (nextScope) => {
        props.onScopeChange?.(nextScope);
        if (nextScope === scope) return;
        requestIdentity.invalidate();
        setItems([]);
        setState('loading');
        setMessage(undefined);
        setScope(nextScope);
      },
    };
    handleInventoryInput(input, key, editing, filter, actions, setEditing, setFilter);
  });

  return createElement(InventoryView, { ...props, scope, filter, items, state, message });
}

const InventoryView = createInventoryView({
  Section: ({ children }) => createElement(Box, { flexDirection: 'column' }, children),
  Heading: ({ children }) => createElement(Text, { bold: true }, children),
  Scope,
  Filter: ({ value, onChange }) =>
    createElement(Box, null, createElement(Text, null, 'Filter: '), Filter({ value, onChange })),
  Refresh,
  List: ({ children }) => createElement(Box, { flexDirection: 'column' }, children),
  Item: ({ children }) => createElement(Text, null, children),
  State: ({ state, message, count }) =>
    createElement(Text, null, message ?? (state === 'loading' ? 'Scanning…' : `${count} directories`)),
});

export function renderInventory(props) {
  return createElement(InventoryScreen, props);
}

export function scanInventoryScope(scope, inventoryDirectory, suppliedRoot) {
  const root = suppliedRoot ?? resolveInventoryRoot(scope);
  return scanInventory({ scope, root }, { inventoryDirectory });
}
