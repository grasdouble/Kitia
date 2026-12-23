import { createNativePluginActions as createApplicationNativePluginActions } from '@grasdouble/kitia-application/plugins';
import { createCatalogPluginTargets, createNativePluginInspection } from '@grasdouble/kitia-react-ui/plugins';
import { Box, Text, useInput } from 'ink';
import { createElement, useRef, useState } from 'react';

import { SectionTitle, useSpaciousDashboard } from '../dashboard/chrome.js';
import { usePointer } from '../dashboard/pointer.js';
import {
  Box as DashboardBox,
  Enabled,
  ScrollContent,
  safeText,
  useBlockNavigation,
  useNavigationBlocked,
} from '../dashboard/primitives.js';
import { DetailsPane, TableColumns, TablePane, Workspace } from '../dashboard/workspace.js';
import { InstalledPluginToolbar } from './workspace.js';

function NumberedAction({ number, label, onActivate, active }) {
  const hit = usePointer(active, onActivate);
  return createElement(Box, { ref: hit, alignSelf: 'flex-start' }, createElement(Text, null, `${number}. ${label}`));
}

export function createNativePluginActions(ports) {
  return createApplicationNativePluginActions(ports);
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

function pluginDetails(Text, selected, onAction, onInspect, control) {
  if (!selected)
    return [
      createElement(Text, { dimColor: true }, 'plugin'),
      createElement(Text, null, 'Select an installed plugin to view details.'),
    ];
  return [
    createElement(Text, { dimColor: true }, 'plugin'),
    createElement(Text, { bold: true }, safeText(selected.id)),
    createElement(Text, null, selected.description ?? 'Native plugin installed by the client.'),
    createElement(Text, { key: 'client-label', bold: true }, 'CLIENT'),
    createElement(Text, { key: 'client' }, pluginClientNames[selected.client] ?? selected.client),
    createElement(Text, { key: 'scope-label', bold: true }, 'SCOPE'),
    createElement(Text, { key: 'scope' }, selected.scope ?? 'Not reported'),
    createElement(Text, { key: 'actions-label', bold: true }, 'ACTIONS'),
    ...(onAction
      ? (selected.operations ?? []).map((operation) =>
          control({
            key: operation,
            label: operation[0].toLocaleUpperCase() + operation.slice(1),
            onActivate: () => onAction(operation, selected),
          }),
        )
      : []),
    onInspect
      ? control({
          key: 'inspect',
          label: 'Inspect plugin',
          onActivate: () => onInspect(selected),
        })
      : null,
  ];
}

function createInventoryView(actions, active, selectedKey, setSelectedKey) {
  return function NativePluginInventory({
    title = 'Installed native plugins',
    plugins,
    clientStatuses,
    emptyMessage,
    onAction,
    onInspect,
    onReload,
    fill,
    dashboard,
  }) {
    const blocked = useNavigationBlocked();
    const selected = plugins.find((plugin) => pluginKey(plugin) === selectedKey) ?? plugins[0];
    const selectedIndex = selected ? plugins.indexOf(selected) : -1;
    useInput(
      (_input, key) => {
        if (blocked() || (!key.upArrow && !key.downArrow)) return;
        const next = Math.max(0, Math.min(plugins.length - 1, selectedIndex + (key.upArrow ? -1 : 1)));
        if (plugins[next]) setSelectedKey(pluginKey(plugins[next]));
      },
      { isActive: active && plugins.length > 1 },
    );
    actions.current.length = dashboard ? 2 : 0;
    const control = (props) =>
      createElement(NumberedAction, { ...props, number: actions.current.push(props.onActivate), active });
    return createElement(
      Box,
      { flexDirection: 'column', ...fill },
      createElement(Text, { bold: true }, title),
      onReload ? control({ label: 'Reload native plugins', onActivate: onReload }) : null,
      createElement(
        Workspace,
        { inventory: true, joined: Boolean(fill) },
        createElement(
          TablePane,
          { title: 'PLUGINS', count: plugins.length },
          createElement(TableColumns, { heading: true, cells: pluginColumns('  RESOURCE', 'KIND', 'STATUS') }),
          createElement(
            ScrollContent,
            { pageKeys: true },
            plugins.map((plugin) =>
              createElement(PluginRow, {
                key: pluginKey(plugin),
                plugin,
                selected: pluginKey(plugin) === pluginKey(selected ?? {}),
                active,
                onSelect: () => setSelectedKey(pluginKey(plugin)),
              }),
            ),
            emptyMessage && createElement(Text, null, emptyMessage),
            clientStatuses.map((label) => createElement(Text, { key: label, dimColor: true }, safeText(label))),
          ),
        ),
        createElement(
          DetailsPane,
          { inventory: true },
          fill && createElement(SectionTitle, null, 'DETAILS'),
          createElement(
            Box,
            { flexDirection: 'column', flexShrink: 0 },
            pluginDetails(Text, selected, onAction, onInspect, control),
          ),
        ),
      ),
    );
  };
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

function NativeConsent({ request }) {
  if (!request) return null;
  const { prompt, value } = request;
  const { approval } = prompt;
  return createElement(
    Box,
    { flexDirection: 'column', borderStyle: 'round', paddingX: 1 },
    createElement(Text, { bold: true }, approval ? 'Approve exact native command' : 'Confirm native plugin action'),
    createElement(Text, null, `${prompt.operation} ${prompt.id} ${prompt.scope ?? ''}`),
    approval
      ? createElement(
          Box,
          { flexDirection: 'column' },
          createElement(Text, null, approval.command),
          createElement(Text, null, `Type this exact SHA-256 digest and press Enter: ${approval.digest}`),
          createElement(Text, null, value),
        )
      : createElement(Text, null, 'Press Y or Enter to approve; N or Esc to cancel.'),
  );
}

function renderNativeFeedback({ inspection, inspectionError, actionResult, actionError }) {
  return [
    inspection && createElement(PluginInspection, { key: 'preview', result: inspection }),
    inspectionError &&
      createElement(Text, { key: 'preview-error', color: 'red' }, `Inspection failed: ${inspectionError.message}`),
    actionResult && createElement(Text, { key: 'result' }, JSON.stringify(actionResult)),
    actionError &&
      createElement(Text, { key: 'action-error', color: 'red' }, `Plugin action failed: ${actionError.message}`),
  ];
}

function nativePanels({
  Inventory,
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
  return createElement(Inventory, {
    title: props.title,
    fill,
    dashboard: Boolean(props.dashboardControls),
    plugins: presentation.plugins,
    clientStatuses: pluginClientStatuses(plugins, clients),
    emptyMessage: emptyPluginMessage(presentation.plugins, plugins),
    onReload: presentation.reload,
    onInspect,
    onAction: props.onAction || nativeActions ? runNativeAction : undefined,
  });
}

function bindNativeActions({ marketplaceClients, sourceInspection }, confirm) {
  if (marketplaceClients)
    return createApplicationNativePluginActions({ marketplaceClients, sourceInspection, confirm });
}

function useNativeViewport(fill) {
  const spacious = useSpaciousDashboard();
  return spacious && fill ? { flexGrow: 1, flexShrink: 1 } : null;
}

function useInventoryPresentation(controls, { plugins, clients, scope, active, reload }) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('');
  if (!controls) return { plugins, reload };
  return {
    plugins: visiblePlugins(plugins, query, sort),
    toolbar: createElement(
      Enabled,
      { active, navigation: true },
      createElement(InstalledPluginToolbar, { ...controls, query, setQuery, sort, setSort, scope, reload, clients }),
    ),
  };
}

function NativePluginScreen(props) {
  const viewport = useNativeViewport(props.fill);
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
  const active = props.active ?? true;
  const inventoryActive = active && !consentRequest;
  const Inventory = createInventoryView(actions, inventoryActive, selectedPluginKey, setSelectedPluginKey);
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
      if (!blocked()) activateNumberedAction(input, actions);
    },
    { isActive: active },
  );

  async function runNativeAction(operation, plugin) {
    setInspection(null);
    setInspectionError(null);
    setActionError(null);
    setActionResult(null);
    try {
      setActionResult(await invokePluginAction(props, nativeActions, operation, plugin));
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
      const result = await invoke();
      setActionResult(result);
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
    createElement(NativeConsent, { request: consentRequest }),
    nativePanels({
      Inventory,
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
