import fs from 'node:fs';
import path from 'node:path';

import type { InstallationDestination } from '../installations/destinations.js';
import { availableInstallationDestinations, installationPath } from '../installations/destinations.js';
import {
  installedFingerprint,
  sameFingerprint,
  addInventoryStateToPlan,
  writeInstallPlan,
  targetPath,
} from '../installations/files.js';
import type { InstallPlanEntry } from '../installations/plan.js';
import { readUtf8 } from '../resources/content.js';
import { parseFrontmatter } from '../resources/frontmatter.js';
import { isJsonObject } from '../resources/json.js';
import type { CatalogResource } from '../resources/model.js';
import { CatalogError, rejectUnsupportedVersion, RESOURCE_ID } from '../resources/model.js';
import type { InstallState, SourceResourceInventoryRecord, FileFingerprint } from './model.js';
import { LOCK_PATH } from './model.js';
import { isHiddenSkillPath, scanSkillPaths } from './skill-paths.js';
import { CURRENT_INVENTORY_VERSION } from './version.js';
const CATALOG_NAME = 'grasdouble/Kitia';
const SKILL_LAYOUTS = availableInstallationDestinations('skill');
const FILE_LAYOUTS = {
  agent: availableInstallationDestinations('agent'),
  instruction: availableInstallationDestinations('instruction'),
};

function isFileFingerprint(value: unknown): value is FileFingerprint {
  return (
    isJsonObject(value) &&
    typeof value.sha256 === 'string' &&
    /^[a-f0-9]{64}$/.test(value.sha256) &&
    typeof value.executable === 'boolean'
  );
}

function validSourceCatalogName(name: string): boolean {
  return name.length > 0 && name === name.trim() && !/[\/\\:\u0000-\u001f\u007f-\u009f]/u.test(name);
}

const SOURCE_RECORD_FIELDS = new Set([
  'source_repository',
  'source_path',
  'source_ref',
  'checked_catalog_trees',
  'installed_skill_trees',
  'apply_to',
  'license_status',
  'files',
]);

function readInstallState(
  targetRoot: string,
  { inspectInstalledPaths = true, retainExcludedSkillFiles = false } = {},
): InstallState {
  const lockFile = targetPath(targetRoot, LOCK_PATH);
  if (!fs.existsSync(lockFile)) return { lock_version: CURRENT_INVENTORY_VERSION, catalog: CATALOG_NAME, sources: {} };
  let parsed: unknown;
  try {
    parsed = JSON.parse(readUtf8(lockFile, 'Installation state'));
  } catch (error) {
    throw new CatalogError(`Cannot read ${LOCK_PATH}: ${(error as Error).message}`);
  }
  const fail = (): never => {
    throw new CatalogError(
      `Invalid installation state in ${LOCK_PATH}; restore it from version control before continuing.`,
    );
  };
  const state = isJsonObject(parsed) ? parsed : fail();
  if (state.catalog !== CATALOG_NAME) fail();
  const version = state.lock_version;
  if (
    typeof version === 'number' &&
    Number.isSafeInteger(version) &&
    version > 0 &&
    version < CURRENT_INVENTORY_VERSION
  ) {
    throw new CatalogError(
      `Installation inventory version ${version} must be migrated before using this CLI. Run npx --yes @grasdouble/kitia migrate --apply; inventories already at the current version are skipped.`,
      'INVENTORY_MIGRATION_REQUIRED',
    );
  }
  if (version !== CURRENT_INVENTORY_VERSION) {
    rejectUnsupportedVersion(
      version,
      CURRENT_INVENTORY_VERSION,
      'Installation inventory',
      'UNSUPPORTED_INVENTORY_VERSION',
    );
  }
  const sourcesValue = state.sources;
  if (
    Object.keys(state).some((key) => !['lock_version', 'catalog', 'sources'].includes(key)) ||
    !isJsonObject(sourcesValue)
  )
    return fail();
  const sources = sourcesValue;
  for (const [catalog, collectionsValue] of Object.entries(sources)) {
    if (!validSourceCatalogName(catalog) || !isJsonObject(collectionsValue)) return fail();
    const collections = collectionsValue;
    for (const [collection, recordsValue] of Object.entries(collections)) {
      if (!['skills', 'agents', 'instructions'].includes(collection)) {
        throw new CatalogError(
          `Source inventory contains unsupported resource collection '${collection}'. Use a compatible CLI version; do not rewrite the inventory.`,
          'UNSUPPORTED_RESOURCE_KIND',
        );
      }
      if (!isJsonObject(recordsValue)) return fail();
      const records = recordsValue;
      const kind = collection.slice(0, -1) as CatalogResource['kind'];
      for (const [id, recordValue] of Object.entries(records)) {
        const record = isJsonObject(recordValue) ? recordValue : fail();
        if (Object.keys(record).some((field) => !SOURCE_RECORD_FIELDS.has(field))) fail();
        const sourcePath = record.source_path;
        const sourceParts = typeof sourcePath === 'string' ? sourcePath.split('/') : [];
        const validSourcePath =
          typeof sourcePath === 'string' &&
          sourceParts.length > 0 &&
          !sourcePath.startsWith('/') &&
          !sourcePath.includes('\\') &&
          sourceParts.every((part) => part && part !== '.' && part !== '..');
        const files = isJsonObject(record.files) ? record.files : fail();
        if (
          !RESOURCE_ID.test(id) ||
          id.length > 64 ||
          typeof record.source_repository !== 'string' ||
          !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(record.source_repository) ||
          !validSourcePath ||
          (record.source_ref !== undefined &&
            (typeof record.source_ref !== 'string' || !/^[a-f0-9]{40}$/i.test(record.source_ref))) ||
          (record.apply_to !== undefined &&
            (!Array.isArray(record.apply_to) || record.apply_to.some((value) => typeof value !== 'string'))) ||
          (record.license_status !== undefined && typeof record.license_status !== 'string') ||
          !Object.keys(files).length
        )
          fail();
        const allowedPaths =
          kind === 'skill' ? null : new Set(FILE_LAYOUTS[kind].map((layout) => installationPath(layout, id)));
        let hasSkillEntryPoint = false;
        const skillCopies = new Map<string, string[]>();
        for (const [relativePath, file] of Object.entries(files)) {
          if (!isFileFingerprint(file)) fail();
          if (kind === 'skill') {
            const layout = SKILL_LAYOUTS.find(({ directory }) => relativePath.startsWith(`${directory}/${id}/`));
            if (
              !layout ||
              /[\\:\0]/.test(relativePath) ||
              relativePath.split('/').some((part) => !part || part === '.' || part === '..')
            )
              return fail();
            const relative = relativePath.slice(layout.directory.length + id.length + 2);
            if (isHiddenSkillPath(relative)) {
              // Keep legacy entries only when writing a different resource or copy.
              // Never resolve the on-disk path, even when preserving the lock entry.
              if (!retainExcludedSkillFiles) delete files[relativePath];
              continue;
            }
            if (relative === 'SKILL.md') hasSkillEntryPoint = true;
            if (inspectInstalledPaths) {
              const directory = `${layout.directory}/${id}`;
              let copy = skillCopies.get(directory);
              if (!copy) skillCopies.set(directory, (copy = []));
              copy.push(relativePath);
            }
          } else {
            if (!allowedPaths?.has(relativePath)) fail();
            if (inspectInstalledPaths) targetPath(targetRoot, relativePath);
          }
        }
        for (const [directory, known] of skillCopies) {
          const ignored = known.some((file) => file !== `${directory}/SKILL.md`)
            ? scanSkillPaths(targetRoot, directory, { known, walk: false }).ignored
            : undefined;
          for (const file of known) {
            if (ignored?.has(file)) {
              if (!retainExcludedSkillFiles) delete files[file];
            } else targetPath(targetRoot, file);
          }
        }
        if (kind === 'skill' && !hasSkillEntryPoint) fail();
        for (const trees of [record.checked_catalog_trees, record.installed_skill_trees]) {
          if (
            trees !== undefined &&
            (kind !== 'skill' ||
              !isJsonObject(trees) ||
              Object.entries(trees).some(
                ([file, tree]) =>
                  !Object.hasOwn(files, file) ||
                  !SKILL_LAYOUTS.some((layout) => file === installationPath(layout, id)) ||
                  typeof tree !== 'string' ||
                  !/^[a-f0-9]{40}$/.test(tree),
              ))
          )
            fail();
        }
      }
    }
  }
  return state as unknown as InstallState;
}

export interface SourceResourceInstallation {
  destination: InstallationDestination;
  path: string;
  ref: string | null;
  missing: boolean;
  modified: boolean;
  provenanceMatches: boolean;
  pinned?: boolean;
  tree?: string;
  checkedCatalogTree?: string;
  digest?: string;
  digestKey?: 'default' | 'applyTo' | 'paths';
}

export interface InstalledSourceResource {
  resource: CatalogResource;
  installations: SourceResourceInstallation[];
  removed: boolean;
}

function sourceCatalogName(resource: CatalogResource): string {
  return resource.catalog || 'source';
}

function sourceResourceKey(resource: CatalogResource): string {
  return `${resource.catalog || 'source'}:${resource.kind}:${resource.id}`;
}

function sourceSkillKey(resource: CatalogResource): string {
  return `${resource.catalog || 'source'}:${resource.id}`;
}

function sourceResourceRecords(state: InstallState): Map<string, SourceResourceInventoryRecord> {
  const records = new Map<string, SourceResourceInventoryRecord>();
  for (const [catalog, collections] of Object.entries(state.sources || {})) {
    for (const kind of ['skill', 'agent', 'instruction']) {
      const collection = collections[`${kind}s`] || {};
      for (const [id, record] of Object.entries(collection)) {
        records.set(`${catalog}:${kind}:${id}`, record);
      }
    }
  }
  return records;
}

function sourceSkillRecords(state: InstallState): Map<string, SourceResourceInventoryRecord> {
  return new Map(
    [...sourceResourceRecords(state)]
      .filter(([key]) => key.split(':')[1] === 'skill')
      .map(([key, record]) => {
        const [, , id] = key.split(':');
        return [`${key.split(':')[0]}:${id}`, record];
      }),
  );
}

function sourceResourceRecord(
  state: InstallState,
  catalog: string,
  kind: string,
  id: string,
): SourceResourceInventoryRecord | undefined {
  return sourceResourceRecords(state).get(`${catalog}:${kind}:${id}`);
}

function sourceSkillRecord(
  state: InstallState,
  catalog: string,
  id: string,
): SourceResourceInventoryRecord | undefined {
  return sourceResourceRecord(state, catalog, 'skill', id);
}

function inventorySourceNames(state: InstallState): string[] {
  return [...new Set([...sourceResourceRecords(state).keys()].map((key) => key.split(':')[0]))];
}

function sameSourceRecord(record: SourceResourceInventoryRecord, resource: CatalogResource): boolean {
  return record.source_repository === resource.source_repository && record.source_path === resource.source_path;
}

function removeSourceResourceRecord(state: InstallState, resource: CatalogResource): boolean {
  const catalog = sourceCatalogName(resource);
  const collectionName = `${resource.kind}s`;
  const collection = state.sources?.[catalog]?.[collectionName];
  if (!collection?.[resource.id] || !sameSourceRecord(collection[resource.id], resource)) return false;
  delete collection[resource.id];
  if (Object.keys(collection).length === 0) delete state.sources[catalog][collectionName];
  if (state.sources?.[catalog] && Object.keys(state.sources[catalog]).length === 0) delete state.sources[catalog];
  return true;
}

function removeSourceSkillRecord(state: InstallState, resource: CatalogResource): boolean {
  return removeSourceResourceRecord(state, resource);
}

function matchesSourceRepository(value: unknown, repository: string): boolean {
  if (typeof value !== 'string') return false;
  if (value === repository) {
    return true;
  }
  try {
    const url = new URL(value);
    const pathname = url.pathname.replace(/\/+$/, '').replace(/\.git$/i, '');
    return url.hostname.toLowerCase() === 'github.com' && pathname.toLowerCase() === `/${repository}`.toLowerCase();
  } catch {
    return false;
  }
}
function readInstalledSourceResources(
  target: string,
  sourceResources: CatalogResource[],
  { catalog, kind }: { catalog?: string; kind?: string } = {},
): InstalledSourceResource[] {
  const targetRoot = fs.realpathSync(target);
  const state = readInstallState(targetRoot);
  const records = sourceResourceRecords(state);
  const candidates = new Map<string, CatalogResource>(
    sourceResources
      .filter((resource) => (!catalog || sourceCatalogName(resource) === catalog) && (!kind || resource.kind === kind))
      .map((resource) => [sourceResourceKey(resource), resource] as [string, CatalogResource]),
  );
  for (const [key, record] of records) {
    if (catalog && key.split(':')[0] !== catalog) continue;
    const [, resourceKind, id] = key.split(':');
    if (kind && resourceKind !== kind) continue;
    const current = candidates.get(key);
    if (
      !current ||
      current.source_repository !== record.source_repository ||
      current.source_path !== record.source_path
    ) {
      const catalogName = key.split(':')[0];
      candidates.set(key, {
        id,
        kind: resourceKind as CatalogResource['kind'],
        catalog: catalogName,
        ...record,
        source_ref: null,
        removed: true,
      });
    }
  }
  const installed: InstalledSourceResource[] = [];
  for (const [key, resource] of candidates) {
    const record = records.get(key);
    if (!record || resource.kind === 'skill') continue;
    const installations: SourceResourceInstallation[] = [];
    for (const [relativePath, expected] of Object.entries(record.files || {})) {
      const layout = FILE_LAYOUTS[resource.kind].find(
        (entry) => installationPath(entry, resource.id) === relativePath,
      )!;
      let current;
      try {
        current = installedFingerprint(targetRoot, relativePath);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      installations.push({
        destination: layout.id,
        path: relativePath,
        ref: record.source_ref || null,
        digest: expected.sha256,
        digestKey: layout.instructionScope ?? 'default',
        missing: !current,
        modified: Boolean(current && !sameFingerprint(current, expected)),
        provenanceMatches: true,
      });
    }
    if (installations.length) installed.push({ resource, installations, removed: Boolean(resource.removed) });
  }
  return installed;
}

function setSourceResourceRecord(
  state: InstallState,
  resource: CatalogResource,
  files: Record<string, FileFingerprint>,
): void {
  const collectionName = `${resource.kind}s`;
  state.sources ||= {};
  state.sources[sourceCatalogName(resource)] ||= {};
  state.sources[sourceCatalogName(resource)][collectionName] ||= {};
  state.sources[sourceCatalogName(resource)][collectionName][resource.id] = {
    source_repository: resource.source_repository!,
    source_path: resource.source_path!,
    source_ref: resource.source_ref!,
    ...(resource.apply_to ? { apply_to: resource.apply_to } : {}),
    license_status: resource.license_status,
    files,
  };
}
function readInstalledSourceSkills(
  target: string,
  sourceResources: CatalogResource[],
  { catalog }: { catalog?: string } = {},
): InstalledSourceResource[] {
  const targetRoot = fs.realpathSync(target);
  const state: InstallState = readInstallState(targetRoot);
  const records = Object.fromEntries(
    [...sourceSkillRecords(state)].filter(([key]) => !catalog || key.startsWith(`${catalog}:`)),
  );
  const candidates = new Map<string, CatalogResource>(
    sourceResources
      .filter((resource) => resource.kind === 'skill' && (!catalog || sourceCatalogName(resource) === catalog))
      .map((resource) => [sourceSkillKey(resource), resource]),
  );
  for (const [key, record] of Object.entries(records)) {
    const current = candidates.get(key);
    if (
      !current ||
      current.source_repository !== record.source_repository ||
      current.source_path !== record.source_path
    ) {
      const [catalog, id] = key.split(':');
      candidates.set(key, {
        id,
        kind: 'skill',
        catalog,
        ...record,
        source_ref: null,
        removed: true,
      });
    }
  }
  const installed: InstalledSourceResource[] = [];
  for (const [key, resource] of candidates) {
    const record = records[key];
    if (!record) continue;
    const installations: SourceResourceInstallation[] = [];
    for (const layout of SKILL_LAYOUTS) {
      const directoryPrefix = `${layout.directory}/${resource.id}/`;
      const trackedFiles = Object.entries(record.files).filter(([filePath]) => filePath.startsWith(directoryPrefix));
      if (!trackedFiles.length) continue;
      const relativePath = installationPath(layout, resource.id);
      const skillFile = targetPath(targetRoot, relativePath);
      const expected = record.files[relativePath];
      let stat;
      try {
        stat = fs.lstatSync(skillFile);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          installations.push({
            destination: layout.id,
            path: relativePath,
            ref: null,
            missing: true,
            modified: false,
            provenanceMatches: false,
          });
          continue;
        }
        throw error;
      }
      if (!stat.isFile() || stat.isSymbolicLink()) {
        throw new CatalogError(`Installed source skill is not a regular file: ${relativePath}`);
      }
      let metadata;
      try {
        metadata = parseFrontmatter(readUtf8(skillFile, 'Installed source skill'), skillFile).get('metadata');
      } catch (error) {
        if (!expected || !(error instanceof CatalogError)) throw error;
      }
      const { matches: provenanceMatches, ref, pin, tree } = skillProvenance(metadata, resource);
      let missing = false;
      let modified = Boolean(expected && !provenanceMatches);
      for (const [trackedPath, expectedFingerprint] of trackedFiles) {
        let current;
        try {
          current = installedFingerprint(targetRoot, trackedPath);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
        if (!current) missing = true;
        else if (!sameFingerprint(current, expectedFingerprint)) modified = true;
      }
      installations.push({
        destination: layout.id,
        path: relativePath,
        ref: pin || tree || ref,
        pinned: Boolean(pin),
        tree,
        checkedCatalogTree: record.checked_catalog_trees?.[relativePath],
        missing,
        modified,
        provenanceMatches,
      });
    }
    if (installations.length) {
      installed.push({
        resource,
        installations,
        removed: Boolean(resource.removed),
      });
    }
  }
  return installed;
}

export function installedSkillFiles(targetRoot: string, relativeDirectory: string): Map<string, fs.Stats> {
  const files = new Map<string, fs.Stats>();
  const { entries } = scanSkillPaths(targetRoot, relativeDirectory);
  for (const [relative, entry] of entries) {
    if (entry.isDirectory() || isHiddenSkillPath(relative.slice(relativeDirectory.length + 1))) continue;
    if (entry.isSymbolicLink())
      throw new CatalogError(`Refusing to inventory symbolic link in source skill: ${relative}`);
    const stat = fs.lstatSync(targetPath(targetRoot, relative));
    if (!entry.isFile() || !stat.isFile())
      throw new CatalogError(`Refusing to inventory non-regular source skill file: ${relative}`);
    files.set(relative, stat);
  }
  if (!files.has(`${relativeDirectory}/SKILL.md`))
    throw new CatalogError(`Installed source skill entry point disappeared: ${relativeDirectory}/SKILL.md`);
  return files;
}
function skillProvenance(metadata: unknown, resource: CatalogResource) {
  const values = metadata instanceof Map ? metadata : undefined;
  const pin = values?.get('github-pinned');
  const ref = values?.get('github-ref');
  const tree = values?.get('github-tree-sha');
  return {
    matches: Boolean(
      values &&
      matchesSourceRepository(values.get('github-repo'), resource.source_repository!) &&
      values.get('github-path') === resource.source_path,
    ),
    pin: typeof pin === 'string' && pin ? pin : undefined,
    ref: typeof ref === 'string' && ref ? ref : null,
    tree: typeof tree === 'string' && /^[a-f0-9]{40}$/i.test(tree) ? tree : undefined,
  };
}

export function verifiedInstalledSkillTree(
  resource: CatalogResource,
  targetRoot: string,
  relativePath: string,
  followsUpstream: boolean,
): string | undefined {
  const skillFile = targetPath(targetRoot, relativePath);
  let verified = false;
  let installedTree: string | undefined;
  try {
    if (fs.lstatSync(skillFile).isFile()) {
      const metadata = parseFrontmatter(readUtf8(skillFile, 'Installed source skill'), skillFile).get('metadata');
      const { matches, pin, ref, tree } = skillProvenance(metadata, resource);
      verified =
        matches &&
        (followsUpstream ? !pin && Boolean(tree) : (pin || ref)?.toLowerCase() === resource.source_ref!.toLowerCase());
      installedTree = tree?.toLowerCase();
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  if (!verified) {
    throw new CatalogError(
      followsUpstream
        ? `GitHub CLI reported a successful update for ${resource.id}, but no provenance-matched unpinned skill with a tree SHA was found at ${relativePath}.`
        : `GitHub CLI reported a successful installation for ${resource.id}, but no provenance-matched skill at the requested commit was found at ${relativePath}.`,
    );
  }

  return installedTree;
}

function recordSourceInstallation(
  resource: CatalogResource,
  target: string,
  relativePath: string,
  {
    followsUpstream = false,
    beforeFingerprint,
  }: {
    followsUpstream?: boolean;
    beforeFingerprint?: (files: ReadonlyMap<string, fs.Stats>, installedTree: string | undefined) => void;
  } = {},
): void {
  const targetRoot = fs.realpathSync(target);
  const installedTree = verifiedInstalledSkillTree(resource, targetRoot, relativePath, followsUpstream);
  const state = readInstallState(targetRoot, { retainExcludedSkillFiles: true });
  const previous = sourceSkillRecord(state, sourceCatalogName(resource), resource.id);
  const files = previous && sameSourceRecord(previous, resource) ? { ...previous.files } : {};
  const skillDirectory = path.posix.dirname(relativePath);
  const destinationPrefix = `${skillDirectory}/`;
  const checkedTrees = previous && sameSourceRecord(previous, resource) ? { ...previous.checked_catalog_trees } : {};
  const installedTrees = previous && sameSourceRecord(previous, resource) ? { ...previous.installed_skill_trees } : {};
  if (installedTree) installedTrees[relativePath] = installedTree;
  else delete installedTrees[relativePath];
  if (followsUpstream && resource.source_tree) checkedTrees[relativePath] = resource.source_tree;
  else delete checkedTrees[relativePath];
  for (const filePath of Object.keys(files)) if (filePath.startsWith(destinationPrefix)) delete files[filePath];
  const installedFiles = installedSkillFiles(targetRoot, skillDirectory);
  beforeFingerprint?.(installedFiles, installedTree);
  for (const filePath of [...installedFiles.keys()].sort()) {
    const fingerprint = installedFingerprint(targetRoot, filePath);
    if (!fingerprint) throw new CatalogError(`Installed source file disappeared: ${filePath}`);
    files[filePath] = fingerprint;
  }
  state.sources ||= {};
  state.sources[sourceCatalogName(resource)] ||= {};
  state.sources[sourceCatalogName(resource)].skills ||= {};
  state.sources[sourceCatalogName(resource)].skills[resource.id] = {
    source_repository: resource.source_repository!,
    source_path: resource.source_path!,
    // Native updates report a tree SHA, not a commit SHA. Keep it in the
    // installation metadata rather than recording it as a commit in the lock.
    ...(!followsUpstream ? { source_ref: resource.source_ref! } : {}),
    ...(Object.keys(checkedTrees).length ? { checked_catalog_trees: checkedTrees } : {}),
    ...(Object.keys(installedTrees).length ? { installed_skill_trees: installedTrees } : {}),
    files,
  };
  const plan = new Map<string, InstallPlanEntry>();
  addInventoryStateToPlan(plan, state);
  writeInstallPlan(plan, targetRoot, { force: true });
}

function cleanSourceSkillInventory(resource: CatalogResource, targetRoot: string, directories: string[]): void {
  if (!directories.length) return;
  const state = readInstallState(targetRoot, { retainExcludedSkillFiles: true });
  const record = sourceSkillRecord(state, sourceCatalogName(resource), resource.id);
  if (!record || !sameSourceRecord(record, resource)) return;
  let changed = false;
  for (const directory of directories) {
    const prefix = `${directory}/`;
    const known = Object.keys(record.files).filter((file) => file.startsWith(prefix));
    const { ignored } = scanSkillPaths(targetRoot, directory, { known, walk: false });
    for (const file of known) {
      if (!isHiddenSkillPath(file.slice(prefix.length)) && !ignored.has(file)) continue;
      delete record.files[file];
      changed = true;
    }
  }
  if (!changed) return;
  const plan = new Map<string, InstallPlanEntry>();
  addInventoryStateToPlan(plan, state);
  writeInstallPlan(plan, targetRoot, { force: true });
}

function sourceResourcesFromInventory(state: InstallState): CatalogResource[] {
  return [...sourceResourceRecords(state)].map(([key, record]) => {
    const [catalog, kind, id] = key.split(':');
    return {
      id,
      kind: kind as CatalogResource['kind'],
      catalog,
      source_repository: record.source_repository,
      source_path: record.source_path,
      source_ref: record.source_ref || null,
      description: `Tracked source ${kind} installation.`,
      license_status: record.license_status || 'not-declared',
      ...(record.apply_to ? { apply_to: record.apply_to, applyTo: record.apply_to } : {}),
    };
  });
}

export interface TrackedResourceRequest {
  catalog?: string;
  kind?: string;
  id?: string;
  registeredCatalogs: string[];
  includeRemovedCatalogs?: boolean;
}
function prepareTrackedResources(
  target: string,
  { catalog, kind, id, registeredCatalogs, includeRemovedCatalogs = false }: TrackedResourceRequest,
) {
  const state = readInstallState(fs.realpathSync(target));
  const records = sourceResourceRecords(state);
  const installedCatalogs = inventorySourceNames(state);
  const names = catalog
    ? [catalog]
    : installedCatalogs.filter(
        (name) =>
          (includeRemovedCatalogs || registeredCatalogs.includes(name)) &&
          [...records.keys()].some(
            (key) =>
              key.startsWith(`${name}:`) && (!id || key.split(':')[2] === id) && (!kind || key.split(':')[1] === kind),
          ),
      );
  return {
    names,
    installedCatalogs,
    resources: sourceResourcesFromInventory(state).filter(
      (resource) =>
        names.includes(resource.catalog!) && (!id || resource.id === id) && (!kind || resource.kind === kind),
    ),
  };
}

export {
  readInstallState,
  sourceResourcesFromInventory,
  prepareTrackedResources,
  sourceCatalogName,
  sourceSkillKey,
  sourceResourceKey,
  sourceResourceRecords,
  sourceResourceRecord,
  sourceSkillRecords,
  sourceSkillRecord,
  inventorySourceNames,
  removeSourceResourceRecord,
  removeSourceSkillRecord,
  readInstalledSourceSkills,
  readInstalledSourceResources,
  setSourceResourceRecord,
  recordSourceInstallation,
  cleanSourceSkillInventory,
};
