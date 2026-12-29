import { createDashboardMarketplace } from '@grasdouble/kitia-node-adapters/dashboard';
import { createElement as h, useMemo } from 'react';

import { ContributionScreen, createTuiContributionActions } from '../contributions/index.js';
import { CatalogPluginInstall } from '../plugins/install.js';
import { createMarketplacePage } from '../plugins/marketplace.js';
import { launchDashboard, openDashboard } from './index.js';

function createViews(context) {
  const ports = createDashboardMarketplace(context);
  const contributions = createTuiContributionActions(context);
  const Contribution = ({ resource, scope, onBack }) => {
    const request = useMemo(() => contributionRequest(resource, scope), [resource, scope]);
    return h(ContributionScreen, { actions: contributions, request, onBack });
  };
  const NativeInstall = ({ resource, onBack, onChanged }) =>
    h(CatalogPluginInstall, { marketplaceClients: ports.marketplaceClients, group: resource, onBack, onChanged });
  return { ...createMarketplacePage({ ...ports, contributions }), NativeInstall, Contribution };
}

function contributionRequest({ kind, id, managed, catalog }, scope) {
  return managed ? { kind, id, scope, mode: 'installed', catalog } : { kind, id, scope, mode: 'unmanaged' };
}

export function runDashboard(options) {
  return launchDashboard(options, createViews);
}

// For a host that draws the dashboard elsewhere than on the terminal of the process, and applies the update itself.
export function runDashboardSession(options) {
  return openDashboard(options, createViews);
}
