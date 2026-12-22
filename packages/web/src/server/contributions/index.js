import { prepareContributionProposal, submitContributionProposal } from '@grasdouble/kitia-application/contributions';
import { createContributionAdapter, createContributionResolver } from '@grasdouble/kitia-node-adapters/contributions';

const ROUTES = new Map([
  ['/api/contributions/preview', 'preview'],
  ['/api/contributions/submit', 'submit'],
]);

function jsonError(error, status = 400) {
  return Response.json({ error: error.message }, { status });
}

function contributionResolver(options) {
  if (options.resolver) return options.resolver;
  if (options.composition) return createContributionResolver(options.composition);
  return null;
}

function requestResolver(options, resolver, selectedContexts) {
  if (options.resolveRequest) return options.resolveRequest;
  if (!resolver) return undefined;
  return async (request) => {
    if (!selectedContexts.has(request)) return resolver.resolveRequest(request);
    const context = selectedContexts.get(request);
    selectedContexts.delete(request);
    return context;
  };
}

async function selectRequest(request, resolver) {
  return resolver ? resolver.select(request) : { request };
}

async function requestBody(request) {
  try {
    const body = await request.json();
    return body && typeof body === 'object' && !Array.isArray(body)
      ? { body }
      : { error: new Error('Contribution request must be a JSON object') };
  } catch (error) {
    return { error: new Error(`Invalid contribution request JSON: ${error.message}`) };
  }
}

async function routeContributionRequest(request, handlers) {
  const action = ROUTES.get(new URL(request.url).pathname);
  if (!action) return new Response('Not found', { status: 404 });
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const parsed = await requestBody(request);
  if (parsed.error) return jsonError(parsed.error);
  try {
    return Response.json(await handlers[action](parsed.body));
  } catch (error) {
    return jsonError(error, error.code === 'stale-review' ? 409 : 400);
  }
}

export function createContributionHandlers(adapterOptions) {
  const resolver = contributionResolver(adapterOptions);
  const selectedContexts = new WeakMap();
  const resolveRequest = requestResolver(adapterOptions, resolver, selectedContexts);
  const ports = createContributionAdapter({ ...(adapterOptions.composition ?? {}), ...adapterOptions, resolveRequest });
  return {
    async preview(request) {
      const selection = await selectRequest(request, resolver);
      if (resolver) selectedContexts.set(selection.request, selection.context);
      return prepareContributionProposal(selection.request, ports);
    },
    async submit({ proposal, confirmed }) {
      return submitContributionProposal(proposal, ports, { confirmed });
    },
  };
}

export function createContributionRoute(adapterOptions) {
  const handlers = createContributionHandlers(adapterOptions);
  return (request) => routeContributionRequest(request, handlers);
}
