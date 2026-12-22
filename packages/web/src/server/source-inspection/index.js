import {
  inspectSource,
  listSourceRevisions,
  previewPluginOffer,
} from '@grasdouble/kitia-application/source-inspection';

function jsonError(message, status) {
  return Response.json({ error: message }, { status });
}

const routePath = '/api/source-inspection';
const offerPath = `${routePath}/plugin-offer`;

async function inspectOffer(url, offerLookup, sourceInspection) {
  const offer = await offerLookup.get(url.searchParams.get('id'));
  if (!offer) return jsonError('Plugin offer not found', 404);
  return Response.json(await previewPluginOffer(offer, { sourceInspection }));
}

async function inspectResource(url, resourceLookup, sourceInspection) {
  const resource = await resourceLookup.get(url.searchParams.get('id'));
  if (!resource) return jsonError('Resource not found', 404);
  const ref = url.searchParams.get('ref') ?? resource.ref;
  const view = url.searchParams.get('view') ?? 'preview';
  if (view === 'history') return Response.json(await listSourceRevisions(resource, { sourceInspection }));
  if (view !== 'preview') return jsonError(`Unsupported inspection view: ${view}`, 400);
  return Response.json(await inspectSource(resource, { ref, sourceInspection }));
}

async function handleInspection(url, resourceLookup, offerLookup, sourceInspection) {
  if (!url.pathname.startsWith(routePath)) return jsonError('Not found', 404);
  if (url.pathname === offerPath) return inspectOffer(url, offerLookup, sourceInspection);
  if (url.pathname !== routePath) return jsonError('Not found', 404);
  return inspectResource(url, resourceLookup, sourceInspection);
}

export function createSourceInspectionRoute({ resourceLookup, offerLookup, sourceInspection }) {
  return async function handleSourceInspectionRequest(request) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith(routePath)) return jsonError('Not found', 404);
    if (request.method !== 'GET') return jsonError('Method not allowed', 405);
    return handleInspection(url, resourceLookup, offerLookup, sourceInspection);
  };
}
