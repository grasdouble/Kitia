import { homedir } from 'node:os';
import { resolve } from 'node:path';

import {
  CATALOG_PRESETS,
  addCatalog,
  addCatalogFromPreset,
  editCatalog,
  exportCatalogConfiguration,
  getCatalogStatuses,
  importCatalogConfiguration,
  refreshAllCatalogs,
  refreshCatalog,
  removeCatalog,
} from '@grasdouble/kitia-application/catalog-management';
import { prepareFirstRunGuide } from '@grasdouble/kitia-application/onboarding';

import { createCatalogSourceResolver, createCatalogWorkspace } from '../catalog-management/index.js';
import { createOnboardingAdapter } from '../maintenance/index.js';
import { createDashboardMaintenance } from './maintenance.js';
import { createDashboardResources } from './resources.js';
import { createDashboardReviews } from './reviews.js';

export { restartDashboardCommand } from './maintenance.js';
export { createDashboardMarketplace, dashboardNativeClients } from './marketplaces.js';

function catalogOperations(workspace) {
  const deps = { catalogDefinitions: workspace.catalogDefinitions, catalogIndex: workspace.catalogRegistryIndex };
  return {
    catalogs: async () => ({ ...(await getCatalogStatuses({}, deps)), presets: CATALOG_PRESETS }),
    catalogAdd: (definition) => addCatalog(definition, deps),
    catalogPreset: ({ id }) => addCatalogFromPreset(id, deps),
    catalogEdit: ({ id, changes }) => editCatalog(id, changes, deps),
    catalogRemove: ({ id }) => removeCatalog(id, deps),
    catalogRefresh: ({ id }) => refreshCatalog(id, deps),
    catalogRefreshAll: () => refreshAllCatalogs({}, deps),
    catalogExport: () => exportCatalogConfiguration({}, deps),
    catalogImport: (configuration) => importCatalogConfiguration(configuration, deps),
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
    },
    close: () => controller.abort(),
    takeUpdate: maintenance.takeUpdate,
    actions: {
      ...reads,
      ...createDashboardReviews({ resources, resolveRoot, sourceFor }),
      ...catalogOperations(workspace),
      async session() {
        return { roots, version, firstRun: await (firstRun ??= prepareFirstRunGuide({ onboarding })) };
      },
      migrations: maintenance.migrations,
      checkVersion: maintenance.checkVersion,
      requestUpdate: maintenance.requestUpdate,
    },
  };
}
