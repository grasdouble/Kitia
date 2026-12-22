import { createNativePluginActions as createApplicationNativePluginActions } from '@grasdouble/kitia-application/plugins';
import {
  createCatalogPluginTargets,
  createNativePluginInspection,
  createNativePluginInventory,
} from '@grasdouble/kitia-react-ui/plugins';
import { Box, Text, useInput } from 'ink';
import { createElement, useRef, useState } from 'react';

import { usePointer } from '../dashboard/pointer.js';

function NumberedAction({ actions, label, onActivate, active }) {
  actions.current.push(onActivate);
  const hit = usePointer(active, onActivate);
  return createElement(
    Box,
    { ref: hit, alignSelf: 'flex-start' },
    createElement(Text, null, `${actions.current.length}. ${label}`),
  );
}

export function createNativePluginActions(ports) {
  return createApplicationNativePluginActions(ports);
}

function createInventoryView(actions, active) {
  const control = (props) => createElement(NumberedAction, { ...props, actions, active });
  return createNativePluginInventory({
    Section: ({ children }) => createElement(Box, { flexDirection: 'column' }, children),
    Heading: ({ children }) => createElement(Text, { bold: true }, children),
    Reload: control,
    List: ({ children }) => createElement(Box, { flexDirection: 'column' }, children),
    Group: ({ label, children }) =>
      createElement(Box, { flexDirection: 'column' }, createElement(Text, { bold: true }, label), children),
    Row: ({ label, children }) =>
      createElement(Box, { flexDirection: 'column' }, createElement(Text, null, label), children),
    Action: control,
    State: ({ label }) => createElement(Text, null, label),
  });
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

function NativeConsent({ request: { prompt, value } }) {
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

function renderNativeFeedback({ inspection, inspectionError, actionResult, actionError, consentRequest }) {
  return [
    inspection && createElement(PluginInspection, { key: 'preview', result: inspection }),
    inspectionError &&
      createElement(Text, { key: 'preview-error', color: 'red' }, `Inspection failed: ${inspectionError.message}`),
    actionResult && createElement(Text, { key: 'result' }, JSON.stringify(actionResult)),
    actionError &&
      createElement(Text, { key: 'action-error', color: 'red' }, `Plugin action failed: ${actionError.message}`),
    consentRequest && createElement(NativeConsent, { key: 'consent', request: consentRequest }),
  ];
}

function nativePanels({
  Inventory,
  Targets,
  props,
  nativeActions,
  clients,
  plugins,
  targets,
  reload,
  runNativeAction,
  inspect,
  setTargets,
  installTargets,
}) {
  const onInspect = props.inspect || nativeActions ? inspect : undefined;
  return [
    createElement(Inventory, {
      key: 'inventory',
      title: props.title,
      clients,
      plugins,
      onReload: reload,
      onInspect,
      onAction: props.onAction || nativeActions ? runNativeAction : undefined,
    }),
    props.group &&
      createElement(Targets, {
        key: 'targets',
        group: props.group,
        targets,
        onInspect,
        onTargetsChange: (next) => {
          setTargets(next);
          props.onTargetsChange?.(next);
        },
        onInstall: props.onInstall || nativeActions ? installTargets : undefined,
      }),
  ];
}

function bindNativeActions({ marketplaceClients, sourceInspection }, confirm) {
  if (marketplaceClients)
    return createApplicationNativePluginActions({ marketplaceClients, sourceInspection, confirm });
}

function NativePluginScreen(props) {
  const actions = useRef([]);
  const [plugins, setPlugins] = useState(props.plugins ?? []);
  const [clients, setClients] = useState(props.clients ?? []);
  const [targets, setTargets] = useState(props.targets ?? []);
  const [inspection, setInspection] = useState(null);
  const [inspectionError, setInspectionError] = useState(null);
  const [consentRequest, setConsentRequest] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [actionResult, setActionResult] = useState(null);
  const active = props.active ?? true;
  const Inventory = createInventoryView(actions, active && !consentRequest);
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

  const canReload = Boolean(props.load || nativeActions);

  actions.current = [];
  useInput(
    (input, key) => {
      if (consentRequest) return handleConsentInput(consentRequest, input, key, setConsentRequest);
      activateNumberedAction(input, actions);
    },
    { isActive: active },
  );

  async function runNativeAction(operation, plugin) {
    setActionError(null);
    setActionResult(null);
    try {
      setActionResult(await invokePluginAction(props, nativeActions, operation, plugin));
      if (canReload) await reload();
    } catch (error) {
      setActionError(error);
    }
  }

  async function installTargets(group, targets) {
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
      if (canReload) await reload();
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

  return createElement(
    Box,
    { flexDirection: 'column' },
    nativePanels({
      Inventory,
      Targets,
      props,
      nativeActions,
      clients,
      plugins,
      targets,
      reload: canReload ? reload : undefined,
      runNativeAction,
      inspect,
      setTargets,
      installTargets,
    }),
    renderNativeFeedback({ inspection, inspectionError, actionResult, actionError, consentRequest }),
  );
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
