import { validateInstallationTarget } from '@grasdouble/kitia-domain/installations';

function validatePluginResource(resource) {
  if (
    !resource ||
    resource.kind !== 'plugin' ||
    !/^[^@\s]+@[^@\s]+$/.test(resource.id) ||
    typeof resource.sourceRepository !== 'string'
  ) {
    throw new Error('Review a catalog plugin before changing its native installation.');
  }
  try {
    validateInstallationTarget({ kind: 'plugin', client: resource.client, scope: 'user' });
  } catch {
    throw new Error('Review a catalog plugin before changing its native installation.');
  }
}

function matchesResourceIdentity(reviewedResource, resource) {
  return (
    reviewedResource.catalog === resource.catalog &&
    reviewedResource.kind === resource.kind &&
    reviewedResource.id === resource.id &&
    reviewedResource.client === resource.client
  );
}

function matchesResourceSource(reviewedResource, resource) {
  return (
    reviewedResource.sourceRepository === resource.sourceRepository &&
    reviewedResource.sourceRef === resource.sourceRef &&
    reviewedResource.path === resource.path &&
    reviewedResource.entry === resource.entry
  );
}

function reviewMatchesResource(reviewedResource, resource) {
  return Boolean(
    reviewedResource &&
    matchesResourceIdentity(reviewedResource, resource) &&
    matchesResourceSource(reviewedResource, resource),
  );
}

function validatePluginReview(resource, review) {
  validatePluginResource(resource);
  if (!/^[a-f\d]{40}$/i.test(resource.sourceRef) || review?.ref !== resource.sourceRef) {
    throw new Error('Catalog plugin review is stale; inspect the current pinned source again.');
  }
  if (!reviewMatchesResource(review.resource, resource)) {
    throw new Error('Catalog plugin review conflicts with the selected resource.');
  }
  return resource;
}

async function applyPluginOperation(operation, resource, adapter, scope) {
  if (operation === 'install') return adapter.installPlugin(resource.id, scope, resource.sourceRepository);
  if (operation === 'update') {
    const nativeScope = resource.client === 'copilot' ? undefined : scope;
    return adapter.updatePlugin(resource.id, nativeScope, resource.sourceRepository);
  }
  return adapter.removePlugin(resource.id, scope, resource.sourceRepository);
}

async function applyPluginTarget(operation, resource, target, marketplaceClients) {
  const { client, scope } = target;
  try {
    if (client !== resource.client) throw new Error('Plugin target client does not match the catalog resource.');
    validateInstallationTarget({ kind: 'plugin', client, scope });
    const result = await applyPluginOperation(operation, resource, clientFor(marketplaceClients, client), scope);
    const effectiveScope = client === 'copilot' && operation === 'update' ? 'client-wide' : scope;
    return { client, scope, effectiveScope, ok: true, result };
  } catch (error) {
    const effectiveScope = client === 'copilot' && operation === 'update' ? 'client-wide' : scope;
    return { client, scope, effectiveScope, ok: false, error };
  }
}

async function applyCatalogPlugin(operation, resource, review, targets, { marketplaceClients, consent = false }) {
  if (!consent) throw new Error('Explicit plugin lifecycle consent is required.');
  validatePluginReview(resource, review);
  const outcomes = [];
  for (const target of targets) outcomes.push(await applyPluginTarget(operation, resource, target, marketplaceClients));
  return outcomes;
}

export function installCatalogPlugin(resource, review, targets, dependencies) {
  return applyCatalogPlugin('install', resource, review, targets, dependencies);
}

export function updateCatalogPlugin(resource, review, targets, dependencies) {
  return applyCatalogPlugin('update', resource, review, targets, dependencies);
}

export function removeCatalogPlugin(resource, review, targets, dependencies) {
  return applyCatalogPlugin('remove', resource, review, targets, dependencies);
}
async function applyCatalogSelection(operation, selection, marketplaceClients, outcomes) {
  const { resource, review, targets } = selection;
  try {
    validatePluginReview(resource, review);
    for (const target of targets) {
      outcomes.push(await applyPluginTarget(operation, resource, target, marketplaceClients));
    }
  } catch (error) {
    outcomes.push({ client: resource.client, ok: false, error });
  }
}

async function applyCatalogPlugins(operation, selections, { marketplaceClients, consent = false }) {
  if (!consent) throw new Error('Explicit plugin lifecycle consent is required.');
  const outcomes = [];
  for (const selection of selections) {
    await applyCatalogSelection(operation, selection, marketplaceClients, outcomes);
  }
  return outcomes;
}

export function installCatalogPlugins(selections, dependencies) {
  return applyCatalogPlugins('install', selections, dependencies);
}

export function updateCatalogPlugins(selections, dependencies) {
  return applyCatalogPlugins('update', selections, dependencies);
}

export function removeCatalogPlugins(selections, dependencies) {
  return applyCatalogPlugins('remove', selections, dependencies);
}

function clientFor(marketplaceClients, client) {
  return marketplaceClients instanceof Map ? marketplaceClients.get(client) : marketplaceClients[client];
}

async function readClient(client, marketplaceClients) {
  try {
    return { client, inventory: await clientFor(marketplaceClients, client).listMarketplaces() };
  } catch (error) {
    return { client, error };
  }
}

function collectInventory(result, registrations, unavailable, empty) {
  if (result.error) {
    unavailable.push({ client: result.client, error: result.error });
    return;
  }
  if (result.inventory.length === 0) empty.push(result.client);
  for (const registration of result.inventory) registrations.push({ client: result.client, ...registration });
}

export async function discoverNativeMarketplaces(clients, { marketplaceClients }) {
  const registrations = [];
  const unavailable = [];
  const empty = [];
  for (const client of clients) {
    const result = await readClient(client, marketplaceClients);
    collectInventory(result, registrations, unavailable, empty);
  }
  return { registrations, unavailable, empty };
}

async function registerForClient(source, client, marketplaceClients) {
  try {
    const registration = await clientFor(marketplaceClients, client).register(source);
    return { client, ok: true, registration };
  } catch (error) {
    return { client, ok: false, error };
  }
}

export function browseNativeMarketplaceOffers(client, name, { marketplaceClients }) {
  return clientFor(marketplaceClients, client).browseOffers(name);
}
async function browseRegistration(registration, marketplaceClients) {
  try {
    const offers = await browseNativeMarketplaceOffers(registration.client, registration.name, { marketplaceClients });
    return offers.length ? { offers } : { empty: registration };
  } catch (error) {
    return { unavailable: { ...registration, error } };
  }
}

export async function browseRegisteredMarketplaceOffers(registrations, { marketplaceClients }) {
  const results = await Promise.all(
    registrations.map((registration) => browseRegistration(registration, marketplaceClients)),
  );
  return {
    offers: results.flatMap(({ offers = [] }) => offers),
    empty: results.flatMap(({ empty = [] }) => empty),
    unavailable: results.flatMap(({ unavailable = [] }) => unavailable),
  };
}

export async function registerNativeMarketplace(source, clients, { marketplaceClients }) {
  const outcomes = [];
  for (const client of clients) outcomes.push(await registerForClient(source, client, marketplaceClients));
  return outcomes;
}

export function refreshNativeMarketplace(client, registrationId, { marketplaceClients }) {
  return clientFor(marketplaceClients, client).refresh(registrationId);
}

export function removeNativeMarketplace(client, registrationId, { marketplaceClients }) {
  return clientFor(marketplaceClients, client).remove(registrationId);
}
