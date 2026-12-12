import fs from 'node:fs';

import { executeInstallationOperation } from '../core/installations/lifecycle.js';
import { acquireOperationLock } from '../core/installations/lock.js';
import type { InstallationScope } from '../core/installations/model.js';
import type { CatalogResource } from '../core/resources/model.js';
import { readCatalogSnapshot, readInventory, type InstallationTargets, type InventorySnapshot } from './snapshot.js';

export type SkillUpdatesResult = InventorySnapshot & {
  messages: string[];
  failures: Array<{ scope: InstallationScope; message: string }>;
};

export async function runAvailableSkillUpdates(
  targets: InstallationTargets,
  scope?: InstallationScope,
  sourceResources?: CatalogResource[],
  onProgress?: (message: string) => void,
): Promise<SkillUpdatesResult> {
  const catalog = readCatalogSnapshot(sourceResources);
  const scopes = scope ? [scope] : (['project', 'user'] as const);
  const visited = new Set<string>();
  const messages: string[] = [];
  const failures: SkillUpdatesResult['failures'] = [];
  for (const scope of scopes) {
    try {
      const target = fs.realpathSync(targets[scope]);
      if (visited.has(target)) continue;
      visited.add(target);
      const release = acquireOperationLock(target);
      try {
        const result = await executeInstallationOperation(
          {
            operation: 'update',
            availableSkillsOnly: true,
            nonInteractive: true,
            target,
            scope,
            onProgress,
          },
          catalog.resources,
        );
        for (const { text } of result.messages) messages.push(`${scope}: ${text}`);
      } finally {
        release();
      }
    } catch (error) {
      failures.push({ scope, message: error instanceof Error ? error.message : String(error) });
    }
  }
  return { ...readInventory(targets, catalog), messages, failures };
}
