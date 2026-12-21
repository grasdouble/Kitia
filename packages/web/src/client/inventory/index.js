import {
  createInventoryView,
  createLatestRequestIdentity,
  requestLatestInventory,
} from '@grasdouble/kitia-react-ui/inventory';
import { createElement, useEffect, useState } from 'react';

export async function loadInventory(scope, fetcher = globalThis.fetch) {
  const response = await fetcher(`/api/inventory?scope=${encodeURIComponent(scope)}`);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? `Inventory request failed: ${response.status}`);
  return result;
}

function Scope({ value, onChange }) {
  return createElement(
    'fieldset',
    null,
    createElement('legend', null, 'Scope'),
    ...['user', 'project'].map((scope) =>
      createElement(
        'label',
        { key: scope },
        createElement('input', {
          type: 'radio',
          name: 'inventory-scope',
          value: scope,
          checked: value === scope,
          onChange: () => onChange(scope),
        }),
        scope === 'user' ? 'User' : 'Project',
      ),
    ),
  );
}

function Filter({ value, onChange }) {
  return createElement(
    'label',
    null,
    'Filter inventory',
    createElement('input', { type: 'search', value, onChange: (event) => onChange(event.target.value) }),
  );
}

function Refresh({ onActivate }) {
  return createElement('button', { type: 'button', onClick: onActivate }, 'Rescan inventory');
}

const InventoryView = createInventoryView({
  Section: 'section',
  Heading: 'h1',
  Scope,
  Filter,
  Refresh,
  List: 'ul',
  Item: 'li',
  State: ({ state, message, count }) =>
    createElement(
      'p',
      { role: state === 'error' ? 'alert' : 'status' },
      message ?? (state === 'loading' ? 'Scanning…' : `${count} directories`),
    ),
});

function InventoryScreen(props) {
  const [scope, setScope] = useState(props.scope);
  const [filter, setFilter] = useState(props.filter ?? '');
  const [items, setItems] = useState(props.items ?? []);
  const [state, setState] = useState(props.state ?? 'loading');
  const [message, setMessage] = useState(props.message);
  const [requestIdentity] = useState(createLatestRequestIdentity);

  const scan = props.scan ?? loadInventory;

  async function rescan(selectedScope = scope) {
    setItems([]);
    setState('loading');
    setMessage(undefined);
    const outcome = await requestLatestInventory(selectedScope, scan, requestIdentity);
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
    void rescan(scope);
    return () => requestIdentity.invalidate();
  }, [scope, scan]);

  return createElement(InventoryView, {
    ...props,
    scope,
    filter,
    items,
    state,
    message,
    onScopeChange: (nextScope) => {
      props.onScopeChange?.(nextScope);
      if (nextScope === scope) return;
      requestIdentity.invalidate();
      setItems([]);
      setState('loading');
      setMessage(undefined);
      setScope(nextScope);
    },
    onFilterChange: (nextFilter) => {
      props.onFilterChange?.(nextFilter);
      setFilter(nextFilter);
    },
    onRefresh: () => {
      props.onRefresh?.();
      void rescan();
    },
  });
}

export function renderInventory(props) {
  return createElement(InventoryScreen, props);
}
