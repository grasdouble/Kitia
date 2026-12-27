import { validateInstallationTarget } from '@grasdouble/kitia-domain/installations';

import { inspectSource, previewPluginOffer } from '../source-inspection/index.js';
import { createCatalogRegistrations, readablePluginError, reviewRegistrations } from './registrations.js';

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

function approvalArguments(approval) {
  return approval === undefined ? [] : [approval];
}

async function invokePluginOperation(operation, resource, adapter, scope, approval) {
  const extra = approvalArguments(approval);
  if (operation === 'install') return adapter.installPlugin(resource.id, scope, resource.sourceRepository, ...extra);
  if (operation === 'update') {
    const nativeScope = resource.client === 'copilot' ? undefined : scope;
    return adapter.updatePlugin(resource.id, nativeScope, resource.sourceRepository, ...extra);
  }
  if (operation === 'enable') return adapter.enablePlugin(resource.id, scope);
  if (operation === 'disable') return adapter.disablePlugin(resource.id, scope);
  return adapter.removePlugin(resource.id, scope, resource.sourceRepository, ...extra);
}

function isValidNativeApproval(approval) {
  return (
    /^[a-f\d]{64}$/i.test(approval?.digest ?? '') && typeof approval.command === 'string' && Boolean(approval.command)
  );
}

async function confirmNativeApproval(confirm, operation, resource, scope, approval) {
  if (!isValidNativeApproval(approval)) throw new Error('Claude returned an invalid native command approval.');
  if (typeof confirm !== 'function') return false;
  return confirm({ operation, client: resource.client, id: resource.id, scope, approval });
}

async function handlePluginOperationResult(operation, resource, adapter, scope, confirm, verify, result) {
  if (result?.approval) {
    if (!(await confirmNativeApproval(confirm, operation, resource, scope, result.approval)))
      return { cancelled: true };
    return applyPluginOperation(operation, resource, adapter, scope, confirm, verify, result.approval.digest);
  }
  if (result?.ok === false) throw new Error(result.message || 'Native plugin operation failed.');
  return result;
}

// `verify` runs before every native command, since a consent can stay open for long. It is false after a refusal.
async function applyPluginOperation(operation, resource, adapter, scope, confirm, verify, approval) {
  if (verify && !(await verify())) return { cancelled: true };
  const result = await invokePluginOperation(operation, resource, adapter, scope, approval);
  return handlePluginOperationResult(operation, resource, adapter, scope, confirm, verify, result);
}

async function pluginTargetProblem({ resource, review, target }, registrations) {
  try {
    validatePluginReview(resource, review);
    if (target.client !== resource.client) throw new Error('Plugin target client does not match the catalog resource.');
    validateInstallationTarget({ kind: 'plugin', client: target.client, scope: target.scope });
    await registrations?.request(resource, target);
    return undefined;
  } catch (error) {
    return error;
  }
}

async function pluginTargetResult(operation, { resource, target }, registrations, adapter, confirm) {
  const verify = registrations && (() => registrations.ensure(resource, target));
  try {
    const result = await applyPluginOperation(operation, resource, adapter, target.scope, confirm, verify);
    return result?.cancelled ? { cancelled: true } : { ok: true, result };
  } catch (error) {
    return { ok: false, error };
  }
}

async function applyPluginTarget(operation, entry, registrations, adapter, confirm) {
  const { resource, target, problem } = entry;
  const { client, scope } = target;
  const effectiveScope = client === 'copilot' && operation === 'update' ? 'client-wide' : scope;
  if (problem) return { client, scope, effectiveScope, ok: false, error: problem };
  const result = await pluginTargetResult(operation, entry, registrations, adapter, confirm);
  const registeredMarketplace = registrations?.added(resource, target);
  return { client, scope, effectiveScope, ...(registeredMarketplace && { registeredMarketplace }), ...result };
}

function catalogEntries(selections) {
  return selections.flatMap(({ resource, review, targets }) => targets.map((target) => ({ resource, review, target })));
}

// Every target is checked, and every registration consent asked, before the first native command that changes anything.
async function applyCatalogPlugins(operation, selections, { marketplaceClients, consent = false, confirm }) {
  if (!consent) throw new Error('Explicit plugin lifecycle consent is required.');
  const adapterFor = (client) => clientFor(marketplaceClients, client);
  const registrations = operation === 'install' ? createCatalogRegistrations(adapterFor, confirm) : undefined;
  const entries = [];
  for (const entry of catalogEntries(selections))
    entries.push({ ...entry, problem: await pluginTargetProblem(entry, registrations) });
  const outcomes = [];
  for (const entry of entries)
    outcomes.push(await applyPluginTarget(operation, entry, registrations, adapterFor(entry.target.client), confirm));
  return outcomes;
}

async function applyCatalogPlugin(operation, resource, review, targets, dependencies) {
  if (!dependencies.consent) throw new Error('Explicit plugin lifecycle consent is required.');
  validatePluginReview(resource, review);
  return applyCatalogPlugins(operation, [{ resource, review, targets }], dependencies);
}

// The marketplaces an installation needs registered, and the targets it refuses. Only reads.
export function reviewCatalogRegistrations(selections, { marketplaceClients }) {
  return reviewRegistrations(catalogEntries(selections), (client) => clientFor(marketplaceClients, client));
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

export function installCatalogPlugins(selections, dependencies) {
  return applyCatalogPlugins('install', selections, dependencies);
}

export function updateCatalogPlugins(selections, dependencies) {
  return applyCatalogPlugins('update', selections, dependencies);
}

export function removeCatalogPlugins(selections, dependencies) {
  return applyCatalogPlugins('remove', selections, dependencies);
}

export function createNativePluginActions({ marketplaceClients, sourceInspection, confirm }) {
  return {
    inventory(client) {
      return readNativePluginInventory(marketplaceClients, client);
    },
    mutate(request) {
      return mutateNativePlugin(request, { marketplaceClients, confirm });
    },
    inspect(offer) {
      return previewPluginOffer(offer, { sourceInspection });
    },
    prepareCatalogTargets(group, targets) {
      return prepareCatalogPluginSelections(group, targets, { sourceInspection });
    },
    async applyCatalogTargets(operation, group, targets) {
      const selections = await prepareCatalogPluginSelections(group, targets, { sourceInspection });
      const apply = {
        install: installCatalogPlugins,
        update: updateCatalogPlugins,
        remove: removeCatalogPlugins,
      }[operation];
      if (!apply) throw new Error(`Unsupported catalog plugin operation: ${operation}`);
      return apply(selections, { marketplaceClients, consent: true, confirm });
    },
  };
}

function normalizeCatalogPluginOffer(offer) {
  const sourceRepository = offer.sourceRepository ?? offer.repository;
  const sourceRef = offer.sourceRef ?? offer.ref;
  return { ...offer, sourceRepository, sourceRef, ref: offer.ref ?? sourceRef };
}

function groupCatalogTargets(group, targets) {
  const offers = new Map(
    group.offers.map((entry) => {
      const offer = normalizeCatalogPluginOffer(entry);
      return [JSON.stringify([offer.client, offer.id]), offer];
    }),
  );
  const selected = new Map();
  for (const target of targets) {
    const offer = offers.get(JSON.stringify([target.client, target.id]));
    if (!offer) throw new Error('Catalog plugin target does not belong to the selected package.');
    validatePluginResource(offer);
    validateInstallationTarget({ kind: 'plugin', client: target.client, scope: target.scope });
    const key = JSON.stringify([target.client, target.id]);
    const scopes = selected.get(key) ?? { offer, scopes: new Set() };
    scopes.scopes.add(target.scope);
    selected.set(key, scopes);
  }
  return selected.values();
}

export async function prepareCatalogPluginSelections(group, targets, { sourceInspection }) {
  if (!Array.isArray(group?.offers) || !Array.isArray(targets) || !targets.length) {
    throw new Error('Choose a catalog plugin package and one or more installation targets.');
  }
  const selections = [];
  for (const { offer, scopes } of groupCatalogTargets(group, targets)) {
    const inspected = await inspectSource(offer, { ref: offer.sourceRef, sourceInspection });
    selections.push({
      resource: offer,
      review: { resource: offer, ref: inspected.ref, audit: inspected.audit },
      targets: [...scopes].map((scope) => ({ client: offer.client, scope })),
    });
  }
  return selections;
}

function isMarketplacePlugin(plugin) {
  return (
    plugin.installed &&
    Boolean(plugin.marketplace) &&
    !['builtin', 'inline', 'skills-dir', 'synced'].includes(plugin.marketplace)
  );
}

async function readPluginPort(adapter, method, label, issues) {
  try {
    return await adapter[method]();
  } catch (error) {
    issues.push(`${label}: ${readablePluginError(error)}`);
    return [];
  }
}

async function readCopilotProjectPlugins(adapter, issues) {
  try {
    return await adapter.listProjectPluginDeclarations();
  } catch (error) {
    issues.push(`Project plugin declarations unavailable: ${readablePluginError(error)}`);
    return undefined;
  }
}

async function readProjectPlugins(client, adapter, issues) {
  if (client !== 'copilot') return undefined;
  return readCopilotProjectPlugins(adapter, issues);
}

function scopeCopilotPlugins(plugins, projectDeclarations = []) {
  const projectIds = new Set(projectDeclarations);
  const scoped = plugins.map((plugin) => ({
    ...plugin,
    scope: projectIds.has(plugin.id) ? 'project' : 'user',
  }));
  for (const id of projectIds) {
    if (scoped.some((plugin) => plugin.id === id)) continue;
    if (typeof id !== 'string' || !/^[^@\s]+@[^@\s]+$/.test(id)) continue;
    scoped.push({
      client: 'copilot',
      id,
      marketplace: id.slice(id.indexOf('@') + 1),
      scope: 'project',
      installed: true,
      status: 'Project declaration',
      operations: [],
    });
  }
  return scoped;
}

async function readPluginClient(client, marketplaceClients) {
  const adapter = clientFor(marketplaceClients, client);
  const issues = [];
  const [allPlugins, registrations] = await Promise.all([
    readPluginPort(adapter, 'listPlugins', 'Installed plugins unavailable', issues),
    readPluginPort(adapter, 'listMarketplaces', 'Marketplaces unavailable', issues),
  ]);
  const copilotProjectPlugins = await readProjectPlugins(client, adapter, issues);
  const plugins = allPlugins.filter(isMarketplacePlugin);
  return {
    client,
    plugins: client === 'copilot' ? scopeCopilotPlugins(plugins, copilotProjectPlugins) : plugins,
    registrations: registrations.map((registration) => ({ client, ...registration })),
    issues,
    copilotProjectPlugins,
  };
}

export async function readNativePluginInventory(marketplaceClients, client) {
  const selected = client
    ? [client]
    : marketplaceClients instanceof Map
      ? [...marketplaceClients.keys()]
      : Object.keys(marketplaceClients);
  const results = await Promise.all(selected.map((name) => readPluginClient(name, marketplaceClients)));
  const copilot = results.find((result) => result.client === 'copilot');
  return {
    plugins: results.flatMap(({ plugins }) => plugins),
    marketplaces: results.flatMap(({ registrations }) => registrations),
    clients: results.map(({ client: name, issues }) => ({ client: name, issues })),
    ...(copilot?.copilotProjectPlugins === undefined ? {} : { copilotProjectPlugins: copilot.copilotProjectPlugins }),
  };
}

const nativeMutationOperations = new Set(['install', 'update', 'enable', 'disable', 'uninstall']);

function supportsNativePluginScope(client, operation, scope, clientWide) {
  if (client === 'copilot') return operation === 'install' ? ['user', 'project'].includes(scope) : scope === undefined;
  if (client === 'claude') {
    if (operation === 'update') return ['user', 'project', 'local', 'managed'].includes(scope);
    if (['enable', 'disable'].includes(operation)) {
      return clientWide ? scope === undefined : ['user', 'project', 'local'].includes(scope);
    }
    return ['user', 'project', 'local'].includes(scope);
  }
  return ['user', 'project'].includes(scope);
}

function isNativePluginIdentity(id) {
  if (typeof id !== 'string') return false;
  if (!id || id.trim() !== id || id.startsWith('-')) return false;
  return !/[\x00-\x1f\x7f-\x9f]/.test(id);
}

function validateNativePluginMutation({ operation, client, id, scope, clientWide }) {
  if (!nativeMutationOperations.has(operation) || !['claude', 'copilot', 'omp'].includes(client)) {
    throw new Error('Unsupported native plugin operation or client.');
  }
  if (!isNativePluginIdentity(id)) throw new Error('Plugin ID must be a non-empty native plugin identity.');
  if (!supportsNativePluginScope(client, operation, scope, clientWide)) {
    throw new Error(`Unsupported ${client} plugin scope for ${operation}.`);
  }
}

export async function mutateNativePlugin(request, { marketplaceClients, confirm }) {
  validateNativePluginMutation(request);
  const { operation, client, id, scope, sourceRepository } = request;
  if (typeof confirm !== 'function') throw new Error('Explicit plugin lifecycle consent is required.');
  if (!(await confirm({ operation, client, id, scope }))) return { cancelled: true };
  return applyPluginOperation(
    operation,
    { client, id, sourceRepository },
    clientFor(marketplaceClients, client),
    scope,
    confirm,
  );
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

// Refuses before a consent is asked. A client that cannot list its marketplaces refuses too.
export async function requireRemovableMarketplace(client, registrationId, { marketplaceClients }) {
  const registrations = await clientFor(marketplaceClients, client).listMarketplaces();
  if (registrations.some((registration) => registration.registrationId === registrationId && registration.builtIn))
    throw new Error(`The built-in marketplace ${registrationId} cannot be removed.`);
}

export async function removeNativeMarketplace(client, registrationId, { marketplaceClients }) {
  await requireRemovableMarketplace(client, registrationId, { marketplaceClients });
  return clientFor(marketplaceClients, client).remove(registrationId);
}
