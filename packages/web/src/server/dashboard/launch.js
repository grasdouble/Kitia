import { createDashboardMarketplace } from '@grasdouble/kitia-node-adapters/dashboard';

import { createContributionRoute } from '../contributions/index.js';
import { createNativeMarketplaceRoute, createNativePluginRoute } from '../plugins/index.js';
import { launchWeb } from './index.js';

function route(prefix, handle) {
  return { accepts: (path) => path === prefix || path.startsWith(`${prefix}/`), handle };
}

function createRoutes(context) {
  const ports = createDashboardMarketplace(context);
  return [
    route('/api/contributions', createContributionRoute({ composition: context })),
    route('/api/plugins/native', createNativePluginRoute({ ...ports, workspace: context })),
    route('/api/plugins/marketplaces', createNativeMarketplaceRoute(ports)),
  ];
}

export function runLocalWeb(options) {
  return launchWeb(options, createRoutes);
}
