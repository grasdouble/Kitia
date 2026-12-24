import { browseRegisteredMarketplaceOffers, readNativePluginInventory } from '@grasdouble/kitia-application/plugins';
import { previewPluginOffer } from '@grasdouble/kitia-application/source-inspection';
import { createDashboardMarketplace } from '@grasdouble/kitia-node-adapters/dashboard';
import { createMarketplaceDashboard } from '@grasdouble/kitia-react-ui/dashboard';
import { createElement as h } from 'react';

import { createTuiContributionActions, renderTuiContributionSelection } from '../contributions/index.js';
import {
  listNativeMarketplaces,
  refreshNativeMarketplaceCommand,
  registerNativeMarketplaceCommand,
  removeNativeMarketplaceCommand,
  renderCatalogPluginTargets,
  renderNativeMarketplaces,
  renderNativePluginInventory,
} from '../plugins/index.js';
import { MarketplaceBack, MarketplaceIssues, MarketplacePanel, OfferTable } from '../plugins/workspace.js';
import { launchDashboard } from './index.js';
import * as primitives from './primitives.js';
import { DetailsPane, Workspace } from './workspace.js';

function OfferInstallFrame({ children, onClose }) {
  return h(primitives.DashboardOverlay, null, h(primitives.Dialog, { title: 'INSTALL OPTIONS', onClose }, children));
}

function createViews(context) {
  const ports = createDashboardMarketplace(context);
  const marketplaces = () => listNativeMarketplaces(ports.clients, ports);
  const manager = {
    clients: ports.clients,
    confirmMutations: true,
    load: marketplaces,
    browse: (_source, registrations) => browseRegisteredMarketplaceOffers(registrations, ports),
    register: (source, clients) => registerNativeMarketplaceCommand(source, clients, ports),
    refresh: (client, id) => refreshNativeMarketplaceCommand(client, id, ports),
    remove: (client, id) => removeNativeMarketplaceCommand(client, id, ports),
  };
  const actions = createTuiContributionActions({ composition: context });
  const Contribution = ({ resource, scope, onBack }) =>
    renderTuiContributionSelection({
      actions,
      request: contributionRequest(resource, scope),
      onBack,
    });
  const OfferInstall = ({ offer, plugins, clients, load, active }) =>
    renderNativePluginInventory({
      ...ports,
      plugins,
      clients,
      load,
      title: 'Selected plugin',
      single: true,
      active,
      inspect: () => previewPluginOffer(offer, ports),
    });
  const NativeInstall = ({ resource, onBack }) =>
    h(
      primitives.Box,
      null,
      renderCatalogPluginTargets({ group: resource, ...ports }),
      h(primitives.Action, { label: 'Back', onActivate: onBack }),
    );
  const Marketplace = createMarketplaceDashboard(
    {
      ...primitives,
      Manager: renderNativeMarketplaces,
      NativeInventory: renderNativePluginInventory,
      MarketplacePanel,
      MarketplaceIssues,
      MarketplaceBack,
      OfferTable,
      TerminalManager: true,
      OfferInstallFrame,
      terminalLayout: true,
      Workspace,
      DetailsPane,
      Contribution,
    },
    {
      marketplaces,
      manager,
      installed: { ...ports, fill: true },
      inventory: () => readNativePluginInventory(ports.marketplaceClients),
      offers: manager.browse.bind(null, ''),
      previewOffer: (offer) => previewPluginOffer(offer, ports),
      OfferInstall,
    },
  );
  return { Marketplace, NativeInstall, Contribution };
}

function contributionRequest(resource, scope) {
  if (resource.kind === 'plugin') return resource;
  return { kind: resource.kind, id: resource.id, mode: resource.managed ? 'installed' : 'unmanaged', scope };
}

export function runDashboard(options) {
  return launchDashboard(options, createViews);
}
