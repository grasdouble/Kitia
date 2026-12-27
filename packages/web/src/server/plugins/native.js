import {
  browseRegisteredMarketplaceOffers,
  installCatalogPlugins,
  mutateNativePlugin,
  prepareCatalogPluginSelections,
  readNativePluginInventory,
  removeCatalogPlugins,
  reviewCatalogRegistrations,
  updateCatalogPlugins,
} from '@grasdouble/kitia-application/plugins';
import { previewPluginOffer } from '@grasdouble/kitia-application/source-inspection';
import { groupPluginOffers } from '@grasdouble/kitia-domain/catalogs';

const routePath = '/api/plugins/native';
const catalogOperations = {
  install: installCatalogPlugins,
  update: updateCatalogPlugins,
  remove: removeCatalogPlugins,
};

function jsonError(error, status = 400) {
  return Response.json({ error: error instanceof Error ? error.message : 'Native plugin request failed.' }, { status });
}

function serializeOutcomes(outcomes) {
  return outcomes.map(({ error, ...outcome }) => (error ? { ...outcome, error: error.message } : outcome));
}

function pluginOffer(offer) {
  const sourceRepository = offer.sourceRepository ?? offer.repository;
  const sourceRef = offer.sourceRef ?? offer.ref;
  return { ...offer, sourceRepository, sourceRef, ref: offer.ref ?? sourceRef };
}

async function catalogPluginGroups(workspace) {
  if (!workspace?.catalogIndex?.read) throw new Error('Catalog workspace is unavailable.');
  const snapshot = await workspace.catalogIndex.read();
  return {
    pluginGroups: groupPluginOffers(snapshot.resources.filter(({ kind }) => kind === 'plugin')).map((group) => ({
      ...group,
      offers: group.offers.map(pluginOffer),
    })),
    unavailable: (snapshot.unavailable ?? []).map(({ catalog, error }) => ({ catalog, error: error.message })),
    empty: snapshot.empty ?? [],
  };
}

async function resolveCatalogGroup(group, workspace) {
  if (!group || typeof group.id !== 'string') throw new Error('Choose a current catalog plugin package.');
  const { pluginGroups } = await catalogPluginGroups(workspace);
  const matches = pluginGroups.filter((candidate) => candidate.id === group.id);
  if (matches.length !== 1) throw new Error('Catalog plugin package changed; refresh the current catalog.');
  return matches[0];
}

function registrationAnswer(body, { client, marketplace, source }) {
  return body.registrations?.find(
    (answer) => answer.client === client && answer.marketplace === marketplace && answer.source === source,
  );
}

function isApproved(body, { approval }) {
  return body.approval?.digest === approval.digest && body.approval.command === approval.command;
}

// Answers the prompts from the request. `pending` lists the targets whose native command still needs an approval.
function operationConfirmation(body) {
  const pending = [];
  let approvalRequired;
  const confirm = async (prompt) => {
    if (prompt.operation === 'marketplace-add') return registrationAnswer(body, prompt)?.approved === true;
    if (!prompt.approval) return body.consent === true;
    if (isApproved(body, prompt)) return true;
    approvalRequired ??= prompt.approval;
    pending.push({ client: prompt.client, id: prompt.id, scope: prompt.scope });
    return false;
  };
  return { confirm, pending, approvalRequired: () => approvalRequired };
}

function isPending(pending, { client, scope }) {
  return pending.some((target) => target.client === client && target.scope === scope);
}

async function nativeMutationResponse(body, { marketplaceClients }) {
  const { confirm, approvalRequired } = operationConfirmation(body);
  const result = await mutateNativePlugin(body.request ?? body, { marketplaceClients, confirm });
  if (approvalRequired()) return Response.json({ approvalRequired: approvalRequired() }, { status: 409 });
  return Response.json({ result });
}

// The registrations an installation needs that the request does not answer yet. Nothing changes before they are.
async function unansweredRegistrations(body, selections, { marketplaceClients }) {
  if (body.operation !== 'install') return [];
  const { required } = await reviewCatalogRegistrations(selections, { marketplaceClients });
  return required.filter((registration) => !registrationAnswer(body, registration));
}

async function catalogMutationResponse(body, ports) {
  const group = await resolveCatalogGroup(body.group, ports.workspace);
  const selections = await prepareCatalogPluginSelections(group, body.targets, {
    sourceInspection: ports.sourceInspection,
  });
  const apply = catalogOperations[body.operation];
  if (!apply) throw new Error('Unsupported catalog plugin operation.');
  const registrationsRequired = await unansweredRegistrations(body, selections, ports);
  if (registrationsRequired.length) return Response.json({ registrationsRequired }, { status: 409 });
  const { confirm, pending, approvalRequired } = operationConfirmation(body);
  const { marketplaceClients } = ports;
  const result = serializeOutcomes(await apply(selections, { marketplaceClients, consent: true, confirm }));
  if (!approvalRequired()) return Response.json({ result });
  const outcomes = result.filter((outcome) => !isPending(pending, outcome));
  return Response.json({ approvalRequired: approvalRequired(), pending, outcomes }, { status: 409 });
}

function responseForMutation(body, ports) {
  if (body.consent !== true) return jsonError(new Error('Explicit plugin lifecycle consent is required.'));
  return body.action === 'catalog' ? catalogMutationResponse(body, ports) : nativeMutationResponse(body, ports);
}

async function handlePost(request, ports) {
  try {
    const body = await request.json();
    if (body.action === 'inspect') {
      const result = await previewPluginOffer(body.offer, { sourceInspection: ports.sourceInspection });
      return Response.json(result);
    }
    return await responseForMutation(body, ports);
  } catch (error) {
    return jsonError(error);
  }
}

async function handleCatalogGet(ports) {
  try {
    return Response.json(await catalogPluginGroups(ports.workspace));
  } catch (error) {
    return jsonError(error);
  }
}

async function handleOffersGet(url, ports) {
  try {
    const registrations = JSON.parse(url.searchParams.get('registrations') ?? '[]');
    const result = await browseRegisteredMarketplaceOffers(registrations, {
      marketplaceClients: ports.marketplaceClients,
    });
    return Response.json({
      ...result,
      unavailable: result.unavailable.map(({ error, ...registration }) => ({
        ...registration,
        error: error.message,
      })),
    });
  } catch (error) {
    return jsonError(error);
  }
}

async function handleInventoryGet(url, ports) {
  try {
    const client = url.searchParams.get('client') ?? undefined;
    return Response.json(await readNativePluginInventory(ports.marketplaceClients, client));
  } catch (error) {
    return jsonError(error);
  }
}

async function handleGet(url, ports) {
  const handlers = {
    [routePath]: () => handleInventoryGet(url, ports),
    [`${routePath}/catalog`]: () => handleCatalogGet(ports),
    [`${routePath}/offers`]: () => handleOffersGet(url, ports),
  };
  return handlers[url.pathname]?.() ?? new Response('Not found', { status: 404 });
}

export function createNativePluginRoute(ports) {
  return async function handleNativePluginRequest(request) {
    const url = new URL(request.url);
    if (request.method === 'GET') return handleGet(url, ports);
    if (url.pathname !== routePath) return new Response('Not found', { status: 404 });
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
    return handlePost(request, ports);
  };
}
