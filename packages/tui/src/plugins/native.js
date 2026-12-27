import { createNativePluginActions } from '@grasdouble/kitia-application/plugins';
import { createCatalogPluginTargets, createNativePluginInspection } from '@grasdouble/kitia-react-ui/plugins';
import { Box, Text, useInput } from 'ink';
import { createElement, useRef, useState } from 'react';

import { SectionTitle } from '../dashboard/chrome.js';
import { useKeyboardOwner } from '../dashboard/ownership.js';
import { usePointer } from '../dashboard/pointer.js';
import {
  Box as DashboardBox,
  Enabled,
  safeText,
  ScrollContent,
  useBlockNavigation,
  useNavigationBlocked,
  useSearching,
} from '../dashboard/primitives.js';
import { useTerminalSize } from '../dashboard/size-gate.js';
import { DASHBOARD_THEME } from '../dashboard/theme.js';
import {
  DetailsPane,
  TableColumns,
  TablePane,
  TableRows,
  useListWheel,
  Workspace,
  wrappedIndex,
} from '../dashboard/workspace.js';
import { OperationStatus, useNativeOperation } from './operation.js';
import { InstalledPluginToolbar } from './workspace.js';

const { semantic } = DASHBOARD_THEME;

function NumberedAction({ number, label, onActivate, active }) {
  const hit = usePointer(active, onActivate);
  return createElement(Box, { ref: hit, alignSelf: 'flex-start' }, createElement(Text, null, `${number}. ${label}`));
}

function pluginKey(plugin) {
  return JSON.stringify([plugin.client, plugin.id, plugin.scope]);
}

const pluginClientNames = { claude: 'Claude Code', copilot: 'Copilot', omp: 'Oh My Pi' };

function PluginRow({ plugin, selected, active, onSelect }) {
  const hit = usePointer(active, onSelect);
  return createElement(TableColumns, {
    pointer: hit,
    selected,
    cells: pluginColumns(
      `${selected ? '›' : ' '} ${plugin.id} [${plugin.client}]`,
      'plugin',
      plugin.status ?? (plugin.enabled === false ? 'Disabled' : 'Enabled'),
    ),
  });
}

function pluginColumns(name, kind, status) {
  return [{ value: name }, { value: kind, width: '15%' }, { value: status, width: '20%' }];
}

function pluginClientStatuses(plugins, clients) {
  const installedClients = new Set(plugins.map(({ client }) => client));
  return clients.flatMap((record) => {
    const { client, issues } = typeof record === 'string' ? { client: record } : record;
    const label = pluginClientNames[client] ?? client;
    if (issues?.length) return issues.map((issue) => `${label}: ${issue}`);
    return installedClients.has(client) ? [] : [`${label}: no installed marketplace plugins`];
  });
}

function emptyPluginMessage(visible, installed) {
  if (visible.length) return null;
  return installed.length ? 'No plugins match the current filters.' : 'No installed native marketplace plugins.';
}

function pluginDetails(selected) {
  if (!selected)
    return [
      createElement(Text, { key: 'kind', dimColor: true }, 'plugin'),
      createElement(Text, { key: 'none' }, 'Select an installed plugin to view details.'),
    ];
  return [
    createElement(Text, { key: 'kind', dimColor: true }, 'plugin'),
    createElement(Text, { key: 'id', bold: true }, safeText(selected.id)),
    createElement(Text, { key: 'description' }, selected.description ?? 'Native plugin installed by the client.'),
    createElement(Text, { key: 'client-label', bold: true }, 'CLIENT'),
    createElement(Text, { key: 'client' }, pluginClientNames[selected.client] ?? selected.client),
    createElement(Text, { key: 'scope-label', bold: true }, 'SCOPE'),
    createElement(Text, { key: 'scope' }, selected.scope ?? 'Not reported'),
  ];
}

function pluginOperations(selected, onAction, control) {
  if (!onAction) return [];
  return (selected.operations ?? []).map((operation) =>
    control({
      key: operation,
      label: operation[0].toLocaleUpperCase() + operation.slice(1),
      onActivate: () => onAction(operation, selected),
    }),
  );
}

function pluginActions(selected, onAction, onInspect, control) {
  if (!selected) return [];
  // Controls are numbered as they are created: the operations come first.
  const operations = pluginOperations(selected, onAction, control);
  const inspect =
    onInspect && control({ key: 'inspect', label: 'Inspect plugin', onActivate: () => onInspect(selected) });
  return [...operations, inspect || null];
}

// A dialog about one plugin lists its details and actions in full: the dialog scrolls when they do not fit.
function PluginSummary({ selected, actions }) {
  const label = selected && createElement(Text, { key: 'actions-label', bold: true }, 'ACTIONS');
  return createElement(Box, { flexDirection: 'column', flexShrink: 0 }, pluginDetails(selected), label, ...actions);
}

function PluginDetailsPane({ selected, actions, titled }) {
  return createElement(
    DetailsPane,
    { inventory: true, scrollKey: selected && pluginKey(selected) },
    titled && createElement(SectionTitle, null, 'DETAILS'),
    createElement(PluginSummary, { selected, actions }),
  );
}

function selectedPlugin(plugins, selectedKey) {
  const found = plugins.findIndex((plugin) => pluginKey(plugin) === selectedKey);
  const index = plugins.length ? Math.max(0, found) : -1;
  return { index, selected: plugins[index] };
}

function usePluginSelection(plugins, selectedKey, setSelectedKey, active) {
  const blocked = useNavigationBlocked();
  const searching = useSearching();
  const { index, selected } = selectedPlugin(plugins, selectedKey);
  const select = (next) => setSelectedKey(pluginKey(plugins[next]));
  const wheel = useListWheel(index, plugins.length, select, active);
  useInput(
    (_input, key) => {
      if ((blocked() && !searching()) || (!key.upArrow && !key.downArrow)) return;
      select(wrappedIndex(index, key.upArrow ? -1 : 1, plugins.length));
    },
    { isActive: active && plugins.length > 1 },
  );
  return { index, selected, wheel };
}

// Plugins are numbered after the two marketplace actions of the dashboard.
function numberedControls(actions, dashboard, active) {
  actions.current.length = dashboard ? 2 : 0;
  return (props) => createElement(NumberedAction, { ...props, number: actions.current.push(props.onActivate), active });
}

function pluginTable({ plugins, selected, index, wheel, active, setSelectedKey, emptyMessage, clientStatuses }) {
  return createElement(
    TablePane,
    { title: 'PLUGINS', count: plugins.length, pointer: wheel },
    createElement(TableColumns, { heading: true, cells: pluginColumns('  RESOURCE', 'KIND', 'STATUS') }),
    createElement(
      TableRows,
      {
        selected: index,
        rows: plugins.map((plugin) =>
          createElement(PluginRow, {
            key: pluginKey(plugin),
            plugin,
            selected: plugin === selected,
            active,
            onSelect: () => setSelectedKey(pluginKey(plugin)),
          }),
        ),
      },
      emptyMessage && createElement(Text, null, emptyMessage),
      clientStatuses.map((label) => createElement(Text, { key: label, dimColor: true }, safeText(label))),
    ),
  );
}

// Declared once: a component rebuilt on every render would lose the scroll position.
function NativePluginList({
  actions,
  active,
  selectedKey,
  setSelectedKey,
  title = 'Installed native plugins',
  plugins,
  clientStatuses,
  emptyMessage,
  onAction,
  onInspect,
  onReload,
  fill,
  dashboard,
  single,
}) {
  const { index, selected, wheel } = usePluginSelection(plugins, selectedKey, setSelectedKey, active);
  const control = numberedControls(actions, dashboard, active);
  const reload = onReload ? control({ label: 'Reload native plugins', onActivate: onReload }) : null;
  return createElement(
    Box,
    { flexDirection: 'column', ...fill },
    createElement(Text, { bold: true }, title),
    reload,
    single
      ? createElement(PluginSummary, {
          selected,
          actions: pluginActions(selected ?? null, onAction, onInspect, control),
        })
      : createElement(
          Workspace,
          { inventory: true, joined: Boolean(fill), bounded: Boolean(fill) },
          pluginTable({ plugins, selected, index, wheel, active, setSelectedKey, emptyMessage, clientStatuses }),
          createElement(PluginDetailsPane, {
            selected,
            actions: pluginActions(selected ?? null, onAction, onInspect, control),
            titled: Boolean(fill),
          }),
        ),
  );
}

function createTargetView(actions) {
  return createCatalogPluginTargets({
    Section: ({ children }) => createElement(Box, { flexDirection: 'column' }, children),
    Heading: ({ children }) => createElement(Text, { bold: true }, children),
    List: ({ children }) => createElement(Box, { flexDirection: 'column' }, children),
    Row: ({ label, children }) =>
      createElement(Box, { flexDirection: 'column' }, createElement(Text, null, label), children),
    Choice: ({ checked, label, onChange }) => {
      actions.current.push(onChange);
      return createElement(Text, null, `${actions.current.length}. ${checked ? '[x]' : '[ ]'} ${label}`);
    },
    Select: ({ label, value, options, onChange }) => {
      actions.current.push(() => onChange(options[(options.indexOf(value) + 1) % options.length]));
      return createElement(Text, null, `${actions.current.length}. ${label}: ${value} (cycle scope)`);
    },
    Action: ({ label, disabled, onActivate }) => {
      actions.current.push(disabled ? () => {} : onActivate);
      return createElement(Text, null, `${actions.current.length}. ${label}${disabled ? ' (unavailable)' : ''}`);
    },
    State: ({ label }) => createElement(Text, null, label),
  });
}

const PluginInspection = createNativePluginInspection({
  Section: ({ children }) => createElement(Box, { flexDirection: 'column' }, children),
  Heading: ({ children }) => createElement(Text, { bold: true }, children),
  Detail: ({ label, value }) => createElement(Text, null, `${label}: ${value}`),
  List: ({ label, children }) =>
    createElement(Box, { flexDirection: 'column' }, createElement(Text, null, label), children),
  Finding: ({ finding }) =>
    createElement(
      Text,
      null,
      `  ${finding.path ?? finding.code ?? 'source'}${finding.line ? `:${finding.line}` : ''} ${finding.message ?? finding.reason ?? ''}`,
    ),
  State: ({ label }) => createElement(Text, null, label),
});

function activateNumberedAction(input, actions) {
  const index = Number(input) - 1;
  if (!Number.isInteger(index) || index < 0) return;
  void actions.current[index]?.();
}

function finishConsent(request, setRequest, approved) {
  request.resolve(approved);
  setRequest(null);
}

function updateApprovalInput(request, input, key, setRequest) {
  if (key.escape || input.toLocaleLowerCase() === 'n') return finishConsent(request, setRequest, false);
  if (key.backspace) return setRequest((current) => ({ ...current, value: current.value.slice(0, -1) }));
  if (key.return) return finishConsent(request, setRequest, request.value === request.prompt.approval.digest);
  if (input) setRequest((current) => ({ ...current, value: current.value + input }));
}

function handleConsentInput(request, input, key, setRequest) {
  if (key.escape || input.toLocaleLowerCase() === 'n') return finishConsent(request, setRequest, false);
  if (request.prompt.approval) return updateApprovalInput(request, input, key, setRequest);
  if (input.toLocaleLowerCase() === 'y' || key.return) finishConsent(request, setRequest, true);
}

function nativeMutationRequest(operation, plugin) {
  return {
    operation,
    client: plugin.client,
    id: plugin.id,
    scope: plugin.client === 'copilot' && operation !== 'install' ? undefined : plugin.scope,
    clientWide: plugin.client === 'copilot' && ['enable', 'disable'].includes(operation),
    sourceRepository: plugin.sourceRepository,
  };
}

async function invokePluginAction(props, nativeActions, operation, plugin) {
  if (props.onAction) return props.onAction(operation, plugin);
  return nativeActions.mutate(nativeMutationRequest(operation, plugin));
}

// Rows the page keeps around the command of an approval, so that the title and the digest prompt stay in view.
const approvalChrome = 38;

// What a native operation waits for: its open prompt, or its command.
function NativeConsent({ request, running }) {
  const { rows } = useTerminalSize();
  if (!request) return createElement(OperationStatus, { label: running });
  const { prompt, value } = request;
  const { approval } = prompt;
  return createElement(
    Box,
    { flexDirection: 'column', borderStyle: 'round', paddingX: 1 },
    createElement(Text, { bold: true }, approval ? 'Approve exact native command' : 'Confirm native plugin action'),
    createElement(Text, null, `${prompt.operation} ${prompt.id} ${prompt.scope ?? ''}`),
    prompt.notice && createElement(Text, null, safeText(prompt.notice)),
    approval
      ? createElement(
          Box,
          { flexDirection: 'column' },
          createElement(
            ScrollContent,
            { maxHeight: Math.max(1, rows - approvalChrome) },
            createElement(Text, null, approval.command),
          ),
          createElement(Text, null, `Type this exact SHA-256 digest and press Enter: ${approval.digest}`),
          createElement(Text, null, value),
        )
      : createElement(Text, null, 'Press Y or Enter to approve; N or Esc to cancel.'),
  );
}

function outcomeStatus({ cancelled, error }) {
  if (cancelled) return { color: semantic.muted, status: 'Cancelled' };
  if (error) return { color: semantic.danger, status: safeText(error.message) };
  return { color: semantic.success, status: 'Complete' };
}

function OutcomeLine({ label, outcome, note }) {
  const { color, status } = outcomeStatus(outcome);
  return createElement(Text, { color }, `${label}: ${status}${note ? ` · ${note}` : ''}`);
}

// What the client said about a change: Claude in its structured result, the others in their output, if any.
function reportedText({ message, stdout }) {
  return safeText(message ?? stdout ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

// A catalog installation returns one outcome per target; other actions return what the client reported.
function NativeResult({ label, result }) {
  if (!Array.isArray(result)) {
    const outcome = result ?? {};
    return createElement(OutcomeLine, { label, outcome, note: reportedText(outcome) });
  }
  return result.map((outcome) => {
    const { client, scope, registeredMarketplace } = outcome;
    return createElement(OutcomeLine, {
      key: JSON.stringify([client, scope]),
      label: `${pluginClientNames[client] ?? client} · ${scope}`,
      outcome,
      note: registeredMarketplace && `marketplace ${registeredMarketplace} registered`,
    });
  });
}

function renderNativeFeedback({ inspection, inspectionError, actionResult, actionError }) {
  return [
    inspection && createElement(PluginInspection, { key: 'preview', result: inspection }),
    inspectionError &&
      createElement(
        Text,
        { key: 'preview-error', color: semantic.danger },
        `Inspection failed: ${inspectionError.message}`,
      ),
    actionResult && createElement(NativeResult, { key: 'result', ...actionResult }),
    actionError &&
      createElement(
        Text,
        { key: 'action-error', color: semantic.danger },
        `Plugin action failed: ${actionError.message}`,
      ),
  ];
}

function nativePanels({
  selection,
  Targets,
  props,
  nativeActions,
  clients,
  plugins,
  presentation,
  targets,
  runNativeAction,
  inspect,
  setTargets,
  installTargets,
  fill,
}) {
  const onInspect = props.inspect || nativeActions ? inspect : undefined;
  if (props.group) {
    return createElement(Targets, {
      group: props.group,
      targets,
      onInspect,
      onTargetsChange: (next) => {
        setTargets(next);
        props.onTargetsChange?.(next);
      },
      onInstall: props.onInstall || nativeActions ? installTargets : undefined,
    });
  }
  return createElement(NativePluginList, {
    ...selection,
    title: props.title,
    fill,
    dashboard: Boolean(props.dashboardControls),
    single: props.single,
    plugins: presentation.plugins,
    clientStatuses: pluginClientStatuses(plugins, clients),
    emptyMessage: emptyPluginMessage(presentation.plugins, plugins),
    onReload: presentation.reload,
    onInspect,
    onAction: props.onAction || nativeActions ? runNativeAction : undefined,
  });
}

function bindNativeActions({ marketplaceClients, sourceInspection }, confirm) {
  if (marketplaceClients) return createNativePluginActions({ marketplaceClients, sourceInspection, confirm });
}

function nativeViewport(fill) {
  return fill ? { flexGrow: 1, flexShrink: 1 } : null;
}

function useInventoryPresentation(controls, { plugins, clients, scope, active, reload }) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('');
  if (!controls) return { plugins, reload };
  return {
    plugins: visiblePlugins(plugins, query, sort),
    toolbar: createElement(
      Enabled,
      { active },
      createElement(InstalledPluginToolbar, { ...controls, query, setQuery, sort, setSort, scope, reload, clients }),
    ),
  };
}

function NativePluginScreen(props) {
  const viewport = nativeViewport(props.fill);
  const blocked = useNavigationBlocked();
  const actions = useRef([]);
  const [plugins, setPlugins] = useState(props.plugins ?? []);
  const [clients, setClients] = useState(props.clients ?? []);
  const [selectedPluginKey, setSelectedPluginKey] = useState(() => {
    const initial = props.plugins?.[0];
    return initial ? pluginKey(initial) : null;
  });
  const [targets, setTargets] = useState(props.targets ?? []);
  const [inspection, setInspection] = useState(null);
  const [inspectionError, setInspectionError] = useState(null);
  const [consentRequest, setConsentRequest] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [actionResult, setActionResult] = useState(null);
  const { running, run } = useNativeOperation();
  const active = props.active ?? true;
  const inventoryActive = active && !consentRequest && !running;
  const selection = {
    actions,
    active: inventoryActive,
    selectedKey: selectedPluginKey,
    setSelectedKey: setSelectedPluginKey,
  };
  const Targets = createTargetView(actions);

  function confirm(prompt) {
    return new Promise((resolve) => setConsentRequest({ prompt, resolve, value: '' }));
  }

  const nativeActions = bindNativeActions(props, confirm);

  async function reload() {
    const result = props.load ? await props.load() : await nativeActions?.inventory();
    if (result) {
      setPlugins(result.plugins ?? []);
      setClients(result.clients ?? []);
    }
    return result;
  }

  const reloadInventory = inventoryReload(props.load, nativeActions, reload);

  actions.current = [];
  useInput(
    (input, key) => {
      if (consentRequest) return handleConsentInput(consentRequest, input, key, setConsentRequest);
      if (!running && !blocked()) activateNumberedAction(input, actions);
    },
    { isActive: active },
  );

  async function runNativeAction(operation, plugin) {
    setInspection(null);
    setInspectionError(null);
    setActionError(null);
    setActionResult(null);
    try {
      const label = `${operation} ${plugin.id}`;
      const invoke = () => invokePluginAction(props, nativeActions, operation, plugin);
      setActionResult({ label, result: await run(`Applying native plugin action: ${label}`, invoke) });
      await reloadInventory?.();
    } catch (error) {
      setActionError(error);
    }
  }

  async function installTargets(group, targets) {
    setInspection(null);
    setInspectionError(null);
    setActionError(null);
    setActionResult(null);
    try {
      const operation = props.catalogOperation ?? 'install';
      const invoke = async () => {
        if (props.onInstall) return props.onInstall(group, targets);
        if (
          !(await confirm({
            operation,
            id: group.name,
            scope: targets.map(({ client, scope }) => `${client}:${scope}`).join(', '),
          }))
        )
          return { cancelled: true };
        return nativeActions.applyCatalogTargets(operation, group, targets);
      };
      const label = `${operation} ${group.name}`;
      setActionResult({ label, result: await run(`Applying native plugin action: ${label}`, invoke) });
      await reloadInventory?.();
    } catch (error) {
      setActionError(error);
    }
  }

  async function inspect(offer) {
    setInspectionError(null);
    try {
      setInspection(await (props.inspect ?? nativeActions?.inspect)(offer));
    } catch (error) {
      setInspection(null);
      setInspectionError(error);
    }
  }

  useBlockNavigation(Boolean(consentRequest));
  useKeyboardOwner(Boolean(consentRequest));
  const presentation = useInventoryPresentation(props.dashboardControls, {
    plugins,
    clients,
    scope: props.scope,
    active: inventoryActive,
    reload: reloadInventory,
  });
  return createElement(
    DashboardBox,
    { inventory: Boolean(viewport) },
    presentation.toolbar,
    createElement(NativeConsent, { request: consentRequest, running }),
    nativePanels({
      selection,
      Targets,
      props,
      fill: viewport,
      nativeActions,
      clients,
      plugins,
      presentation,
      targets,
      runNativeAction,
      inspect,
      setTargets,
      installTargets,
    }),
    renderNativeFeedback({ inspection, inspectionError, actionResult, actionError }),
  );
}

function inventoryReload(load, nativeActions, reload) {
  return load || nativeActions ? reload : undefined;
}

function visiblePlugins(plugins, query, sort) {
  const search = query.trim().toLocaleLowerCase();
  const visible = search
    ? plugins.filter(({ id, client }) => `${id} ${client}`.toLocaleLowerCase().includes(search))
    : plugins;
  return sort === 'name' ? visible.toSorted((left, right) => left.id.localeCompare(right.id)) : visible;
}

export function renderNativePluginPage(props) {
  return createElement(NativePluginScreen, props);
}

export function renderNativePluginInventory(props) {
  return renderNativePluginPage(props);
}

export function renderCatalogPluginTargets(props) {
  return createElement(NativePluginScreen, { ...props, plugins: [], clients: [] });
}
