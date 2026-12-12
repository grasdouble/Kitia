import fs from 'node:fs';

import { trackedPaths } from '../installations/files.js';
import type { CatalogResource } from '../resources/model.js';
import { CatalogError } from '../resources/model.js';
import { findUnmanagedArtifacts } from './discovery.js';
import type { InstalledSourceResource, SourceResourceInstallation } from './inventory.js';
import { readInstallState, readInstalledSourceSkills, readInstalledSourceResources } from './inventory.js';
import type { InstallState } from './model.js';

export interface ScanError {
  scope: string;
  code: string;
  message: string;
}

export function catalogUpdateStatus(resource: CatalogResource, installation: SourceResourceInstallation) {
  if (installation.missing) return 'unknown';
  if (resource.kind === 'skill') {
    const tree = resource.source_tree;
    if (tree && installation.tree) {
      return tree === installation.tree.toLowerCase() || tree === installation.checkedCatalogTree
        ? 'current'
        : 'available';
    }
  } else {
    const expected = resource.destination_digests?.[installation.digestKey ?? 'default'];
    if (expected && installation.digest) return expected === installation.digest ? 'current' : 'available';
  }
  return installation.ref && installation.ref.toLowerCase() === resource.source_ref?.toLowerCase()
    ? 'current'
    : 'unknown';
}

export function eligibleSkillDestinations({ resource, installations, removed }: InstalledSourceResource) {
  if (removed || installations.some((entry) => entry.missing || entry.modified)) return [];
  const statuses = installations.map((installation) => catalogUpdateStatus(resource, installation));
  return statuses.includes('unknown') ? [] : installations.filter((_, index) => statuses[index] === 'available');
}

function checkInstalledResources(
  target: string,
  sourceResources: CatalogResource[],
  {
    catalog,
    scope,
    includeUnmanaged = false,
  }: {
    catalog?: string;
    scope?: string;
    includeUnmanaged?: boolean;
  } = {},
) {
  if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) {
    throw new CatalogError(`Target must be an existing directory: ${target}`);
  }
  const targetRoot = fs.realpathSync(target);
  const state = readInstallState(targetRoot);
  const installedSourceResources = [
    ...readInstalledSourceSkills(targetRoot, sourceResources, { catalog }),
    ...readInstalledSourceResources(targetRoot, sourceResources, { catalog }),
  ];
  const results = new Map<string, CatalogResource>();
  const messages: string[] = [];
  let updateAvailable = false;
  const resultFor = (resource: CatalogResource) => {
    const sourceName = resource.catalog || 'source';
    const key = `${sourceName}:${resource.kind}:${resource.id}`;
    if (!results.has(key)) {
      results.set(key, {
        catalog: sourceName,
        kind: resource.kind,
        id: resource.id,
        status: 'current',
        issues: [],
        source_repository: resource.source_repository,
        source_path: resource.source_path,
      });
    }
    return results.get(key)!;
  };
  const issue = (result: CatalogResource, code: string, paths: string[] = []) => {
    result.status = 'attention';
    result.issues!.push({ code, paths });
    updateAvailable = true;
  };

  for (const { resource, installations, removed } of installedSourceResources) {
    const result = resultFor(resource);
    if (includeUnmanaged) result.paths = installations.map(({ path }) => path);
    result.version =
      [...new Set(installations.map(({ ref }) => ref?.slice(0, 7)).filter(Boolean))].join(', ') ||
      resource.source_ref?.slice(0, 7) ||
      '-';
    for (const [flag, label] of [
      ['missing', 'Missing installed files'],
      ['modified', 'Locally modified'],
    ] as const) {
      const affected = installations.filter(
        (installation: InstalledSourceResource['installations'][number]) => installation[flag],
      );
      if (affected.length) {
        issue(
          result,
          flag === 'missing' ? 'MISSING_FILES' : 'LOCAL_MODIFICATIONS',
          affected.map((entry) => entry.path),
        );
        messages.push(
          `${label}: ${resource.catalog || 'source'} ${resource.kind} ${resource.id} (${affected.map((entry) => entry.path).join(', ')})`,
        );
      }
    }
    if (removed) {
      issue(result, 'REMOVED_FROM_CATALOG');
      messages.push(
        `Removed from catalog: ${resource.catalog || 'source'} ${resource.kind} ${resource.id}. Use uninstall to remove it explicitly.`,
      );
      continue;
    }
    const stale: SourceResourceInstallation[] = [];
    const unknown: string[] = [];
    for (const installation of installations) {
      if (installation.missing) continue;
      const freshness = catalogUpdateStatus(resource, installation);
      if (freshness === 'available') stale.push(installation);
      else if (freshness === 'unknown' && !installation.modified) unknown.push(installation.path);
    }
    if (unknown.length) {
      issue(result, 'UPDATE_STATUS_UNKNOWN', unknown);
      messages.push(
        `Update status unknown: ${resource.catalog || 'source'} ${resource.kind} ${resource.id}. Refresh the catalog; older skill copies may need a manual update.`,
      );
    }
    if (stale.length) {
      issue(
        result,
        'UPDATE_AVAILABLE',
        stale.map((entry) => entry.path),
      );
      const installedRefs = [
        ...new Set(
          stale.map(({ ref }: InstalledSourceResource['installations'][number]) => ref?.slice(0, 7) || 'unknown'),
        ),
      ];
      messages.push(
        `Update available: ${resource.catalog || 'source'} ${resource.kind} ${resource.id} (installed at ${installedRefs.join(', ')}, catalog ${resource.source_ref?.slice(0, 7) || 'unknown'})`,
      );
    }
  }
  if (!updateAvailable && installedSourceResources.length) {
    messages.push('All installed source catalog resources are up to date.');
  }
  if (includeUnmanaged) {
    for (const artifact of findUnmanagedArtifacts(targetRoot, trackedPaths(state))) {
      const key = `${artifact.kind}:${artifact.id}`;
      if (!results.has(key)) {
        results.set(key, {
          catalog: '-',
          ...artifact,
          status: 'unmanaged',
          managed: false,
          issues: [],
        });
      }
    }
  }
  return { resources: [...results.values()], messages, updateAvailable };
}

function collectInstalledScopes(
  targets: Record<string, string>,
  sourceResources: CatalogResource[],
): { resources: Array<CatalogResource & { scope: string }>; errors: ScanError[] } {
  const result: { resources: Array<CatalogResource & { scope: string }>; errors: ScanError[] } = {
    resources: [],
    errors: [],
  };
  for (const [scope, target] of Object.entries(targets)) {
    try {
      const checked = checkInstalledResources(target, sourceResources, {
        scope,
        includeUnmanaged: true,
      });
      result.resources.push(...checked.resources.map((resource) => ({ ...resource, scope })));
    } catch (error) {
      if (!(error instanceof CatalogError)) throw error;
      result.errors.push({ scope, code: error.code || 'CATALOG_ERROR', message: error.message });
    }
  }
  return result;
}

export { checkInstalledResources, collectInstalledScopes };
