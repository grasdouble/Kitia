import os from 'node:os';
import path from 'node:path';

import { readCatalogMarketplaces, readCatalogPlugins } from '../application/catalog-plugins.js';
import {
  contributionDestinations,
  contributionOptions,
  reviewContribution,
  submitContribution,
} from '../application/contribution.js';
import { hasSeenOnboarding, markOnboardingComplete } from '../application/onboarding.js';
import { inspectCatalogPlugin, listCatalogPluginRevisions } from '../application/plugin-preview.js';
import { createPluginManager } from '../application/plugins.js';
import { prepareSelfUpdate, restartKitia } from '../application/self-update.js';
import { listResourceRevisions, readCatalogSnapshot, readInventory } from '../application/snapshot.js';
import { runOperation } from '../application/worker-client.js';
import { checkCatalogFreshness } from '../core/catalogs/manage.js';
import type { CatalogResource } from '../core/resources/model.js';
import { renderInstalledResources } from '../presentation/resource-tables.js';
import type { DashboardActions } from './contracts.js';
import { copyTextToClipboard, presentResourceAction } from './native-actions.js';

export async function runDashboardCommand({
  target,
  nonInteractive,
  sourceResources,
}: {
  target: string;
  nonInteractive?: boolean;
  sourceResources?: CatalogResource[];
}): Promise<number> {
  const input = process.stdin;
  const output = process.stdout;
  const interactiveTerminal = input.isTTY && output.isTTY && typeof input.setRawMode === 'function';

  const targets = { project: path.resolve(target), user: os.homedir() };
  if (nonInteractive || !interactiveTerminal) {
    const catalog = readCatalogSnapshot(sourceResources);
    const { resources, errors } = readInventory(targets, catalog);
    console.log(renderInstalledResources(resources, output, errors));
    return catalog.unavailable.length || errors.length ? 1 : 0;
  }

  let applySelfUpdate: (() => Promise<string>) | undefined;
  const actions: DashboardActions = {
    targets,
    plugins: createPluginManager(targets.project),
    loadCatalogPlugins: () => readCatalogPlugins(),
    loadCatalogMarketplaces: readCatalogMarketplaces,
    previewPlugin: (selector) => inspectCatalogPlugin(selector, true),
    listCatalogPluginRevisions,
    prepareSelfUpdate: async () => {
      const update = await prepareSelfUpdate();
      if (!update) return null;
      return {
        manager: update.manager,
        request: () => {
          applySelfUpdate = update.apply;
        },
      };
    },
    refreshInventory: async () => (await runOperation({ task: 'inventory-read', targets, sourceResources })).inventory,
    updateSkills: (scope, onProgress) =>
      runOperation({ task: 'inventory-update-skills', targets, sourceResources, scope }, onProgress),
    addCatalog: (request) => runOperation({ task: 'catalog-add', request }),
    updateCatalog: (originalName, request) => runOperation({ task: 'catalog-update', originalName, request }),
    checkCatalogFreshness: (names) => checkCatalogFreshness(undefined, names),
    removeCatalog: (name) => runOperation({ task: 'catalog-remove', name }),
    refreshCatalog: (name) => runOperation({ task: 'catalog-refresh', name }),
    transferCatalogs: async (action, content) => {
      if (action === 'import') return runOperation({ task: 'catalog-import', content });
      const document = await runOperation({ task: 'catalog-export' });
      await copyTextToClipboard(JSON.stringify(document, null, 2));
      return { catalogs: document.sources };
    },
    execute: async (action, resource, { onProgress, ...options }) =>
      presentResourceAction(
        await runOperation({ task: 'resource-action', action, resource, targets, options }, onProgress),
      ),
    listSourceVersions: listResourceRevisions,
    contributionOptions: (selector) => contributionOptions(targets, selector),
    contributionDestinations,
    reviewContribution: (request) => reviewContribution(targets, request),
    submitContribution: (submission) => submitContribution(targets, submission),
  };
  // Keep Ink's ESM graph out of command startup unless rendering to a native terminal.
  const { runDashboard } = await import('./dashboard.mjs');
  let hasLoadIssues = false;
  const completed = await runDashboard(
    async (signal) => {
      const workspace = await runOperation({ task: 'workspace-read', targets, sourceResources }, undefined, { signal });
      signal.throwIfAborted();
      hasLoadIssues = Boolean(workspace.catalog.unavailable.length || workspace.inventory.errors.length);
      const showOnboarding = !hasSeenOnboarding();
      if (showOnboarding) markOnboardingComplete();
      return { ...workspace, showOnboarding };
    },
    input,
    output,
    [],
    actions,
  );
  if (completed && applySelfUpdate) {
    const entry = await applySelfUpdate();
    console.log('Kitia is up to date. Restarting the dashboard.');
    return restartKitia(entry, ['dashboard']);
  }
  return hasLoadIssues || !completed ? 1 : 0;
}
