import type { spawn } from 'node:child_process';
import type { Dirent, Stats } from 'node:fs';
import fs from 'node:fs';
import path from 'node:path';

import { catalogUpdateStatus } from '../inventory/checks.js';
import type { InstalledSourceResource } from '../inventory/inventory.js';
import {
  readInstallState,
  sourceCatalogName,
  setSourceResourceRecord,
  sourceSkillKey,
  sourceSkillRecords,
  sourceSkillRecord,
  readInstalledSourceResources,
  removeSourceResourceRecord,
  readInstalledSourceSkills,
  removeSourceSkillRecord,
} from '../inventory/inventory.js';
import type { InstallState, FileFingerprint } from '../inventory/model.js';
import { LOCK_PATH } from '../inventory/model.js';
import { isHiddenSkillPath, scanSkillPaths } from '../inventory/skill-paths.js';
import { preparePinnedSourceFile, isPreparedPinnedSourceFile, withPinnedSourceFiles } from '../resources/content.js';
import type { PreparedPinnedSourceFile } from '../resources/content.js';
import { parseInstruction, renderInstruction } from '../resources/frontmatter.js';
import type { CatalogResource } from '../resources/model.js';
import { CatalogError } from '../resources/model.js';
import type { InstallationDestination } from './destinations.js';
import {
  availableInstallationDestinations,
  installationPath,
  resolveInstallationDestinations,
} from './destinations.js';
import {
  addInventoryStateToPlan,
  fileFingerprint,
  installedFingerprint,
  sameFingerprint,
  targetPath,
  writeInstallPlan,
} from './files.js';
import type { GhSkillResult, SourceSkillResource } from './gh-skill.js';
import {
  runGhSkill,
  buildSourceSkillArgs,
  formatGhDiagnostics,
  describeGhFailure,
  isGhOverwriteRequired,
  ghSkillHasUpdate,
  runGhSkillAsync,
  sourceSkillUpdateArgs,
} from './gh-skill.js';
import type { InstallationScope, PlanAction } from './model.js';
import type { InstallPlanEntry } from './plan.js';
import { finalizeSourceSkill } from './source-skill.js';

const INSTRUCTION_LAYOUTS = availableInstallationDestinations('instruction');

function catalogLabel(resource: CatalogResource): string {
  return `${resource.catalog || 'source'} catalog`;
}

interface SourceFileInstallPlan {
  target: string;
  state: InstallState;
  inventory: FileFingerprint | null;
  files: Map<string, InstallPlanEntry>;
}

interface SourceFileInstallOptions {
  scope?: InstallationScope;
  force?: boolean;
  reviewedConflicts?: ReadonlyMap<string, FileFingerprint>;
  dryRun?: boolean;
  onAction?: (action: PlanAction) => void;
  onProgress?: (message: string) => void;
}

function createSourceFileInstallPlan(target: string, dryRun: boolean): SourceFileInstallPlan {
  return {
    target,
    inventory: dryRun ? null : installedFingerprint(target, LOCK_PATH),
    state: readInstallState(target, { inspectInstalledPaths: false, retainExcludedSkillFiles: true }),
    files: new Map(),
  };
}

function publishSourceFileInstallPlan({ target, state, inventory, files }: SourceFileInstallPlan): void {
  if (!files.size) return;
  addInventoryStateToPlan(files, state);
  files.get(LOCK_PATH)!.expected = inventory;
  writeInstallPlan(files, target);
}

function installSourceFileResource(
  source: CatalogResource | PreparedPinnedSourceFile,
  target: string,
  requested: readonly InstallationDestination[] | undefined,
  options: SourceFileInstallOptions = {},
): string[] {
  const resource = isPreparedPinnedSourceFile(source) ? source.resource : source;
  if (!['agent', 'instruction'].includes(resource.kind))
    throw new CatalogError(`Unsupported source resource kind: ${resource.kind}`);
  if (!fs.existsSync(target) || !fs.statSync(target).isDirectory())
    throw new CatalogError(`Target must be an existing directory: ${target}`);
  const destinations = resolveInstallationDestinations(resource.kind, options.scope ?? 'project', requested).map(
    (layout) => installationPath(layout, resource.id),
  );
  const plan = createSourceFileInstallPlan(fs.realpathSync(target), Boolean(options.dryRun));
  stageSourceFileInstallation(source, destinations, plan, options);
  if (!options.dryRun) {
    options.onProgress?.('Updating installed files...');
    publishSourceFileInstallPlan(plan);
  }
  return destinations;
}

function stageSourceFileInstallation(
  source: CatalogResource | PreparedPinnedSourceFile,
  destinations: string[],
  { target, state, files }: SourceFileInstallPlan,
  {
    force = false,
    reviewedConflicts,
    dryRun = false,
    onAction = () => {},
    onProgress = () => {},
  }: SourceFileInstallOptions,
  prepare = preparePinnedSourceFile,
): void {
  const isPrepared = isPreparedPinnedSourceFile(source);
  const resource = isPrepared ? source.resource : source;
  assertSourceFileCanBeInstalled(resource, state);
  const previous = state.sources?.[sourceCatalogName(resource)]?.[`${resource.kind}s`]?.[resource.id];
  const sameSource =
    previous &&
    previous.source_repository === resource.source_repository &&
    previous.source_path === resource.source_path;
  if (previous && (!sameSource || previous.source_ref?.toLowerCase() !== resource.source_ref?.toLowerCase())) {
    const untouched = Object.keys(previous.files).filter((relativePath) => !destinations.includes(relativePath));
    if (untouched.length) {
      throw new CatalogError(
        `Cannot change the shared pin for ${resource.kind}:${resource.id} while leaving tracked destinations unchanged. Select all tracked destinations or use update.`,
        'SHARED_SOURCE_PIN',
        { category: 'provenance-conflict', paths: untouched },
      );
    }
  }
  let content: Buffer | undefined;
  if (!dryRun) {
    if (!isPrepared) onProgress(`Retrieving pinned ${resource.kind} ${resource.id} from GitHub...`);
    content = (isPrepared ? source : prepare(resource)).content;
  }
  const instruction =
    content && resource.kind === 'instruction'
      ? parseInstruction(content, `${resource.source_repository}:${resource.source_path}`)
      : undefined;
  const sourceFingerprint = content && !instruction ? fileFingerprint(content, false) : undefined;
  const trackedFiles = sameSource ? { ...previous.files } : {};
  for (const relativePath of destinations) {
    if (!content) {
      targetPath(target, relativePath);
    } else {
      let output = content;
      if (instruction) {
        const scopeKey = INSTRUCTION_LAYOUTS.find(
          (layout) => installationPath(layout, resource.id) === relativePath,
        )?.instructionScope;
        if (!scopeKey) throw new CatalogError(`Unsupported instruction destination: ${relativePath}`);
        output = renderInstruction(instruction, scopeKey);
      }
      const fingerprint = sourceFingerprint ?? fileFingerprint(output, false);
      const actual = installedFingerprint(target, relativePath);
      const expected = trackedFiles[relativePath];
      const approved = sameFingerprint(actual, reviewedConflicts?.get(relativePath) ?? null);
      if (expected && actual && !sameFingerprint(actual, expected) && !force && !approved) {
        throw new CatalogError(
          `Refusing to overwrite locally modified source file ${relativePath}; pass --force.`,
          'LOCAL_CONFLICT',
          { category: 'tracked-modification', paths: [relativePath], recoverable: true },
        );
      }
      const unchanged = actual && sameFingerprint(actual, fingerprint);
      if (!expected && actual && !unchanged && !force && !approved) {
        throw new CatalogError(`Refusing to overwrite existing file ${relativePath}; pass --force.`, 'LOCAL_CONFLICT', {
          category: 'untracked-destination',
          paths: [relativePath],
          recoverable: true,
        });
      }
      files.set(relativePath, { content: output, executable: false, fingerprint, expected: actual });
      trackedFiles[relativePath] = unchanged ? actual : fingerprint;
    }
    onAction({
      action: 'install',
      path: relativePath,
      resource: { catalog: sourceCatalogName(resource), kind: resource.kind, id: resource.id },
    });
  }
  if (content) {
    setSourceResourceRecord(
      state,
      instruction ? { ...resource, apply_to: instruction.applyTo } : resource,
      trackedFiles,
    );
  }
}

function assertSourceFileCanBeInstalled(resource: CatalogResource, state: InstallState): void {
  for (const [catalog, collections] of Object.entries(state.sources || {})) {
    if (catalog !== sourceCatalogName(resource) && collections[`${resource.kind}s`]?.[resource.id]) {
      throw new CatalogError(
        `${resource.kind}:${resource.id} is already tracked from another source catalog.`,
        'LOCAL_CONFLICT',
        {
          category: 'provenance-conflict',
          paths: [],
          recoverable: false,
        },
      );
    }
  }
}

function assertSourceSkillCanBeInstalled(resource: CatalogResource, target: string): void {
  const state = readInstallState(target, { inspectInstalledPaths: false });
  const key = sourceSkillKey(resource);
  const anotherSource = [...sourceSkillRecords(state).keys()].some(
    (installedKey) => installedKey !== key && installedKey.endsWith(`:${resource.id}`),
  );
  if (anotherSource) {
    throw new CatalogError(
      `Skill ID '${resource.id}' is already tracked from another catalog in this target; remove it before installing from ${catalogLabel(resource)}.`,
      'LOCAL_CONFLICT',
      { category: 'provenance-conflict', paths: [], recoverable: false },
    );
  }
}

function assertSourceResourceCanBeInstalled(resource: CatalogResource, target: string): void {
  if (resource.kind === 'skill') assertSourceSkillCanBeInstalled(resource, target);
  else assertSourceFileCanBeInstalled(resource, readInstallState(target));
}

function validateSourceUpdates(
  installed: InstalledSourceResource[],
  {
    force = false,
    target,
    scope = 'project',
    reviewedConflicts,
  }: Pick<SourceFileInstallOptions, 'force' | 'scope' | 'reviewedConflicts'> & { target?: string } = {},
): void {
  const targetRoot = target ? fs.realpathSync(target) : undefined;
  const state = targetRoot ? readInstallState(targetRoot) : undefined;
  for (const { resource, installations, removed } of installed) {
    if (removed) {
      throw new CatalogError(
        `${catalogLabel(resource)} ${resource.kind} ${resource.id} was removed from the catalog. Use uninstall to remove it explicitly.`,
      );
    }
    if (reviewedConflicts && targetRoot && state) {
      validateReviewedUpdate(resource, installations, targetRoot, state, scope, reviewedConflicts);
      continue;
    }
    const modified = installations.filter((installation) => installation.modified);
    if (modified.length && !force) {
      throw new CatalogError(
        `Refusing to overwrite locally modified ${catalogLabel(resource)} ${resource.kind} files: ${modified.map((entry) => entry.path).join(', ')}. Review them and pass --force.`,
        'LOCAL_CONFLICT',
        {
          category: 'tracked-modification',
          paths: modified.map((entry) => entry.path),
          recoverable: true,
        },
      );
    }
    if (force || !targetRoot || !state) continue;
    if (resource.kind !== 'skill') {
      const destinations = availableInstallationDestinations(resource.kind, scope).map((layout) =>
        installationPath(layout, resource.id),
      );
      const managedPaths = new Set(
        Object.keys(state.sources?.[sourceCatalogName(resource)]?.[`${resource.kind}s`]?.[resource.id]?.files || {}),
      );
      const conflicts = destinations.filter(
        (relativePath) => !managedPaths.has(relativePath) && installedFingerprint(targetRoot, relativePath),
      );
      if (conflicts.length) {
        throw new CatalogError(
          `Refusing to overwrite existing local ${resource.kind} files: ${conflicts.join(', ')}. Review them and pass --force.`,
          'LOCAL_CONFLICT',
          { category: 'untracked-destination', paths: conflicts, recoverable: true },
        );
      }
      continue;
    }
    const record = sourceSkillRecord(state, sourceCatalogName(resource), resource.id);
    const managedPaths = new Set(Object.keys(record?.files || {}));

    for (const installation of installations) {
      const directory = path.posix.dirname(installation.path);
      const absolute = targetPath(targetRoot, directory);
      const untrackedPaths = fs.existsSync(absolute) ? untrackedSkillPaths(targetRoot, directory, managedPaths) : [];
      if (untrackedPaths.length) {
        throw new CatalogError(
          `Refusing to overwrite ${catalogLabel(resource)} skill ${resource.id} with untracked local files in ${directory}; review them and pass --force.`,
          'LOCAL_CONFLICT',
          { category: 'untracked-skill-content', paths: untrackedPaths, recoverable: true },
        );
      }
    }
  }
}

class ReviewedUpdateConflict extends CatalogError {
  constructor(
    readonly conflicts: ReadonlyMap<string, FileFingerprint>,
    message = 'The update is blocked by local files. Review the listed paths before retrying.',
  ) {
    super(message, 'LOCAL_CONFLICT', {
      category: 'reviewed-paths',
      paths: [...conflicts.keys()].sort(),
      recoverable: true,
    });
  }
}

function validateReviewedUpdate(
  resource: CatalogResource,
  installations: InstalledSourceResource['installations'],
  target: string,
  state: InstallState,
  scope: InstallationScope,
  reviewed: ReadonlyMap<string, FileFingerprint>,
): void {
  const record = state.sources[sourceCatalogName(resource)]?.[`${resource.kind}s`]?.[resource.id];
  if (!record) throw new CatalogError('The installation has changed. Review the action again.', 'STALE_SOURCE');
  const skill = resource.kind === 'skill';
  const directories = skill ? installations.map(({ path: file }) => `${path.posix.dirname(file)}/`) : [];
  const paths = new Set(
    skill
      ? Object.keys(record.files).filter((file) => directories.some((directory) => file.startsWith(directory)))
      : availableInstallationDestinations(resource.kind, scope).map((layout) => installationPath(layout, resource.id)),
  );
  for (const collections of Object.values(state.sources)) {
    for (const records of Object.values(collections)) {
      for (const other of Object.values(records)) {
        if (other === record) continue;
        const overlaps = Object.keys(other.files).some(
          (file) => paths.has(file) || directories.some((directory) => file.startsWith(directory)),
        );
        if (overlaps) {
          throw new CatalogError(
            'Another resource owns files in these destinations. Nothing was overwritten.',
            'LOCAL_CONFLICT',
            { category: 'provenance-conflict' },
          );
        }
      }
    }
  }
  if (skill) {
    for (const entry of installations) {
      if (!entry.provenanceMatches && installedFingerprint(target, entry.path)) {
        throw new CatalogError(
          `Refusing to overwrite a skill with mismatched provenance: ${entry.path}`,
          'LOCAL_CONFLICT',
          { category: 'provenance-conflict', paths: [entry.path] },
        );
      }
      const directory = path.posix.dirname(entry.path);
      if (fs.existsSync(targetPath(target, directory))) {
        for (const file of untrackedSkillPaths(target, directory, paths)) paths.add(file);
      }
    }
  }
  const conflicts = new Map<string, FileFingerprint>();
  for (const file of paths) {
    const actual = installedFingerprint(target, file);
    if (!actual || sameFingerprint(actual, record.files[file] ?? null)) continue;
    const approval = reviewed.get(file);
    if (approval && !sameFingerprint(actual, approval)) {
      throw new CatalogError(`The reviewed file changed: ${file}. Review the update again.`, 'STALE_SOURCE');
    }
    if (!approval) conflicts.set(file, actual);
  }
  if (conflicts.size) throw new ReviewedUpdateConflict(conflicts);
}

function updateSourceFileResources(
  installed: InstalledSourceResource[],
  target: string,
  options: SourceFileInstallOptions & { preparedSourceFile?: PreparedPinnedSourceFile },
): string[] {
  const messages: string[] = [];
  let plan: SourceFileInstallPlan | undefined;
  withPinnedSourceFiles((prepare) => {
    for (const { resource, installations } of installed) {
      const stale = installations.filter(
        (item) => item.missing || item.modified || item.ref?.toLowerCase() !== resource.source_ref?.toLowerCase(),
      );
      if (!stale.length) continue;
      plan ??= createSourceFileInstallPlan(target, Boolean(options.dryRun));
      stageSourceFileInstallation(
        options.preparedSourceFile ?? resource,
        stale.map((item) => item.path),
        plan,
        options,
        prepare,
      );
      messages.push(
        `${options.dryRun ? 'Would update' : 'Updated'} ${catalogLabel(resource)} ${resource.kind}: ${resource.id}`,
      );
    }
  });
  if (plan && !options.dryRun) {
    options.onProgress?.('Updating installed files...');
    publishSourceFileInstallPlan(plan);
  }
  return messages;
}

interface SourceUpdateOptions extends SourceFileInstallOptions {
  availableSkillsOnly?: boolean;
  preparedSourceFile?: PreparedPinnedSourceFile;
  ref?: string;
  ghForce?: boolean;
  ghForceAgent?: string;
  nonInteractive?: boolean;
  spawnProcess?: typeof spawn;
}

function* sourceUpdates(
  installed: InstalledSourceResource[],
  targetRoot: string,
  {
    dryRun = false,
    force = false,
    availableSkillsOnly = false,
    reviewedConflicts = availableSkillsOnly ? new Map() : undefined,
    ghForce = false,
    ghForceAgent,
    ref,
    onAction = () => {},
    onProgress = () => {},
    scope = 'project',
    preparedSourceFile,
  }: SourceUpdateOptions,
): Generator<string[], string[], number | GhSkillResult> {
  onProgress('Validating installed resource and local file state...');
  if (ghForce && !ghForceAgent) {
    throw new CatalogError('A GitHub force retry must identify the failed agent.', 'INVALID_ARGUMENT');
  }
  validateSourceUpdates(installed, { force, target: targetRoot, scope, reviewedConflicts });
  const messages = updateSourceFileResources(
    installed.filter(({ resource }) => resource.kind !== 'skill'),
    targetRoot,
    {
      dryRun,
      force,
      reviewedConflicts,
      onAction,
      onProgress,
      preparedSourceFile,
    },
  );
  const skills = installed.filter(({ resource }) => resource.kind === 'skill');
  const replacingRevision = Boolean(ref);
  let skillsUpdated = false;
  for (const { installations } of skills) {
    for (const installation of installations) targetPath(targetRoot, installation.path);
  }
  for (const { resource, installations } of skills) {
    const requested = replacingRevision
      ? installations.filter(
          (entry) => entry.missing || entry.modified || entry.ref?.toLowerCase() !== resource.source_ref!.toLowerCase(),
        )
      : dryRun && !availableSkillsOnly
        ? installations.filter(
            (entry) => force || entry.missing || catalogUpdateStatus(resource, entry) === 'available',
          )
        : installations;
    const completed: InstallationDestination[] = [];
    const unchanged: typeof installations = [];
    for (const installation of requested) {
      const { destination, path: skillPath } = installation;
      const directory = path.join(targetRoot, path.posix.dirname(path.posix.dirname(skillPath)));
      const checkedDestination = (reviewed: ReadonlyMap<string, FileFingerprint>) => {
        const current = readInstalledSourceSkills(targetRoot, [resource], { catalog: resource.catalog })
          .find((entry) => entry.resource.id === resource.id)
          ?.installations.find(({ path: file }) => file === skillPath);
        if (!current) throw new CatalogError('The tracked skill is no longer available.', 'STALE_SOURCE');
        validateReviewedUpdate(resource, [current], targetRoot, readInstallState(targetRoot), scope, reviewed);
        if (
          availableSkillsOnly &&
          (current.missing || current.modified || !current.provenanceMatches || current.ref !== installation.ref)
        ) {
          throw new CatalogError(
            `Skill changed during the update: ${skillPath}. Review it before retrying.`,
            'STALE_SOURCE',
          );
        }
      };
      let approvedDirectory = false;
      if (!replacingRevision && !installation.provenanceMatches) {
        throw new CatalogError(
          `Cannot update ${resource.id} at ${skillPath}: GitHub CLI needs an installed SKILL.md with matching source metadata. Reinstall the skill or replace it with an explicit revision.`,
          'STALE_SOURCE',
        );
      }
      if (reviewedConflicts) {
        // A previous GitHub CLI call may have yielded while another program changed this copy.
        if (completed.length || (availableSkillsOnly && messages.length)) {
          try {
            checkedDestination(reviewedConflicts);
          } catch (error) {
            if (!(error instanceof CatalogError)) throw error;
            const previous = availableSkillsOnly ? [...messages, ...completed] : completed;
            const message = `${error.message} Already updated: ${previous.join(', ')}. Those updates remain in place.`;
            if (error instanceof ReviewedUpdateConflict) throw new ReviewedUpdateConflict(error.conflicts, message);
            throw new CatalogError(message, 'LOCAL_CONFLICT', { category: error.category, paths: error.paths });
          }
        }
        const skillDirectory = path.posix.dirname(skillPath);
        const prefix = `${skillDirectory}/`;
        if ([...reviewedConflicts.keys()].some((file) => file.startsWith(prefix))) {
          const state = readInstallState(targetRoot);
          const record = sourceSkillRecord(state, sourceCatalogName(resource), resource.id);
          const tracked = new Set(Object.keys(record?.files ?? {}));
          const eligible = new Set(untrackedSkillPaths(targetRoot, skillDirectory, tracked));
          for (const [file, approved] of reviewedConflicts) {
            if (
              file.startsWith(prefix) &&
              (tracked.has(file) || eligible.has(file)) &&
              sameFingerprint(installedFingerprint(targetRoot, file), approved)
            ) {
              approvedDirectory = true;
              break;
            }
          }
        }
      }
      const overwrite = force || approvedDirectory;
      const args = replacingRevision
        ? buildSourceSkillArgs('install', resource as SourceSkillResource, directory, {
            scope,
            force: overwrite || (ghForce && destination === ghForceAgent),
          })
        : sourceSkillUpdateArgs(resource.id, directory, {
            pinned: installation.pinned,
            force: overwrite || installation.missing,
          });
      onProgress(`Invoking GitHub CLI to update ${resource.id} for ${destination}...`);
      let result: number | GhSkillResult;
      try {
        if (dryRun) {
          onAction({
            action: replacingRevision ? 'delegate_install' : 'delegate_update',
            path: skillPath,
            resource: { catalog: sourceCatalogName(resource), kind: 'skill', id: resource.id },
            command: { program: 'gh', args },
          });
          completed.push(destination);
          continue;
        }
        result = yield args;
      } catch (error) {
        const code =
          typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
            ? error.code
            : undefined;
        if (code !== 'GH_SPAWN_FAILED' && code !== 'GH_TIMEOUT') throw error;
        const partial = [...messages, ...(completed.length ? [`Updated destinations: ${completed.join(', ')}`] : [])];
        const cause =
          code === 'GH_SPAWN_FAILED'
            ? 'Could not start GitHub CLI. Check that gh is installed and available on PATH.'
            : 'GitHub CLI timed out. Check network connectivity and retry.';
        const userMessage = `Could not update ${catalogLabel(resource)} skill ${resource.id} for ${destination}. ${cause}${partial.length ? ` Already updated: ${partial.join('; ')}. Those updates remain in place.` : ' No destinations were confirmed updated before this failure.'}`;
        throw new CatalogError(userMessage, code, { category: 'github-cli', userMessage });
      }
      const status = typeof result === 'number' ? result : result.status;
      if (status !== 0) {
        const diagnostic = typeof result === 'number' ? '' : formatGhDiagnostics(result);
        const ghForceRequired = replacingRevision && isGhOverwriteRequired(diagnostic);
        const cause = ghForceRequired
          ? 'GitHub CLI says this skill is already installed and requires --force to overwrite it.'
          : describeGhFailure(diagnostic);
        const priorUpdates = [
          ...messages,
          ...(completed.length ? [`Updated destinations: ${completed.join(', ')}`] : []),
        ];
        const partial = priorUpdates.length
          ? ` Already updated: ${priorUpdates.join('; ')}. Those updates remain in place.`
          : ' No destinations were confirmed updated before this failure.';
        const userMessage = `Could not update ${catalogLabel(resource)} skill ${resource.id} for ${destination}: gh exited with status ${status}. ${cause}${partial}`;
        throw new CatalogError(
          `${userMessage}${diagnostic ? ` gh diagnostic: ${diagnostic}` : ''}`,
          ghForceRequired ? 'GH_FORCE_REQUIRED' : 'GH_UPDATE_FAILED',
          {
            category: ghForceRequired ? 'github-force-required' : 'github-cli',
            recoverable: ghForceRequired,
            ...(ghForceRequired ? { agent: destination } : {}),
            userMessage,
            technicalDetail: diagnostic || undefined,
          },
        );
      }
      if (!replacingRevision) {
        if (typeof result === 'number') throw new CatalogError('GitHub CLI did not return skill update diagnostics.');
        const updated = result.stdout
          ?.toString()
          .split(/\r?\n/)
          .some((line) => line === `Updated ${resource.id}`);
        if (!updated) {
          if (ghSkillHasUpdate(result))
            throw new CatalogError(`GitHub CLI did not confirm the update for ${resource.id}.`, 'GH_UPDATE_FAILED');
          unchanged.push(installation);
          continue;
        }
      }
      yield* finalizeSourceSkill(resource as SourceSkillResource, targetRoot, skillPath, !replacingRevision);
      completed.push(destination);
    }
    if (!dryRun) {
      for (const installation of unchanged) {
        try {
          yield* finalizeSourceSkill(
            {
              ...resource,
              source_ref: installation.pinned ? installation.ref! : resource.source_ref!,
            } as SourceSkillResource,
            targetRoot,
            installation.path,
            !installation.pinned,
            true,
          );
        } catch (error) {
          if (!(error instanceof CatalogError)) throw error;
          messages.push(
            `Warning: Could not repair the skill lock for ${installation.path}. Back up local edits and reinstall if needed. ${error.message}`,
          );
        }
      }
    }
    if (completed.length) {
      messages.push(`${dryRun ? 'Would update' : 'Updated'} ${catalogLabel(resource)} skill: ${resource.id}`);
      skillsUpdated = true;
    }
  }
  if (!skillsUpdated && skills.length)
    messages.push(availableSkillsOnly ? 'No skill updates available.' : 'No source skill updates available.');
  onProgress('Resource update complete.');
  return messages;
}

function updateSourceResources(
  installed: InstalledSourceResource[],
  target: string,
  options: SourceUpdateOptions = {},
  invokeGhSkill: (args: string[], cwd: string) => number | GhSkillResult = (args, cwd) =>
    runGhSkill(args, cwd, undefined, {
      nonInteractive: true,
      captureOutput: true,
    }),
): string[] {
  const targetRoot = fs.realpathSync(target);
  const updates = sourceUpdates(installed, targetRoot, options);
  let step = updates.next();
  while (true) {
    if (step.done) return step.value;
    let result: number | GhSkillResult;
    try {
      result = invokeGhSkill(step.value, targetRoot);
    } catch (error) {
      step = updates.throw(error);
      continue;
    }
    step = updates.next(result);
  }
}

async function updateSourceResourcesAsync(
  installed: InstalledSourceResource[],
  target: string,
  options: SourceUpdateOptions = {},
): Promise<string[]> {
  const transportOptions = { ...options, nonInteractive: true };
  const targetRoot = fs.realpathSync(target);
  const updates = sourceUpdates(installed, targetRoot, transportOptions);
  let step = updates.next();
  while (true) {
    if (step.done) return step.value;
    let result: number | GhSkillResult;
    try {
      result = await runGhSkillAsync(step.value, targetRoot, transportOptions);
    } catch (error) {
      step = updates.throw(error);
      continue;
    }
    step = updates.next(result);
  }
}

function uninstallSourceFileResource(
  resource: CatalogResource,
  target: string,
  {
    dryRun = false,
    force = false,
    onAction = () => {},
  }: {
    dryRun?: boolean;
    force?: boolean;
    onAction?: (action: PlanAction) => void;
  } = {},
): string[] {
  const targetRoot = fs.realpathSync(target);
  const installed = readInstalledSourceResources(targetRoot, [resource], {
    catalog: sourceCatalogName(resource),
    kind: resource.kind,
  }).find(({ resource: current }) => current.id === resource.id);
  if (!installed)
    throw new CatalogError(`No tracked ${catalogLabel(resource)} ${resource.kind} installation for ${resource.id}`);
  const paths = installed.installations.filter((item) => !item.missing).map((item) => item.path);
  const modified = installed.installations.filter((item) => item.modified);
  if (modified.length && !force) {
    throw new CatalogError(
      `Refusing to remove locally modified ${catalogLabel(resource)} ${resource.kind} files: ${modified.map((item) => item.path).join(', ')}. Pass --force.`,
      'LOCAL_CONFLICT',
      {
        category: 'tracked-modification',
        paths: modified.map((item) => item.path),
        recoverable: true,
      },
    );
  }
  const state = readInstallState(targetRoot, { retainExcludedSkillFiles: true });
  if (dryRun) {
    for (const relativePath of paths)
      onAction({
        action: 'remove',
        path: relativePath,
        resource: { catalog: sourceCatalogName(resource), kind: resource.kind, id: resource.id },
      });
    if (!paths.length)
      onAction({
        action: 'forget',
        path: null,
        resource: { catalog: sourceCatalogName(resource), kind: resource.kind, id: resource.id },
      });
    onAction({ action: 'overwrite', path: LOCK_PATH });
    return paths.map((relativePath) => `Would remove: ${relativePath}`);
  }
  removeSourceResourceRecord(state, resource);
  const plan = new Map<string, InstallPlanEntry>();
  addInventoryStateToPlan(plan, state);
  writeInstallPlan(plan, targetRoot, { force: true, remove: paths });
  return paths.length
    ? paths.map((relativePath) => `Removed ${catalogLabel(resource)} ${resource.kind}: ${relativePath}`)
    : [`Forgot missing ${catalogLabel(resource)} ${resource.kind}: ${resource.id}`];
}

function pruneEmptySkillDirectory(targetRoot: string, relativeDirectory: string): void {
  let absolute: string;
  try {
    absolute = targetPath(targetRoot, relativeDirectory);
  } catch (error) {
    const message =
      typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string'
        ? error.message
        : '';
    if (/symbolic link/i.test(message)) return;
    throw error;
  }
  let stat: Stats;
  try {
    stat = fs.lstatSync(absolute);
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
        ? error.code
        : undefined;
    if (code === 'ENOENT') return;
    throw error;
  }
  if (!stat.isDirectory() || stat.isSymbolicLink()) return;
  if (fs.readdirSync(absolute).length === 0) fs.rmdirSync(absolute);
}

function untrackedSkillPaths(targetRoot: string, relativeDirectory: string, managedPaths: Set<string>): string[] {
  const paths: string[] = [];
  for (const [file, entry] of scanSkillPaths(targetRoot, relativeDirectory).entries) {
    if (!entry.isDirectory() && !isHiddenSkillPath(file.slice(relativeDirectory.length + 1)) && !managedPaths.has(file))
      paths.push(file);
  }
  return paths;
}

function hasUntrackedSkillContent(
  targetRoot: string,
  relativeDirectory: string,
  managedPaths: ReadonlyMap<string, FileFingerprint>,
  managedDirectories: ReadonlySet<string>,
): boolean {
  const absolute = targetPath(targetRoot, relativeDirectory);
  const entries: Dirent[] = fs.readdirSync(absolute, { withFileTypes: true });
  for (const entry of entries) {
    const relative = path.posix.join(relativeDirectory, entry.name);
    if (entry.isSymbolicLink()) return true;
    if (entry.isDirectory()) {
      if (
        !managedDirectories.has(relative) ||
        hasUntrackedSkillContent(targetRoot, relative, managedPaths, managedDirectories)
      )
        return true;
    } else if (!managedPaths.has(relative)) return true;
  }
  return false;
}

function uninstallSourceResource(
  resource: CatalogResource,
  target: string,
  {
    dryRun = false,
    force = false,
    onAction = () => {},
  }: { dryRun?: boolean; force?: boolean; onAction?: (action: PlanAction) => void } = {},
): string[] {
  if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) {
    throw new CatalogError(`Target must be an existing directory: ${target}`);
  }
  if (resource.kind !== 'skill') return uninstallSourceFileResource(resource, target, { dryRun, force, onAction });
  const targetRoot = fs.realpathSync(target);
  const key = sourceSkillKey(resource);
  const installed = readInstalledSourceSkills(targetRoot, [resource]).find(
    ({ resource: installedResource }) => sourceSkillKey(installedResource) === key,
  );
  if (!installed) {
    throw new CatalogError(`No tracked ${catalogLabel(resource)} skill installation for ${resource.id}`);
  }

  const mismatched = installed.installations.filter((entry) => !entry.missing && !entry.provenanceMatches);
  if (mismatched.length) {
    throw new CatalogError(
      `Refusing to remove ${catalogLabel(resource)} skill files with mismatched provenance: ${mismatched.map((entry) => entry.path).join(', ')}`,
    );
  }
  const state = readInstallState(targetRoot, { retainExcludedSkillFiles: true });
  const record = sourceSkillRecord(state, sourceCatalogName(resource), resource.id);
  if (
    !record ||
    record.source_repository !== resource.source_repository ||
    record.source_path !== resource.source_path
  ) {
    throw new CatalogError(`No tracked ${catalogLabel(resource)} skill installation for ${resource.id}`);
  }
  const skillDirectories = installed.installations.map(({ path: relativePath }) => path.posix.dirname(relativePath));
  const removedDirectories = new Set<string>();
  const expectedRemovals = new Map<string, FileFingerprint>();
  const modified: string[] = [];
  for (const directory of skillDirectories) {
    const prefix = `${directory}/`;
    const known = Object.keys(record.files).filter((file) => file.startsWith(prefix));
    const verified = record.verified_skill_copies?.includes(`${directory}/SKILL.md`);
    const ignored = verified ? undefined : scanSkillPaths(targetRoot, directory, { known, walk: false }).ignored;
    for (const file of known) {
      if (!verified && (isHiddenSkillPath(file.slice(prefix.length)) || ignored?.has(file))) continue;
      const actual = installedFingerprint(targetRoot, file);
      if (!actual) continue;
      expectedRemovals.set(file, actual);
      for (let parent = path.posix.dirname(file); parent.startsWith(prefix); parent = path.posix.dirname(parent))
        removedDirectories.add(parent);
      if (!sameFingerprint(actual, record.files[file])) modified.push(file);
    }
  }
  const paths = [...expectedRemovals.keys()];
  if (dryRun) {
    const messages: string[] = [];
    if (!paths.length) {
      messages.push(`Would forget missing ${catalogLabel(resource)} skill: ${resource.id}`);
      onAction({
        action: 'forget',
        path: null,
        resource: { catalog: sourceCatalogName(resource), kind: 'skill', id: resource.id },
      });
    }
    for (const relativePath of paths) {
      messages.push(`Would remove: ${relativePath}`);
      onAction({
        action: 'remove',
        path: relativePath,
        resource: { catalog: sourceCatalogName(resource), kind: 'skill', id: resource.id },
      });
    }
    for (const directory of skillDirectories) {
      const absolute = targetPath(targetRoot, directory);
      if (
        fs.existsSync(absolute) &&
        hasUntrackedSkillContent(targetRoot, directory, expectedRemovals, removedDirectories)
      ) {
        messages.push(`Would preserve additional contents in: ${directory}`);
      }
    }
    if (modified.length) {
      messages.push(
        `Locally modified ${catalogLabel(resource)} skill entry points require --force: ${modified.join(', ')}`,
      );
    } else {
      messages.push(`${catalogLabel(resource)} skill entry points match their recorded installation baseline.`);
    }
    onAction({ action: 'overwrite', path: LOCK_PATH });
    return messages;
  }
  if (modified.length && !force) {
    throw new CatalogError(
      `Refusing to remove locally modified ${catalogLabel(resource)} skill files: ${modified.join(', ')}. Back them up or pass --force.`,
    );
  }
  const plan = new Map<string, InstallPlanEntry>();
  removeSourceSkillRecord(state, resource);
  addInventoryStateToPlan(plan, state);
  writeInstallPlan(plan, targetRoot, {
    force: true,
    remove: paths,
    ...(force ? {} : { expectedRemovals }),
  });
  const messages: string[] = [];
  if (!paths.length) messages.push(`Forgot missing ${catalogLabel(resource)} skill: ${resource.id}`);
  for (const relativePath of paths) {
    messages.push(
      relativePath.endsWith('/SKILL.md')
        ? `Removed ${catalogLabel(resource)} skill entry point: ${relativePath}`
        : `Removed ${catalogLabel(resource)} skill file: ${relativePath}`,
    );
  }
  for (const directory of [...removedDirectories].sort((a, b) => b.length - a.length))
    pruneEmptySkillDirectory(targetRoot, directory);
  for (const directory of skillDirectories) {
    pruneEmptySkillDirectory(targetRoot, directory);
    const absolute = targetPath(targetRoot, directory);
    if (fs.existsSync(absolute) && fs.readdirSync(absolute).length) {
      messages.push(`Preserved additional contents in: ${directory}`);
    }
  }
  return messages;
}

export {
  ReviewedUpdateConflict,
  assertSourceResourceCanBeInstalled,
  catalogLabel,
  installSourceFileResource,
  validateSourceUpdates,
  updateSourceResources,
  updateSourceResourcesAsync,
  uninstallSourceResource,
};
