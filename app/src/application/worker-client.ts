import path from 'node:path';
import { Worker } from 'node:worker_threads';

import type {
  CatalogConfigurationDocument,
  checkCatalogFreshness,
  CatalogImportResult,
  CatalogRefreshResult,
} from '../core/catalogs/manage.js';
import type { ResourceInspection } from '../core/inspection/model.js';
import type { SourceInspection } from './catalog-preview.js';
import type { InventoryMutationReview } from './inventory-mutation.js';
import type { ResourceActionResult } from './resource-actions.js';
import type { SkillUpdatesResult } from './skill-updates.js';
import type { CatalogSnapshot, InventoryWorkspace, ResourceRevision, WorkspaceSnapshot } from './snapshot.js';
import type { OperationTask } from './worker.js';

type CatalogMutation = CatalogSnapshot & { catalog: string; count: number };
type OperationResults = {
  'inventory-read': InventoryWorkspace;
  'inventory-update-skills': SkillUpdatesResult;
  'workspace-read': WorkspaceSnapshot;
  'inventory-preview': ResourceInspection | null;
  'inventory-review': InventoryMutationReview;
  'inventory-mutate': ResourceActionResult;
  'resource-action': ResourceActionResult;
  'catalog-read': CatalogSnapshot;
  'catalog-freshness': Awaited<ReturnType<typeof checkCatalogFreshness>>;
  'catalog-preview': SourceInspection;
  'catalog-revisions': ResourceRevision[];
  'catalog-install': ResourceActionResult;
  'catalog-add': CatalogMutation;
  'catalog-update': CatalogMutation;
  'catalog-remove': CatalogSnapshot;
  'catalog-refresh': CatalogSnapshot & CatalogRefreshResult;
  'catalog-import': CatalogSnapshot & { importSummary: CatalogImportResult };
  'catalog-export': CatalogConfigurationDocument;
};

type WorkerMessage<Result> =
  | { progress: string; ok?: never }
  | { progress?: never; ok: true; result: Result }
  | {
      progress?: never;
      ok: false;
      error: {
        name: string;
        message: string;
        code?: string;
        category?: string;
        paths?: string[];
        recoverable?: boolean;
        userMessage?: string;
        agent?: string;
      };
    };

export function runOperation<T extends OperationTask>(
  data: T,
  onProgress?: (message: string) => void,
  { execArgv, signal }: { execArgv?: string[]; signal?: AbortSignal } = {},
): Promise<OperationResults[T['task']]> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const worker = new Worker(path.join(__dirname, 'worker.js'), { workerData: data, execArgv });
    let settled = false;
    const settle = () => {
      if (settled) return false;
      settled = true;
      signal?.removeEventListener('abort', abort);
      return true;
    };
    const abort = () => {
      if (!settle()) return;
      void worker.terminate();
      reject(signal?.reason);
    };
    signal?.addEventListener('abort', abort, { once: true });
    worker.on('message', (message: WorkerMessage<OperationResults[T['task']]>) => {
      if (settled) return;
      if (typeof message.progress !== 'string') settle();
      if (typeof message.progress === 'string') onProgress?.(message.progress);
      else if (message.ok) resolve(message.result);
      else if ('error' in message) reject(Object.assign(new Error(message.error.message), message.error));
    });
    worker.once('error', (error) => {
      if (settle()) reject(error);
    });
    worker.once('exit', (code) => {
      if (settle()) reject(new Error(`Operation worker exited before returning a result (exit ${code}).`));
    });
  });
}
