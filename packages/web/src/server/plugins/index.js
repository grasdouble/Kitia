import {
  browseRegisteredMarketplaceOffers,
  discoverNativeMarketplaces,
  registerNativeMarketplace,
  refreshNativeMarketplace,
  removeNativeMarketplace,
} from '@grasdouble/kitia-application/plugins';

const routePath = '/api/plugins/marketplaces';
const mutationMethods = ['POST', 'PATCH', 'DELETE'];

function jsonError(error, status = 500) {
  return Response.json({ error: error.message }, { status });
}

async function listMarketplaces({ clients, marketplaceClients, discoverSources }) {
  const inventory = await discoverNativeMarketplaces(clients, { marketplaceClients });
  const discovered = await discoverSources();
  return {
    ...inventory,
    unavailable: inventory.unavailable.map(({ client, error }) => ({ client, error: error.message })),
    discovered,
  };
}

async function handleBrowse(url, marketplaceClients) {
  const registrations = JSON.parse(url.searchParams.get('registrations') ?? '[]');
  const result = await browseRegisteredMarketplaceOffers(registrations, { marketplaceClients });
  return Response.json({
    ...result,
    unavailable: result.unavailable.map(({ error, ...registration }) => ({ ...registration, error: error.message })),
  });
}

async function handleBrowseRequest(url, browseOffers) {
  try {
    return await handleBrowse(url, browseOffers);
  } catch (error) {
    return jsonError(error);
  }
}

async function handleList(ports) {
  try {
    return Response.json(await listMarketplaces(ports));
  } catch (error) {
    return jsonError(error);
  }
}

async function handleMutation(request, marketplaceClients) {
  try {
    const body = await request.json();
    if (body.consent !== true) return jsonError(new Error('Explicit marketplace consent is required.'), 400);
    const mutate = {
      POST: async () => {
        const outcomes = await registerNativeMarketplace(body.source, body.clients, { marketplaceClients });
        return outcomes.map(({ error, ...outcome }) => (error ? { ...outcome, error: error.message } : outcome));
      },
      PATCH: () => refreshNativeMarketplace(body.client, body.registrationId, { marketplaceClients }),
      DELETE: () => removeNativeMarketplace(body.client, body.registrationId, { marketplaceClients }),
    }[request.method];
    return Response.json(await mutate());
  } catch (error) {
    return jsonError(error);
  }
}

export { createNativePluginRoute } from './native.js';

export function createNativeMarketplaceRoute(ports) {
  return async function handleNativeMarketplaceRequest(request) {
    const url = new URL(request.url);
    if (url.pathname === `${routePath}/offers` && request.method === 'GET') {
      return handleBrowseRequest(url, ports.marketplaceClients);
    }
    if (url.pathname !== routePath) return new Response('Not found', { status: 404 });
    if (request.method === 'GET') return handleList(ports);
    if (!mutationMethods.includes(request.method)) return new Response('Method not allowed', { status: 405 });
    return handleMutation(request, ports.marketplaceClients);
  };
}
