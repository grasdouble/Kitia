import os from 'node:os';

import { hasSeenOnboarding, markOnboardingComplete } from '../application/onboarding.js';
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
  const showOnboarding = interactiveTerminal && !hasSeenOnboarding();
  if (showOnboarding) markOnboardingComplete();

  const targets = { project: target, user: os.homedir() };
  const catalog = readCatalogSnapshot(sourceResources);
  const { resources, errors } = readInventory(targets, catalog);
  if (nonInteractive || !interactiveTerminal) {
    console.log(renderInstalledResources(resources, output, errors));
    return catalog.unavailable.length || errors.length ? 1 : 0;
  }

  let applySelfUpdate: (() => Promise<string>) | undefined;
  const actions: DashboardActions = {
    showOnboarding,
    catalogResources: catalog.resources,
    userCatalogs: catalog.catalogs,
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
  };
  // Keep Ink's ESM graph out of command startup unless rendering to a native terminal.
  const { runDashboard } = await import('./dashboard.mjs');
  const completed = await runDashboard(resources, input, output, errors, actions);
  if (completed && applySelfUpdate) {
    const entry = await applySelfUpdate();
    console.log('Kitia is up to date. Restarting the dashboard.');
    return restartKitia(entry, ['dashboard']);
  }
  return catalog.unavailable.length || errors.length || !completed ? 1 : 0;
}
