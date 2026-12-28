import { assessCatalogSnapshot, matchInstalledResource } from '@grasdouble/kitia-application/catalogs';
import { scanInstalledInventory } from '@grasdouble/kitia-application/inventory';
import {
  inspectInstalledResource,
  inspectSource,
  listPluginSourceRevisions,
  listSourceRevisions,
} from '@grasdouble/kitia-application/source-inspection';
import { groupPluginOffers } from '@grasdouble/kitia-domain/catalogs';

import { createInstalledInventoryReader } from '../inventory/index.js';
import { createSourceInspection } from '../source-inspection/index.js';
import { readLocalDescription } from './resource-details.js';

function identity({ catalog, kind, id, client, packagePath }) {
  return JSON.stringify([catalog, kind, id, client ?? null, packagePath ?? null]);
}

function catalogEntry(entries, id) {
  const entry = entries.find((resource) => identity(resource) === id);
  if (!entry) throw new Error('Resource not found in the selected workspace. Refresh and try again.');
  return entry;
}

function warnings({ unavailable }) {
  // A catalog without an index was saved and never read: say what to do, not which file is missing.
  return unavailable.map(
    ({ catalog, error }) =>
      `${catalog}: ${error.code === 'ENOENT' ? 'Not indexed yet. Refresh this catalog.' : error.message}`,
  );
}

// Custom mappings name the folder a resource came from.
function customCatalogs(definitions) {
  return definitions.filter(({ setup }) => setup === 'custom').map(({ name, entries }) => ({ name, entries }));
}

// The same failures, for a client that words them itself.
function unavailableCatalogs({ unavailable }) {
  return unavailable.map(({ catalog, error: { code, message } }) => ({
    catalog,
    code,
    message,
    missing: code === 'ENOENT',
  }));
}

async function catalogResources(catalogIndex, catalogDefinitions) {
  const [snapshot, definitions] = await Promise.all([catalogIndex.read(), catalogDefinitions.list()]);
  const standalone = snapshot.resources.filter(({ kind }) => kind !== 'plugin');
  const plugins = snapshot.resources.filter(({ kind }) => kind === 'plugin');
  return {
    resources: standalone.map((resource) => ({ ...resource, key: identity(resource) })),
    pluginGroups: groupPluginOffers(plugins).map((group) => ({
      ...group,
      offers: group.offers.map((offer) => ({ ...offer, key: identity(offer) })),
    })),
    catalogs: customCatalogs(definitions),
    errors: warnings(snapshot),
  };
}

function decorate(resource, all, localDescription) {
  const source = resource.managed ? matchInstalledResource(resource, all) : undefined;
  return {
    ...resource,
    key: identity(resource),
    name: source?.name ?? resource.id,
    licenseStatus: source?.licenseStatus,
    licenseSpdx: source?.licenseSpdx,
    description: source?.description ?? localDescription,
    sourceKey: source ? identity(source) : undefined,
    updateAvailable: resource.issues.some(({ code }) => code === 'UPDATE_AVAILABLE') && resource.issues.length === 1,
  };
}

async function dashboardInventory(resources, catalog, root) {
  const inventory = [];
  for (const resource of resources) {
    const description = resource.managed ? undefined : await readLocalDescription(root, resource.paths);
    inventory.push(decorate(resource, catalog, description));
  }
  return inventory;
}

function inspectionResource(resource) {
  const localEntry =
    resource.kind === 'skill' ? resource.paths.find((path) => path.endsWith('/SKILL.md')) : resource.paths[0];
  return { ...resource, localEntry };
}

export function createDashboardResources({ workspace, resolveRoot, sourceFor }) {
  const installedInventory = createInstalledInventoryReader({ rootForScope: resolveRoot });
  const installedSource = createSourceInspection({});
  const { catalogIndex, catalogDefinitions } = workspace;
  const readInstalled = (scope) => scanInstalledInventory({ scope, root: resolveRoot(scope) }, { installedInventory });
  const installed = async (id, scope) => catalogEntry((await readInstalled(scope)).resources, id);
  const indexed = async (id) => catalogEntry((await catalogIndex.read()).resources, id);
  return {
    installed,
    indexed,
    async installedForSource(source, scope) {
      const { resources } = await readInstalled(scope);
      return resources.find((resource) => resource.managed && identity(resource) === identity(source));
    },
    browse: () => catalogResources(catalogIndex, catalogDefinitions),
    async inventory({ scope }) {
      const [snapshot, { resources }, definitions] = await Promise.all([
        catalogIndex.read(),
        readInstalled(scope),
        catalogDefinitions.list(),
      ]);
      assessCatalogSnapshot(resources, snapshot);
      return {
        resources: await dashboardInventory(resources, snapshot.resources, resolveRoot(scope)),
        catalogs: customCatalogs(definitions),
        errors: warnings(snapshot),
        unavailable: unavailableCatalogs(snapshot),
      };
    },
    async localInspection({ id, scope }) {
      return inspectInstalledResource(inspectionResource(await installed(id, scope)), {
        scope,
        root: resolveRoot(scope),
        sourceInspection: installedSource,
      });
    },
    async sourceInspection({ id, ref }) {
      const source = await indexed(id);
      return inspectSource(source, { ref, sourceInspection: sourceFor(source) });
    },
    async history({ id }) {
      const source = await indexed(id);
      const options = { sourceInspection: sourceFor(source) };
      return source.kind === 'plugin'
        ? listPluginSourceRevisions(source, options)
        : listSourceRevisions(source, options);
    },
  };
}
