import { marketplaceSourceId } from '@grasdouble/kitia-domain/plugins';

import { createNativeMarketplaceClients } from '../plugins/index.js';
import { createSourceInspection } from '../source-inspection/index.js';
import { inspectNativeMarketplaceOffer, inspectNativeMarketplaceOffers } from './marketplace-inspection.js';

export const dashboardNativeClients = ['claude', 'copilot', 'omp'];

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
  const { cwd, env, signal, catalogIndex, sourceFor } = context;
  const marketplaceClients = createNativeMarketplaceClients({ cwd, env, signal });
  const nativeSource = createSourceInspection({});
  const sourceInspection = {
    inspect(offer, ref) {
      const port = offer.catalog ? sourceFor(offer) : nativeSource;
      return port.inspect(offer, ref);
    },
    inspectMarketplaceOffer(offer) {
      return inspectNativeMarketplaceOffer(offer, { cwd, env, marketplaceClients });
    },
    inspectMarketplaceOffers(offers, pin) {
      return inspectNativeMarketplaceOffers(offers, { cwd, env, marketplaceClients, pin });
    },
  };
  const discoverSources = () => discoveredSources(catalogIndex);
  return { marketplaceClients, sourceInspection, discoverSources, clients: dashboardNativeClients };
}
