import {
  createCatalogPluginTargets,
  createNativePluginInspection,
  createNativePluginInventory,
} from '@grasdouble/kitia-react-ui/plugins';
import { createElement, useState } from 'react';

const route = '/api/plugins/native';

async function request(fetcher, url, method = 'GET', body) {
  const options = { method };
  if (body !== undefined) {
    options.headers = { 'content-type': 'application/json' };
    options.body = JSON.stringify(body);
  }
  const response = await fetcher(url, options);
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.error ?? `Native plugin request failed: ${response.status}`);
    error.status = response.status;
    error.result = result;
    throw error;
  }
  return result;
}

export function loadNativePluginInventory(fetcher = globalThis.fetch, client) {
  const query = client ? `?client=${encodeURIComponent(client)}` : '';
  return request(fetcher, `${route}${query}`);
}

export function browseNativePluginOffers(registrations, fetcher = globalThis.fetch) {
  const params = new URLSearchParams({ registrations: JSON.stringify(registrations) });
  return request(fetcher, `${route}/offers?${params}`);
}

export function loadCatalogPluginGroups(fetcher = globalThis.fetch) {
  return request(fetcher, `${route}/catalog`);
}

export function inspectNativePluginOffer(offer, fetcher = globalThis.fetch) {
  return request(fetcher, route, 'POST', { action: 'inspect', offer });
}

function mutationPrompt(body) {
  if (body.action === 'catalog') {
    return { operation: body.operation, packageName: body.group?.name, targets: body.targets };
  }
  return { operation: body.operation, client: body.client, id: body.id, scope: body.scope };
}

async function submitConfirmedMutation(body, prompt, confirm, fetcher) {
  try {
    return await request(fetcher, route, 'POST', { ...body, consent: true });
  } catch (error) {
    return answerChallenge(error, body, prompt, confirm, fetcher);
  }
}

async function answerChallenge(error, body, prompt, confirm, fetcher) {
  const challenge = error.status === 409 ? error.result : undefined;
  if (challenge?.registrationsRequired)
    return answerRegistrations(challenge.registrationsRequired, body, prompt, confirm, fetcher);
  if (challenge?.approvalRequired) return answerApproval(challenge, body, prompt, confirm, fetcher);
  throw error;
}

// Nothing has changed yet: every registration is answered on its own, then the same request is sent with the answers.
async function answerRegistrations(required, body, prompt, confirm, fetcher) {
  const registrations = [...(body.registrations ?? [])];
  for (const registration of required) {
    const approved = Boolean(await confirm({ ...registration, operation: 'marketplace-add' }));
    const { client, marketplace, source } = registration;
    registrations.push({ client, marketplace, source, approved });
  }
  return submitConfirmedMutation({ ...body, registrations }, prompt, confirm, fetcher);
}

async function answerApproval(challenge, body, prompt, confirm, fetcher) {
  const { approvalRequired: approval, pending, outcomes } = challenge;
  const approved = await confirm({ ...prompt, approval, exactApproval: true });
  if (!pending) {
    return approved ? submitConfirmedMutation({ ...body, approval }, prompt, confirm, fetcher) : { cancelled: true };
  }
  const remaining = approved
    ? await submitPendingTargets({ ...body, approval, targets: pending }, prompt, confirm, fetcher)
    : pending.map(({ client, scope }) => ({ client, scope, cancelled: true }));
  return { result: [...outcomes, ...remaining] };
}

// The other targets are settled: they are not sent again, and their outcomes survive a failure here.
async function submitPendingTargets(body, prompt, confirm, fetcher) {
  try {
    return (await submitConfirmedMutation(body, prompt, confirm, fetcher)).result;
  } catch (error) {
    return body.targets.map(({ client, scope }) => ({ client, scope, ok: false, error: error.message }));
  }
}

async function confirmedRequest(body, confirm, fetcher) {
  if (typeof confirm !== 'function') throw new Error('Explicit plugin lifecycle consent is required.');
  const prompt = mutationPrompt(body);
  if (!(await confirm(prompt))) return { cancelled: true };
  return submitConfirmedMutation(body, prompt, confirm, fetcher);
}

export function mutateNativePluginCommand(requestBody, { fetcher = globalThis.fetch, confirm } = {}) {
  return confirmedRequest(requestBody, confirm, fetcher);
}

export function applyCatalogPluginTargets(operation, group, targets, { fetcher = globalThis.fetch, confirm } = {}) {
  return confirmedRequest({ action: 'catalog', operation, group, targets }, confirm, fetcher);
}

export function createNativePluginActions({ fetcher = globalThis.fetch, confirm } = {}) {
  return {
    inventory: (client) => loadNativePluginInventory(fetcher, client),
    browse: (registrations) => browseNativePluginOffers(registrations, fetcher),
    catalog: () => loadCatalogPluginGroups(fetcher),
    inspect: (offer) => inspectNativePluginOffer(offer, fetcher),
    mutate: (requestBody) => mutateNativePluginCommand(requestBody, { fetcher, confirm }),
    applyCatalogTargets: (operation, group, targets) =>
      applyCatalogPluginTargets(operation, group, targets, { fetcher, confirm }),
  };
}

const NativePluginInventory = createNativePluginInventory({
  Section: 'section',
  Heading: 'h2',
  Reload: ({ label, onActivate }) => createElement('button', { type: 'button', onClick: onActivate }, label),
  List: ({ children }) => createElement('ul', null, children),
  Group: ({ label, children }) => createElement('section', null, createElement('h3', null, label), children),
  Row: ({ label, children }) => createElement('li', null, label, children),
  Action: ({ label, onActivate }) => createElement('button', { type: 'button', onClick: onActivate }, label),
  State: ({ label }) => createElement('p', null, label),
});

const CatalogPluginTargets = createCatalogPluginTargets({
  Section: 'section',
  Heading: 'h2',
  List: ({ children }) => createElement('ul', null, children),
  Row: ({ label, children }) => createElement('li', null, label, children),
  Choice: ({ checked, label, onChange }) =>
    createElement('label', null, createElement('input', { type: 'checkbox', checked, onChange }), label),
  Select: ({ label, value, options, onChange }) =>
    createElement(
      'label',
      null,
      label,
      createElement(
        'select',
        { value, onChange: (event) => onChange(event.target.value) },
        ...options.map((option) => createElement('option', { key: option, value: option }, option)),
      ),
    ),
  Action: ({ label, disabled, onActivate }) =>
    createElement('button', { type: 'button', disabled, onClick: onActivate }, label),
  State: ({ label }) => createElement('p', null, label),
});

const PluginInspection = createNativePluginInspection({
  Section: 'section',
  Heading: 'h2',
  Detail: ({ label, value }) => createElement('p', null, `${label}: ${value}`),
  List: ({ label, children }) => createElement('ul', { 'aria-label': label }, children),
  Finding: ({ finding }) =>
    createElement(
      'li',
      null,
      `${finding.path ?? finding.code ?? 'source'}${finding.line ? `:${finding.line}` : ''} ${finding.message ?? finding.reason ?? ''}`,
    ),
  State: ({ label }) => createElement('p', null, label),
});

function nativeInventoryPanel({ props, clients, plugins, reload, runAction, onInspect }) {
  return createElement(NativePluginInventory, {
    title: props.title,
    clients,
    plugins,
    onInspect,
    onReload: props.load || props.actions?.inventory ? reload : undefined,
    onAction: props.onAction || props.actions ? runAction : undefined,
  });
}

function catalogTargetPanel({ props, targets, setTargets, onInspect, installTargets }) {
  if (!props.group) return null;
  return createElement(CatalogPluginTargets, {
    group: props.group,
    targets,
    onInspect,
    onTargetsChange: (next) => {
      setTargets(next);
      props.onTargetsChange?.(next);
    },
    onInstall: props.onInstall || props.actions ? installTargets : undefined,
  });
}

function nativeFeedback(inspection, inspectionError, actionError, actionResult) {
  return [
    inspection && createElement(PluginInspection, { key: 'preview', result: inspection }),
    inspectionError &&
      createElement('p', { key: 'preview-error', role: 'alert' }, `Inspection failed: ${inspectionError.message}`),
    actionError &&
      createElement('p', { key: 'action-error', role: 'alert' }, `Plugin action failed: ${actionError.message}`),
    actionResult &&
      createElement('p', { key: 'action-result', role: 'status' }, JSON.stringify(actionResult.result ?? actionResult)),
  ];
}

function applyNativeOperation(props, operation, plugin) {
  if (props.onAction) return props.onAction(operation, plugin);
  return props.actions.mutate({
    operation,
    client: plugin.client,
    id: plugin.id,
    scope: plugin.client === 'copilot' && operation !== 'install' ? undefined : plugin.scope,
    clientWide: plugin.client === 'copilot' && ['enable', 'disable'].includes(operation),
    sourceRepository: plugin.sourceRepository,
  });
}

function NativePluginScreen(props) {
  const [plugins, setPlugins] = useState(props.plugins ?? []);
  const [clients, setClients] = useState(props.clients ?? []);
  const [inspection, setInspection] = useState(null);
  const [inspectionError, setInspectionError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [actionResult, setActionResult] = useState(null);
  const [targets, setTargets] = useState(props.targets ?? []);

  async function reload() {
    const result = props.load ? await props.load() : await props.actions?.inventory();
    if (!result) return;
    setPlugins(result.plugins ?? []);
    setClients(result.clients ?? []);
  }

  async function runMutation(mutate) {
    setActionError(null);
    setActionResult(null);
    try {
      setActionResult(await mutate());
      if (props.load || props.actions?.inventory) await reload();
    } catch (error) {
      setActionError(error);
    }
  }

  const runAction = (operation, plugin) => runMutation(() => applyNativeOperation(props, operation, plugin));
  const installTargets = (group, selectedTargets) =>
    runMutation(() => {
      if (props.onInstall) return props.onInstall(group, selectedTargets);
      return props.actions.applyCatalogTargets(props.catalogOperation ?? 'install', group, selectedTargets);
    });

  async function inspect(offer) {
    setInspectionError(null);
    try {
      setInspection(await (props.inspect ?? props.actions?.inspect)(offer));
    } catch (error) {
      setInspection(null);
      setInspectionError(error);
    }
  }

  const onInspect = props.inspect || props.actions?.inspect ? inspect : undefined;
  return createElement(
    'section',
    null,
    nativeInventoryPanel({ props, clients, plugins, reload, runAction, onInspect }),
    catalogTargetPanel({ props, targets, setTargets, onInspect, installTargets }),
    nativeFeedback(inspection, inspectionError, actionError, actionResult),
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
