import { marketplaceSourceId } from '@grasdouble/kitia-domain/plugins';

import { createNativeMarketplaceClients } from '../plugins/index.js';
import { inspectNativeMarketplaceOffers } from './marketplace-inspection.js';

async function discoveredSources(catalogIndex) {
  const snapshot = await catalogIndex.read();
  return snapshot.resources
    .filter(({ kind }) => kind === 'plugin')
    .flatMap((resource) => {
      const id = marketplaceSourceId(resource.repository ?? resource.sourceRepository);
      return id?.startsWith('github:')
        ? [
            {
              recognizedId: id,
              name: resource.marketplace,
              catalog: resource.catalog,
              source: id.slice('github:'.length),
            },
          ]
        : [];
    });
}

export function createDashboardMarketplace(context) {
  const { cwd, env, signal, catalogIndex } = context;
  const marketplaceClients = createNativeMarketplaceClients({ cwd, env, signal });
  const sourceInspection = {
    inspectMarketplaceOffers(offers, pin) {
      return inspectNativeMarketplaceOffers(offers, { cwd, env, marketplaceClients, pin });
    },
  };
  const discoverSources = () => discoveredSources(catalogIndex);
  return { marketplaceClients, sourceInspection, discoverSources };
}
