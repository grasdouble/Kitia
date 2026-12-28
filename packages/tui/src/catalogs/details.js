import { Text } from 'ink';
import { createElement as h } from 'react';

import { SelectionDetails } from '../dashboard/details.js';
import { Action, Box } from '../dashboard/primitives.js';
import { DASHBOARD_THEME } from '../dashboard/theme.js';
import { DetailsPane } from '../dashboard/workspace.js';
import { installedScope, offerState, pluginClientNames } from './installed.js';
import { resourceCatalog, resourceName } from './search.js';

const { semantic } = DASHBOARD_THEME;
// The rows a plugin keeps for its clients before its actions are framed.
const clientRows = 9;

export function kindColor({ kind, offers, licenseStatus }) {
  return licenseStatus === 'Proprietary' ? semantic.warning : semantic.kind[offers ? 'plugin' : kind];
}

function pinnedSource({ kind, path, entry, repository, sourceRepository, packagePath, ref }) {
  const origin = repository ?? sourceRepository;
  if (!origin) return undefined;
  const place =
    kind === 'plugin'
      ? packagePath
      : [path === '.' ? '' : path, kind === 'skill' ? '' : entry].filter(Boolean).join('/');
  return `${origin}${place ? `/${place}` : ''}@${ref ?? 'unknown'}`;
}

function clientFields({ offers }, inventory) {
  return offers.map((offer) => ({
    label: pluginClientNames[offer.client] ?? offer.client,
    value: offerState(offer, inventory).text,
  }));
}

function resourceFields(resource, inventory) {
  return [
    { label: 'LICENSE', value: resource.licenseStatus || 'not declared' },
    { label: 'INSTALLED IN', value: installedScope(resource, inventory) ?? 'none' },
  ];
}

function ResourceDetails({ resource, inventory, pluginInventory, message }) {
  const plugin = Boolean(resource.offers);
  return h(SelectionDetails, {
    kind: plugin ? 'plugin' : resource.kind,
    kindColor: kindColor(resource),
    name: resourceName(resource),
    leading: plugin ? clientFields(resource, pluginInventory) : [],
    description: (resource.description ?? resource.offers?.[0]?.description) || 'No description available.',
    fields: [
      { label: 'CATALOG', value: resourceCatalog(resource) },
      ...(plugin ? [] : resourceFields(resource, inventory)),
      { label: 'PINNED SOURCE', value: pinnedSource(plugin ? resource.offers[0] : resource), gap: plugin ? 2 : 1 },
      { label: 'MESSAGE', value: message },
    ],
  });
}

// The actions on a resource, or on a plugin, which is previewed before it is installed.
export function resourceActions(resource, { operations, onInstall }) {
  if (!resource || !operations) return [];
  const label = resource.offers ? 'Install plugin' : 'Install resource';
  const install = h(Action, { key: 'install', label, tone: 'primary', onActivate: () => onInstall(resource) });
  const reads = [
    h(Action, {
      key: 'preview',
      label: 'Preview / audit',
      shortcut: 'p',
      onActivate: () => operations.previewSource(resource),
    }),
    h(Action, {
      key: 'revisions',
      label: 'Revisions',
      shortcut: 'v',
      onActivate: () => operations.browseHistory(resource),
    }),
  ];
  return resource.offers ? [...reads, install] : [install, ...reads];
}

export function CatalogDetails({ resource, scrollKey, ...props }) {
  const actions = resourceActions(resource, props);
  return h(
    DetailsPane,
    {
      inventory: true,
      scrollKey,
      priorityRows: resource?.offers ? clientRows : 0,
      footer: actions.length ? h(Box, { controls: 'details' }, actions) : undefined,
    },
    resource
      ? h(ResourceDetails, { ...props, resource })
      : h(Text, { color: semantic.muted }, 'No matching catalog resources.'),
  );
}
