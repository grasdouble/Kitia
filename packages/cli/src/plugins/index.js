import {
  browseNativeMarketplaceOffers,
  discoverNativeMarketplaces,
  registerNativeMarketplace,
  refreshNativeMarketplace,
  removeNativeMarketplace,
} from '@grasdouble/kitia-application/plugins';
export { runPluginArgv } from './command.js';

function newDiscoveredGroup(source, id) {
  return {
    id,
    recognizedId: source.recognizedId ?? null,
    name: source.name,
    source,
    registrations: [],
    catalogOrigins: [],
    registrationStatus: 'unregistered',
  };
}

function addDiscoveredSource(source, groups, recognized) {
  const id = source.recognizedId ? `recognized:${source.recognizedId}` : `unrecognized:${groups.length}`;
  let group = recognized.get(id);
  if (!group) {
    group = newDiscoveredGroup(source, id);
    groups.push(group);
  }
  if (source.recognizedId) recognized.set(id, group);
  if (source.catalog && !group.catalogOrigins.includes(source.catalog)) group.catalogOrigins.push(source.catalog);
}

function groupDiscoveredSources(sources) {
  const groups = [];
  const recognized = new Map();
  for (const source of sources) addDiscoveredSource(source, groups, recognized);
  return groups;
}

export async function listNativeMarketplaces(clients, ports, { includeDiscovered = false } = {}) {
  const inventory = await discoverNativeMarketplaces(clients, ports);
  if (!includeDiscovered) return inventory;
  const discovered = ports.discoverSources ? await ports.discoverSources() : [];
  return { ...inventory, discoveredGroups: groupDiscoveredSources(discovered) };
}

export function browseNativeMarketplaceOffersCommand(client, name, ports) {
  return browseNativeMarketplaceOffers(client, name, ports);
}

export function registerNativeMarketplaceCommand(source, clients, ports) {
  return registerNativeMarketplace(source, clients, ports);
}

export function refreshNativeMarketplaceCommand(client, registrationId, ports) {
  return refreshNativeMarketplace(client, registrationId, ports);
}

export function removeNativeMarketplaceCommand(client, registrationId, ports) {
  return removeNativeMarketplace(client, registrationId, ports);
}
