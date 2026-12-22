import {
  discoverNativeMarketplaces,
  registerNativeMarketplace,
  browseNativeMarketplaceOffers,
  refreshNativeMarketplace,
  removeNativeMarketplace,
} from '@grasdouble/kitia-application/plugins';
import { createNativeMarketplaceList, createNativeMarketplaceOfferResult } from '@grasdouble/kitia-react-ui/plugins';
import { Box, Text, useInput } from 'ink';
import { createElement, useMemo, useRef, useState } from 'react';

export async function listNativeMarketplaces(clients, ports) {
  const inventory = await discoverNativeMarketplaces(clients, ports);
  const discovered = ports.discoverSources ? await ports.discoverSources() : [];
  return { ...inventory, discovered };
}

export function registerNativeMarketplaceCommand(source, clients, ports) {
  return registerNativeMarketplace(source, clients, ports);
}
export function browseNativeMarketplaceOffersCommand(client, name, ports) {
  return browseNativeMarketplaceOffers(client, name, ports);
}

export function refreshNativeMarketplaceCommand(client, registrationId, ports) {
  return refreshNativeMarketplace(client, registrationId, ports);
}

export function removeNativeMarketplaceCommand(client, registrationId, ports) {
  return removeNativeMarketplace(client, registrationId, ports);
}

function handleFilterInput(input, key, setFilter, setEditing) {
  if (key.escape || key.return) return setEditing(false);
  if (key.backspace) return setFilter((value) => value.slice(0, -1));
  if (input) setFilter((value) => value + input);
}

function activateNumberedAction(input, actions, activate) {
  const index = Number(input) - 1;
  if (!Number.isInteger(index) || index < 0) return;
  const action = actions.current[index];
  if (action) void activate(action);
}

function handleMarketplaceInput(input, actions, setEditing, setSort, reload, activate) {
  if (input === 'f') return setEditing(true);
  if (input === 's') return setSort((value) => (value === 'name' ? 'source' : 'name'));
  if (input === 'l') return void reload();
  activateNumberedAction(input, actions, activate);
}

function confirmMarketplaceInput(input, key, pending, clear) {
  const accept = key.return || input === 'y';
  if (!accept && !key.escape && input !== 'n') return;
  pending.resolve(accept);
  clear(null);
}

function MarketplaceScreen(props) {
  const [data, setData] = useState(props.data);
  const [filter, setFilter] = useState('');
  const [editing, setEditing] = useState(false);
  const [sort, setSort] = useState('name');
  const [offerResult, setOfferResult] = useState(null);
  const [offerLoading, setOfferLoading] = useState(false);
  const [offerError, setOfferError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [pending, setPending] = useState(null);
  const actions = useRef([]);
  const reload = async () => setData(await props.load());
  const activate = async (action) => {
    setActionError(null);
    try {
      return await action();
    } catch (error) {
      setActionError(error);
      return [];
    }
  };
  const mutate = (label, action) =>
    activate(async () => {
      if (props.confirmMutations && !(await new Promise((resolve) => setPending({ label, resolve })))) return [];
      const result = await action();
      await reload();
      return result;
    });
  const browse = async (sourceId, registrations) => {
    setOfferLoading(true);
    setOfferError(null);
    try {
      setOfferResult(await props.browse(sourceId, registrations));
    } catch (error) {
      setOfferError(error);
    } finally {
      setOfferLoading(false);
    }
  };
  useInput(
    (input, key) => {
      if (pending) return confirmMarketplaceInput(input, key, pending, setPending);
      if (editing) return handleFilterInput(input, key, setFilter, setEditing);
      return handleMarketplaceInput(input, actions, setEditing, setSort, reload, activate);
    },
    { isActive: props.active ?? true },
  );
  const OfferResult = createNativeMarketplaceOfferResult({
    Section: ({ children }) => createElement(Box, { flexDirection: 'column' }, children),
    Heading: ({ children }) => createElement(Text, { bold: true }, children),
    List: ({ children }) => createElement(Box, { flexDirection: 'column' }, children),
    Row: ({ label }) => createElement(Text, null, label),
    State: ({ label }) => createElement(Text, null, label),
  });
  const List = useMemo(
    () =>
      createNativeMarketplaceList({
        Section: ({ children }) => createElement(Box, { flexDirection: 'column' }, children),
        Heading: ({ children }) => createElement(Text, { bold: true }, children),
        Filter: ({ value }) => createElement(Text, null, `Search: ${value} (F)`),
        Sort: ({ value }) => createElement(Text, null, `Sort by: ${value} (S)`),
        Reload: () => createElement(Text, null, 'Reload marketplaces: L'),
        List: ({ children }) => createElement(Box, { flexDirection: 'column' }, children),
        Row: ({ label, actions: children }) =>
          createElement(Box, { flexDirection: 'column' }, createElement(Text, null, label), ...children),
        Action: ({ label, onActivate }) => {
          actions.current.push(() => onActivate());
          return createElement(Text, null, `${actions.current.length}. ${label}`);
        },
        Choice: ({ client, checked, onToggle }) => {
          actions.current.push(onToggle);
          return createElement(Text, null, `${actions.current.length}. ${checked ? '[x]' : '[ ]'} ${client}`);
        },
        State: ({ label }) => createElement(Text, null, label),
      }),
    [actions],
  );
  actions.current = [];
  return createElement(
    Box,
    { flexDirection: 'column' },
    createElement(List, {
      ...data,
      title: props.title ?? 'Native marketplaces',
      filter,
      onFilterChange: setFilter,
      sort,
      onSortChange: setSort,
      clients: props.clients,
      onReload: reload,
      onBrowse: browse,
      onRegister: (source, clients) =>
        mutate(`Register ${source.name ?? source.source} for ${clients.join(', ')}`, () =>
          props.register(source, clients),
        ),
      onRefresh: (client, id) => mutate(`Refresh ${id} (${client})`, () => props.refresh(client, id)),
      onRemove: (client, id) => mutate(`Remove ${id} (${client})`, () => props.remove(client, id)),
    }),
    actionError ? createElement(Text, null, actionError.message) : null,
    pending ? createElement(Text, null, `${pending.label}? Press Y to confirm or N to cancel.`) : null,
    offerResult || offerLoading || offerError
      ? createElement(OfferResult, { result: offerResult, loading: offerLoading, error: offerError, filter })
      : null,
  );
}

export function renderNativeMarketplaces(props) {
  return createElement(MarketplaceScreen, props);
}

export {
  createNativePluginActions,
  renderCatalogPluginTargets,
  renderNativePluginInventory,
  renderNativePluginPage,
} from './native.js';
