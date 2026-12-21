import { scanInventory } from '@grasdouble/kitia-application/inventory';
import { resolveInventoryRoot } from '@grasdouble/kitia-node-adapters/inventory';

export function scanWebInventory(scope, inventoryDirectory, resolveRoot = resolveInventoryRoot) {
  const root = resolveRoot(scope);
  return scanInventory({ scope, root }, { inventoryDirectory });
}

export function createInventoryRoute({ inventoryDirectory, resolveRoot = resolveInventoryRoot }) {
  return async function handleInventoryRequest(request) {
    const url = new URL(request.url);
    if (url.pathname !== '/api/inventory') return new Response('Not found', { status: 404 });
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 });

    const scope = url.searchParams.get('scope');
    if (scope !== 'project' && scope !== 'user') {
      return Response.json({ error: `Unsupported inventory scope: ${scope}` }, { status: 400 });
    }

    try {
      return Response.json(await scanWebInventory(scope, inventoryDirectory, resolveRoot));
    } catch (error) {
      return Response.json({ error: error.message }, { status: 500 });
    }
  };
}
