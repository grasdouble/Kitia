import { createNativeMarketplaceList, createNativeMarketplaceOfferResult } from '@grasdouble/kitia-react-ui/plugins';
import { createElement, useState } from 'react';

const route = '/api/plugins/marketplaces';

async function request(fetcher, url, method = 'GET', body) {
  const options = { method };
  if (body !== undefined) {
    options.headers = { 'content-type': 'application/json' };
    options.body = JSON.stringify(body);
  }
  const response = await fetcher(url, options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? `Marketplace request failed: ${response.status}`);
  return result;
}

export function loadNativeMarketplaces(fetcher = globalThis.fetch) {
  return request(fetcher, route);
}

export function browseNativeMarketplaceOffers(sourceId, registrations, fetcher = globalThis.fetch) {
  const params = new URLSearchParams({ source: sourceId, registrations: JSON.stringify(registrations) });
  return request(fetcher, `${route}/offers?${params}`);
}

export function registerNativeMarketplaceCommand(source, clients, fetcher = globalThis.fetch) {
  return request(fetcher, route, 'POST', { source, clients, consent: true });
}

export function refreshNativeMarketplaceCommand(client, registrationId, fetcher = globalThis.fetch) {
  return request(fetcher, route, 'PATCH', { client, registrationId, consent: true });
}

export function removeNativeMarketplaceCommand(client, registrationId, fetcher = globalThis.fetch) {
  return request(fetcher, route, 'DELETE', { client, registrationId, consent: true });
}

const MarketplaceOfferResult = createNativeMarketplaceOfferResult({
  Section: 'section',
  Heading: 'h2',

  List: ({ children }) => createElement('ul', null, children),
  Row: ({ label }) => createElement('li', null, label),
  State: ({ label }) => createElement('p', null, label),
});

const MarketplaceList = createNativeMarketplaceList({
  Section: 'section',
  Heading: 'h1',
  Filter: ({ value, onChange }) =>
    createElement(
      'label',
      null,
      'Search marketplaces',
      createElement('input', { type: 'search', value, onChange: (event) => onChange(event.target.value) }),
    ),
  Sort: ({ value, onChange }) =>
    createElement(
      'label',
      null,
      'Sort marketplaces',
      createElement(
        'select',
        { value, onChange: (event) => onChange(event.target.value) },
        createElement('option', { value: 'name' }, 'Name'),
        createElement('option', { value: 'source' }, 'Source'),
      ),
    ),
  Choice: ({ client, checked, onToggle }) =>
    createElement(
      'label',
      null,
      createElement('input', { type: 'checkbox', checked, onChange: onToggle }),
      `Select ${client}`,
    ),
  Reload: ({ onActivate }) => createElement('button', { type: 'button', onClick: onActivate }, 'Reload marketplaces'),
  List: ({ children }) => createElement('ul', null, children),
  Row: ({ label, actions }) => createElement('li', null, label, actions),
  Action: ({ label, onActivate }) => createElement('button', { type: 'button', onClick: onActivate }, label),
  State: ({ label }) => createElement('p', null, label),
});

function MarketplaceScreen(props) {
  const [data, setData] = useState(props.data);
  const [offerResult, setOfferResult] = useState(null);
  const [filter, setFilter] = useState('');
  const [offerLoading, setOfferLoading] = useState(false);
  const [offerError, setOfferError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const reload = async () => setData(await props.load());
  const browse = async (sourceId, registrations) => {
    setOfferLoading(true);
    setOfferError(null);
    try {
      const result = await props.browse(sourceId, registrations);
      setOfferResult(result);
      props.onOffers?.(result);
    } catch (error) {
      setOfferError(error);
    } finally {
      setOfferLoading(false);
    }
  };
  const runAndReload = async (label, operation) => {
    setActionError(null);
    if (props.confirm && !(await props.confirm(label))) return [];
    try {
      const result = await operation();
      await reload();
      return result;
    } catch (error) {
      setActionError(error);
      return [];
    }
  };
  return createElement(
    'div',
    null,
    createElement(MarketplaceList, {
      ...data,
      title: props.title ?? 'Native marketplaces',
      filter,
      onFilterChange: setFilter,
      clients: props.clients,
      onReload: reload,
      onRegister: (source, clients) =>
        runAndReload(`Register ${source.name ?? source.source} for ${clients.join(', ')}`, () =>
          props.register(source, clients),
        ),
      onRefresh: (client, id) => runAndReload(`Refresh ${id} (${client})`, () => props.refresh(client, id)),
      onRemove: (client, id, notice) =>
        runAndReload(`${notice}\n\nRemove ${id} (${client})`, () => props.remove(client, id)),
      onBrowse: browse,
    }),
    actionError ? createElement('p', { role: 'alert' }, actionError.message) : null,
    offerResult || offerLoading || offerError
      ? createElement(MarketplaceOfferResult, { result: offerResult, loading: offerLoading, error: offerError, filter })
      : null,
  );
}

export function renderNativeMarketplaces(props) {
  return createElement(MarketplaceScreen, props);
}

export {
  applyCatalogPluginTargets,
  browseNativePluginOffers,
  createNativePluginActions,
  inspectNativePluginOffer,
  loadCatalogPluginGroups,
  loadNativePluginInventory,
  mutateNativePluginCommand,
  renderCatalogPluginTargets,
  renderNativePluginInventory,
  renderNativePluginPage,
} from './native.js';
