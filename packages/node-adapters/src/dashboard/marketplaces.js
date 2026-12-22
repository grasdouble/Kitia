import { createNativeMarketplaceClients } from '../plugins/index.js';
import { inspectNativeMarketplaceOffer } from './marketplace-inspection.js';
import { createSourceInspection } from '../source-inspection/index.js';

export const dashboardNativeClients = ['claude', 'copilot', 'omp'];

function recognizedId(repository) {
  const match = /^(?:https:\/\/github\.com\/)?([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i.exec(repository ?? '');
  return match ? `github:${match[1].toLowerCase()}` : undefined;
}

async function discoveredSources(catalogIndex) {
  const snapshot = await catalogIndex.read();
  return snapshot.resources
    .filter(({ kind }) => kind === 'plugin')
    .flatMap((resource) => {
      const id = recognizedId(resource.repository ?? resource.sourceRepository);
      return id
        ? [{ recognizedId: id, name: resource.marketplace, catalog: resource.catalog, source: id.slice(7) }]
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
  };
  const discoverSources = () => discoveredSources(catalogIndex);
  return { marketplaceClients, sourceInspection, discoverSources, clients: dashboardNativeClients };
}
