import {
  discoverNativeMarketplaces,
  registerNativeMarketplace,
  browseNativeMarketplaceOffers,
  refreshNativeMarketplace,
  removeNativeMarketplace,
} from '@grasdouble/kitia-application/plugins';
import { createNativeMarketplaceList, createNativeMarketplaceOfferResult } from '@grasdouble/kitia-react-ui/plugins';
import { Box, Text, useInput } from 'ink';
import { Children, cloneElement, createElement, useMemo, useRef, useState } from 'react';

import { useKeyboardOwner } from '../dashboard/ownership.js';
import { usePointer } from '../dashboard/pointer.js';
import {
  Action as DashboardAction,
  Box as DashboardBox,
  DashboardOverlay,
  Dialog,
  Enabled,
  Field,
  Select,
  useBlockNavigation,
  useNavigationBlocked,
  useSearching,
} from '../dashboard/primitives.js';
import {
  clampedIndex,
  DetailsPane,
  TableColumns,
  TablePane,
  TableRows,
  useListWheel,
  Workspace,
} from '../dashboard/workspace.js';
import { clientsColumn, MarketplaceBack, MarketplaceFilterRow, MarketplaceIssues } from './workspace.js';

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

function MarketplaceRowEntry() {
  return null;
}

function MarketplaceTableRow({ row, selected, active, onSelect, joined }) {
  const { label, name: marketplace, clients } = row;
  const hit = usePointer(active, onSelect);
  if (joined)
    return createElement(TableColumns, {
      selected,
      pointer: hit,
      cells: [
        { value: `${selected ? '›' : ' '} ${marketplace}` },
        clientsColumn(clients?.join(' / ') || 'Not registered'),
      ],
    });
  const [name, ...metadata] = label.split(' · ');
  return createElement(
    Box,
    { ref: hit, flexDirection: 'row', width: '100%', gap: 1 },
    createElement(
      Text,
      { bold: selected, inverse: selected },
      `${selected ? '›' : ' '} ${name}${metadata.length ? ` · ${metadata.join(' · ')}` : ''}`,
    ),
  );
}

// The details actions register their numbers as they render. Clearing the registry and rendering them happen together:
// React may run the table again for an unchanged selection and then discard what it rendered.
function NumberedActions({ registry, elements }) {
  registry.current = [];
  return elements.map((element) => cloneElement(element));
}

function marketplaceDetails(Text, selected) {
  if (!selected) return createElement(Text, null, 'Select a marketplace to view its details.');
  return [
    createElement(Text, { key: 'kind', dimColor: true }, 'marketplace'),
    createElement(Text, { key: 'name', bold: true }, selected.props.name ?? selected.props.label),
    createElement(
      Text,
      { key: 'description' },
      selected.props.registered ? 'Registered marketplace' : 'Discovered marketplace source',
    ),
    createElement(Text, { key: 'source-label', bold: true }, 'SOURCE'),
    createElement(Text, { key: 'source' }, selected.props.source ?? 'Not reported'),
    createElement(Text, { key: 'clients-label', bold: true }, 'CLIENTS'),
    createElement(Text, { key: 'clients' }, selected.props.clients?.join(', ') || 'Not reported'),
  ];
}

function MarketplaceTable({ children, active, actions, joined }) {
  const blocked = useNavigationBlocked();
  const searching = useSearching();
  const rows = Children.toArray(children);
  const [selectedKey, setSelectedKey] = useState(rows[0]?.key ?? null);
  const selectedIndex = Math.max(
    0,
    rows.findIndex(({ key }) => key === selectedKey),
  );
  const selected = rows[selectedIndex];
  const select = (index) => setSelectedKey(rows[index].key);
  const wheel = useListWheel(selectedIndex, rows.length, select, active);
  useInput(
    (_input, key) => {
      if ((blocked() && !searching()) || (!key.upArrow && !key.downArrow)) return;
      select(clampedIndex(selectedIndex, key.upArrow ? -1 : 1, rows.length));
    },
    { isActive: active && rows.length > 1 },
  );
  return createElement(
    Workspace,
    { inventory: true, joined, bounded: joined },
    createElement(
      TablePane,
      { title: 'MANAGE MARKETPLACES', count: rows.length, pointer: wheel },
      createElement(TableColumns, { heading: true, cells: [{ value: '  MARKETPLACE' }, clientsColumn('CLIENTS')] }),
      createElement(
        TableRows,
        {
          selected: selectedIndex,
          onPage: select,
          rows: rows.map((row, index) =>
            createElement(MarketplaceTableRow, {
              key: row.key,
              row: row.props,
              joined,
              active,
              selected: index === selectedIndex,
              onSelect: () => setSelectedKey(row.key),
            }),
          ),
        },
        !rows.length ? createElement(Text, null, 'No native marketplaces found.') : null,
      ),
    ),
    createElement(
      DetailsPane,
      { inventory: true, scrollKey: selected?.key },
      createElement(Text, { bold: true }, 'DETAILS'),
      marketplaceDetails(Text, selected),
      createElement(NumberedActions, { registry: actions, elements: selected?.props.actions ?? [] }),
    ),
  );
}

function confirmMarketplaceInput(input, key, pending, clear) {
  const accept = key.return || input === 'y';
  if (!accept && !key.escape && input !== 'n') return;
  pending.resolve(accept);
  clear(null);
}

function isRegistrationTab(input, key) {
  return key.tab || input === '\t';
}

function isRegistrationReturn(input, key) {
  return key.return || input === '\r';
}

function handleRegistrationSourceInput(input, key, setSource, setEditingSource) {
  if (isRegistrationTab(input, key) || isRegistrationReturn(input, key)) return setEditingSource(false);
  if (key.backspace) return setSource((value) => value.slice(0, -1));
  if (input && !key.ctrl && !key.meta) setSource((value) => value + input);
}

function handleRegistrationInput(
  input,
  key,
  { editingSource, clients, setEditingSource, setSource, toggleClient, submit, close },
) {
  if (key.escape) return close();
  if (editingSource) return handleRegistrationSourceInput(input, key, setSource, setEditingSource);
  if (isRegistrationTab(input, key)) return setEditingSource(true);
  const clientIndex = Number(input) - 1;
  if (Number.isInteger(clientIndex) && clientIndex >= 0 && clients[clientIndex])
    return toggleClient(clients[clientIndex]);
  if (isRegistrationReturn(input, key)) return void submit();
}

function handleMarketplaceScreenInput(input, key, state) {
  const { pending, registering, editing, setPending, setRegistering, setEditing, handleRegistration, handleAction } =
    state;
  if (pending) return confirmMarketplaceInput(input, key, pending, setPending);
  if (registering) return handleRegistration(input, key);
  if (editing) return handleFilterInput(input, key, state.setFilter, setEditing);
  if (input === 'a') return setRegistering(true);
  return handleMarketplaceInput(input, state.actions, setEditing, state.setSort, state.reload, handleAction);
}

function marketplaceOutput(Text, actionError) {
  return actionError ? createElement(Text, null, actionError.message) : null;
}

function marketplaceOfferResult(OfferResult, offerResult, offerLoading, offerError, filter) {
  if (!offerResult && !offerLoading && !offerError) return null;
  return createElement(OfferResult, { result: offerResult, loading: offerLoading, error: offerError, filter });
}

function marketplaceDialogs({
  Dialog,
  Text,
  DashboardAction,
  pending,
  registering,
  editingRegistrationSource,
  source,
  clients,
  registerClients,
  setPending,
  closeRegistration,
  toggleRegistrationClient,
  submitRegistration,
}) {
  if (!pending && !registering) return null;
  const content = pending
    ? createElement(
        Dialog,
        {
          title: 'Confirm marketplace action',
          subtitle: pending.label,
          onClose: () => confirmMarketplaceInput('n', {}, pending, setPending),
        },
        createElement(DashboardAction, {
          label: 'Confirm',
          onActivate: () => confirmMarketplaceInput('y', {}, pending, setPending),
        }),
      )
    : createElement(
        Dialog,
        {
          title: 'Register marketplace',
          subtitle: 'Marketplace URL, repository or directory',
          onClose: closeRegistration,
        },
        createElement(Text, null, `Source: ${source || '…'}${editingRegistrationSource ? '▏' : ''}`),
        createElement(Text, { dimColor: true }, 'Enter a source, press Tab, then choose clients by number.'),
        ...clients.map((client, index) =>
          createElement(DashboardAction, {
            key: client,
            label: `${index + 1} ${client}`,
            selected: registerClients.includes(client),
            onActivate: () => toggleRegistrationClient(client),
          }),
        ),
        createElement(DashboardAction, {
          label: 'Continue',
          disabled: !source.trim() || !registerClients.length,
          onActivate: submitRegistration,
        }),
      );
  return createElement(DashboardOverlay, null, content);
}

const managementSort = [
  { value: 'name', label: 'Marketplace' },
  { value: 'source', label: 'Source' },
];

function managementLayout({ list, statuses, props }) {
  return createElement(
    DashboardBox,
    { inventory: true },
    createElement(MarketplaceBack, { onBack: props.onBack }),
    createElement(
      MarketplaceFilterRow,
      null,
      createElement(Field, { label: 'Search', value: props.filter, onChange: props.onFilterChange }),
      createElement(Select, {
        label: 'Sort by',
        options: managementSort,
        value: props.sort,
        onChange: props.onSortChange,
      }),
    ),
    createElement(
      DashboardBox,
      { row: true, controls: 'toolbar' },
      createElement(DashboardAction, { label: 'Back to Marketplace', onActivate: props.onBack }),
      createElement(DashboardAction, { label: 'Register marketplace', onActivate: props.openRegistration }),
      createElement(DashboardAction, { label: 'Reload list', onActivate: props.onReload }),
      createElement(MarketplaceIssues, { issues: statuses }),
    ),
    statuses
      .filter((status) => status.endsWith('has no registered marketplaces'))
      .map((status) => createElement(Text, { key: status, dimColor: true }, status)),
    list,
  );
}

function MarketplaceScreen(props) {
  const blocked = useNavigationBlocked();
  const [data, setData] = useState(props.data);
  const [filter, setFilter] = useState('');
  const [editing, setEditing] = useState(false);
  const [sort, setSort] = useState('name');
  const [offerResult, setOfferResult] = useState(null);
  const [offerLoading, setOfferLoading] = useState(false);
  const [offerError, setOfferError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [pending, setPending] = useState(null);
  const [registering, setRegistering] = useState(false);
  const [editingRegistrationSource, setEditingRegistrationSource] = useState(true);
  const [source, setSource] = useState('');
  const [registerClients, setRegisterClients] = useState([]);
  useBlockNavigation(registering || Boolean(pending));
  useKeyboardOwner(editing, { close: () => setEditing(false), passesArrows: true });
  useKeyboardOwner(registering && editingRegistrationSource, { close: () => setEditingRegistrationSource(false) });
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
      if (props.onBack && !pending && !registering && (input === 'f' || blocked())) return;
      handleMarketplaceScreenInput(input, key, {
        pending,
        registering,
        editing,
        setPending,
        setRegistering,
        setEditing,
        setFilter,
        setSort,
        actions,
        reload,
        handleAction: activate,
        handleRegistration: (value, inputKey) =>
          handleRegistrationInput(value, inputKey, {
            editingSource: editingRegistrationSource,
            clients: props.clients,
            setEditingSource: setEditingRegistrationSource,
            setSource,
            toggleClient: toggleRegistrationClient,
            submit: submitRegistration,
            close: closeRegistration,
          }),
      });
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
        renderLayout: managementLayout,
        List: ({ children }) =>
          createElement(
            MarketplaceTable,
            { active: props.active ?? true, actions, joined: Boolean(props.onBack) },
            children,
          ),
        Row: (row) => createElement(MarketplaceRowEntry, row),
        Action: ({ label, onActivate, unnumbered }) => {
          if (unnumbered) return createElement(DashboardAction, { label, onActivate });
          actions.current.push(() => onActivate());
          return createElement(Text, null, `${actions.current.length}. ${label}`);
        },
        Choice: ({ client, checked, onToggle }) => {
          actions.current.push(onToggle);
          return createElement(Text, null, `${actions.current.length}. ${checked ? '[x]' : '[ ]'} ${client}`);
        },
        State: ({ label }) => createElement(Text, null, label),
      }),
    [props.active, props.onBack],
  );
  const closeRegistration = () => setRegistering(false);
  const openRegistration = () => {
    setSource('');
    setRegisterClients([]);
    setEditingRegistrationSource(true);
    setRegistering(true);
  };
  const submitRegistration = async () => {
    const normalizedSource = source.trim();
    if (!normalizedSource || !registerClients.length) return;
    closeRegistration();
    await mutate(`Register ${normalizedSource} for ${registerClients.join(', ')}`, () =>
      props.register(normalizedSource, registerClients),
    );
    setSource('');
    setRegisterClients([]);
    closeRegistration();
  };
  const toggleRegistrationClient = (client) =>
    setRegisterClients((current) =>
      current.includes(client) ? current.filter((value) => value !== client) : [...current, client],
    );
  return createElement(
    Box,
    { flexDirection: 'column', flexGrow: 1 },
    createElement(
      Enabled,
      { active: !registering && !pending },
      createElement(
        DashboardBox,
        { inventory: true },
        props.onBack
          ? null
          : createElement(DashboardAction, { label: 'Register marketplace', onActivate: openRegistration }),
        createElement(List, {
          ...data,
          title: props.title ?? 'Native marketplaces',
          onBack: props.onBack,
          onContribute: props.onContribute,
          openRegistration,
          filter,
          onFilterChange: setFilter,
          sort,
          onSortChange: setSort,
          clients: props.clients,
          onReload: () => activate(reload),
          onBrowse: browse,
          onRegister: (source, clients) =>
            mutate(`Register ${source.name ?? source.source} for ${clients.join(', ')}`, () =>
              props.register(source, clients),
            ),
          onRefresh: (client, id) => mutate(`Refresh ${id} (${client})`, () => props.refresh(client, id)),
          onRemove: (client, id) => mutate(`Remove ${id} (${client})`, () => props.remove(client, id)),
        }),
        marketplaceOutput(Text, actionError),
        marketplaceOfferResult(OfferResult, offerResult, offerLoading, offerError, filter),
      ),
    ),
    marketplaceDialogs({
      Dialog,
      Text,
      DashboardAction,
      pending,
      registering,
      editingRegistrationSource,
      source,
      clients: props.clients,
      registerClients,
      setPending,
      closeRegistration,
      toggleRegistrationClient,
      submitRegistration,
    }),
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
