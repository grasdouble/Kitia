import { createMarketplaceDashboard } from '@grasdouble/kitia-react-ui/dashboard';
import { nativePluginNotice } from '@grasdouble/kitia-react-ui/plugins';
import { createElement as h } from 'react';

import { createWebContributionActions, renderWebContributionSelection } from '../contributions/index.js';
import {
  browseNativeMarketplaceOffers,
  createNativePluginActions,
  loadNativeMarketplaces,
  refreshNativeMarketplaceCommand,
  registerNativeMarketplaceCommand,
  removeNativeMarketplaceCommand,
  renderCatalogPluginTargets,
  renderNativeMarketplaces,
  renderNativePluginInventory,
} from '../plugins/index.js';
import * as primitives from './primitives.js';

function confirmNative(prompt) {
  if (prompt.approval) {
    const { command, digest } = prompt.approval;
    return window.prompt(`Approve exact native command:\n${command}\n\nType this SHA-256 digest: ${digest}`) === digest;
  }
  if (prompt.operation === 'marketplace-add')
    return window.confirm(`${prompt.notice}\nSource: ${prompt.source}\n\nRegister this marketplace?`);
  const target = prompt.targets
    ? prompt.targets.map(({ client, scope }) => `${client}: ${scope}`).join(', ')
    : `${prompt.client}: ${prompt.scope ?? 'client-wide'}`;
  const notice = nativePluginNotice(prompt);
  const question = `Confirm ${prompt.operation} ${prompt.id ?? prompt.packageName} for ${target}?`;
  return window.confirm(notice ? `${notice}\n\n${question}` : question);
}

export function createViews(fetcher) {
  const actions = createNativePluginActions({ fetcher, confirm: confirmNative });
  const marketplaces = () => loadNativeMarketplaces(fetcher);
  const manager = {
    clients: ['claude', 'copilot', 'omp'],
    confirm: (label) => window.confirm(`${label}?`),
    load: marketplaces,
    browse: (source, registrations) => browseNativeMarketplaceOffers(source, registrations, fetcher),
    register: (source, clients) => registerNativeMarketplaceCommand(source, clients, fetcher),
    refresh: (client, id) => refreshNativeMarketplaceCommand(client, id, fetcher),
    remove: (client, id) => removeNativeMarketplaceCommand(client, id, fetcher),
  };
  const contribution = createWebContributionActions(fetcher);
  const Contribution = ({ resource, scope, onBack }) =>
    renderWebContributionSelection({
      actions: contribution,
      request: contributionRequest(resource, scope),
      onBack,
    });
  const NativeInstall = ({ resource, onBack }) =>
    h(
      'section',
      null,
      renderCatalogPluginTargets({ group: resource, actions }),
      h('button', { type: 'button', onClick: onBack }, 'Back'),
    );
  const Marketplace = createMarketplaceDashboard(
    {
      ...primitives,
      Manager: renderNativeMarketplaces,
      NativeInventory: renderNativePluginInventory,
      Contribution,
    },
    {
      marketplaces,
      manager,
      installed: { actions },
      inventory: () => actions.inventory(),
      offers: actions.browse,
      OfferInstall: ({ offer, plugins, clients, load }) =>
        renderNativePluginInventory({
          actions,
          plugins,
          clients,
          load,
          title: 'Selected plugin',
          inspect: () => actions.inspect(offer),
        }),
    },
  );
  return { Marketplace, NativeInstall, Contribution };
}

function contributionRequest(resource, scope) {
  if (resource.kind === 'plugin') return resource;
  return { kind: resource.kind, id: resource.id, mode: resource.managed ? 'installed' : 'unmanaged', scope };
}
