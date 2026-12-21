import type { SourceInspection } from '../application/catalog-preview.js';
import type {
  ContributionOptions,
  ContributionRequest,
  ContributionReview,
  ContributionSelector,
  ContributionSubmission,
} from '../application/contribution.js';
import type { CatalogPluginPreviewSelector, CatalogPluginRevision } from '../application/plugin-preview.js';
import type { PluginManager } from '../application/plugins.js';
import type { ResourceAction, ResourceActionOptions } from '../application/resource-actions.js';
import type { SkillUpdatesResult } from '../application/skill-updates.js';
import type { InstallationTargets, InventorySnapshot } from '../application/snapshot.js';
import type { AddCatalogRequest, UserCatalog } from '../core/catalogs/model.js';
import type { InstallationScope } from '../core/installations/model.js';
import type { CatalogMarketplace, CatalogPlugin } from '../core/plugins/model.js';
import type { CatalogResource } from '../core/resources/model.js';
import type { DashboardActionResult } from './action-result.js';
import type { CatalogFreshnessStatus } from './catalog-freshness.mjs';
export type CatalogFreshnessResult = { name: string; status: CatalogFreshnessStatus };
export type CatalogActionResult = {
  catalogs?: UserCatalog[];
  resources?: CatalogResource[];
  refreshed?: Array<{ name: string; count: number }>;
  failures?: Array<{ name: string; message: string }>;
  importSummary?: {
    added: string[];
    ignored: Array<{ name: string; reason: string }>;
    refreshed: Array<{ name: string; count: number }>;
    refreshFailures: Array<{ name: string; message: string }>;
  };
};
export type CatalogMutationResult = {
  catalog: string;
  count: number;
  catalogs?: UserCatalog[];
  resources?: CatalogResource[];
};

export type SourceVersionOption = { sha: string; prefix: string; date: string; subject: string };

export type DashboardSelfUpdate = { manager: 'npm' | 'pnpm'; request: () => void };

export interface DashboardActions {
  targets?: InstallationTargets;
  plugins?: PluginManager;
  catalogResources?: CatalogResource[];
  loadCatalogPlugins?: () => CatalogPlugin[];
  loadCatalogMarketplaces?: () => CatalogMarketplace[];
  previewPlugin?: (selector: CatalogPluginPreviewSelector) => Promise<SourceInspection>;
  listCatalogPluginRevisions?: (selector: CatalogPluginPreviewSelector) => Promise<CatalogPluginRevision[]>;
  refreshInventory?: () => Promise<InventorySnapshot>;
  updateSkills?: (scope: InstallationScope, onProgress?: (message: string) => void) => Promise<SkillUpdatesResult>;
  execute?: (
    operation: ResourceAction,
    resource: CatalogResource,
    options: ResourceActionOptions & { onProgress?: (message: string) => void },
  ) => Promise<DashboardActionResult>;
  listSourceVersions?: (resource: CatalogResource) => SourceVersionOption[] | Promise<SourceVersionOption[]>;
  addCatalog?: (request: AddCatalogRequest) => Promise<CatalogMutationResult>;
  updateCatalog?: (originalName: string, request: AddCatalogRequest) => Promise<CatalogMutationResult>;
  userCatalogs?: UserCatalog[];
  removeCatalog?: (name: string) => Promise<CatalogActionResult>;
  refreshCatalog?: (name?: string) => Promise<CatalogActionResult>;
  transferCatalogs?: (action: 'import' | 'export', content: string) => Promise<CatalogActionResult>;
  checkCatalogFreshness?: (names?: string[]) => Promise<CatalogFreshnessResult[]>;
  showOnboarding?: boolean;
  contributionOptions?: (selector: ContributionSelector) => ContributionOptions | Promise<ContributionOptions>;
  contributionDestinations?: (catalog: string, kind: CatalogResource['kind']) => Promise<string[]>;
  reviewContribution?: (request: ContributionRequest) => Promise<ContributionReview>;
  submitContribution?: (submission: ContributionSubmission) => Promise<string>;
  prepareSelfUpdate?: () => Promise<DashboardSelfUpdate | null>;
}
