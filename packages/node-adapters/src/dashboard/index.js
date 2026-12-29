import { homedir } from 'node:os';
import { resolve } from 'node:path';

import {
  addIndexedCatalog,
  addIndexedPreset,
  editIndexedCatalog,
  exportCatalogConfiguration,
  getCatalogStatuses,
  importIndexedCatalogs,
  refreshAllCatalogs,
  refreshCatalog,
  removeIndexedCatalog,
} from '@grasdouble/kitia-application/catalog-management';
import { prepareFirstRunGuide } from '@grasdouble/kitia-application/onboarding';
import { CATALOG_PRESETS } from '@grasdouble/kitia-domain/catalog-management';

import { createCatalogSourceResolver, createCatalogWorkspace } from '../catalog-management/index.js';
import { copyTextToClipboard } from '../clipboard/index.js';
import { createInstallationResourceInspector } from '../diagnostics/index.js';
import { createOnboardingAdapter } from '../maintenance/index.js';
import { createDashboardMaintenance } from './maintenance.js';
import { createDashboardResources } from './resources.js';
import { createDashboardReviews } from './reviews.js';

export { restartDashboardCommand } from './maintenance.js';
export { createDashboardMarketplace } from './marketplaces.js';

function addInstalledCounts(counts, resources) {
  for (const { catalog } of resources) {
    const key = catalog.toUpperCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
}

async function catalogInstalledCounts(installations) {
  const scopes = ['project', 'user'];
  const results = await Promise.allSettled(scopes.map((scope) => installations.inspect({ scope })));
  const counts = new Map();
  const unavailableScopes = [];
  for (const [index, result] of results.entries()) {
    if (result.status === 'rejected') unavailableScopes.push(scopes[index]);
    else addInstalledCounts(counts, result.value);
  }
  return { counts, unavailableScopes };
}

// Catalogs are listed in the order they were added, each with the number of resources installed from it.
function catalogListing(catalogs, definitions, { counts, unavailableScopes }) {
  const added = new Map(definitions.map(({ id }, position) => [id, position]));
  return {
    catalogs: [...catalogs]
      .sort((a, b) => added.get(a.id) - added.get(b.id))
      .map((catalog) => ({
        ...catalog,
        installedCount: unavailableScopes.length === 2 ? null : (counts.get(catalog.name.toUpperCase()) ?? 0),
        installedCountPartial: unavailableScopes.length === 1,
      })),
    installedCountUnavailableScopes: unavailableScopes,
    presets: CATALOG_PRESETS,
  };
}

function catalogOperations(workspace, resolveRoot) {
  const installations = createInstallationResourceInspector({ rootForScope: resolveRoot });
  const { catalogDefinitions, catalogRegistryIndex: catalogIndex, catalogFiles, catalogIdForName } = workspace;
  const deps = { catalogDefinitions, catalogIndex, catalogFiles, catalogIdForName };
  return {
    async catalogs() {
      const [{ catalogs, unavailable }, installed, definitions] = await Promise.all([
        getCatalogStatuses({}, deps),
        catalogInstalledCounts(installations),
        catalogDefinitions.list(),
      ]);
      return { ...catalogListing(catalogs, definitions, installed), unavailable };
    },
    // What is held locally, to be shown while the repositories are checked.
    async listedCatalogs() {
      const [definitions, installed] = await Promise.all([
        catalogDefinitions.list(),
        catalogInstalledCounts(installations),
      ]);
      const catalogs = await Promise.all(
        definitions.map(async (definition) => ({
          ...definition,
          freshness: 'checking',
          resourceCount: await workspace.cachedResourceCount(definition),
        })),
      );
      return catalogListing(catalogs, definitions, installed);
    },
    catalogAdd: (definition) => addIndexedCatalog(definition, deps),
    catalogPreset: ({ id }) => addIndexedPreset(id, deps),
    catalogEdit: ({ id, changes }) => editIndexedCatalog(id, changes, deps),
    catalogRemove: ({ id }) => removeIndexedCatalog(id, deps),
    catalogRefresh: ({ id }) => refreshCatalog(id, deps),
    catalogRefreshAll: () => refreshAllCatalogs({}, deps),
    catalogExport: () => exportCatalogConfiguration({}, deps),
    catalogImport: (configuration) => importIndexedCatalogs(configuration, deps),
  };
}

function scopeRoot(roots, scope) {
  if (scope !== 'project' && scope !== 'user') throw new Error(`Unsupported workspace scope: ${scope}`);
  return roots[scope];
}

export function createDashboardWorkspace({
  project = process.cwd(),
  user = homedir(),
  env = process.env,
  entry = process.argv[1],
  version,
  fetch,
} = {}) {
  const roots = { project: resolve(project), user: resolve(user) };
  const configDir = resolve(roots.project, env.KITIA_CONFIG_DIR || resolve(roots.user, '.config', 'kitia'));
  const workspace = createCatalogWorkspace(configDir);
  const controller = new AbortController();
  const resolveRoot = (scope) => scopeRoot(roots, scope);
  const sourceFor = (resource) => createCatalogSourceResolver(workspace)(resource);
  const resources = createDashboardResources({ workspace, resolveRoot, sourceFor });
  const { installed, indexed, installedForSource, ...reads } = resources;
  const maintenance = createDashboardMaintenance({ ...roots, env, entry, version, fetch });
  const onboarding = createOnboardingAdapter({ env: { ...env, KITIA_CONFIG_DIR: configDir }, home: roots.user });
  let firstRun;
  const listCatalogs = async () => listedCatalogs();
  return {
    context: {
      ...workspace,
      configDir,
      cwd: roots.project,
      home: roots.user,
      env,
      sourceFor,
      resolveRoot,
      installed,
      indexed,
      signal: controller.signal,
      listCatalogs,
    },
    close: () => controller.abort(),
    takeUpdate: maintenance.takeUpdate,
    actions: {
      ...reads,
      ...createDashboardReviews({ resources, resolveRoot, sourceFor }),
      ...catalogOperations(workspace, resolveRoot),
      copyText: (text) => copyTextToClipboard(text),
      async session() {
        return { roots, version, firstRun: await (firstRun ??= prepareFirstRunGuide({ onboarding })) };
      },
      migrations: maintenance.migrations,
      availableVersion: maintenance.availableVersion,
      checkVersion: maintenance.checkVersion,
      requestUpdate: maintenance.requestUpdate,
    },
  };
}
