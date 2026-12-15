import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import path from 'node:path';

import { loadUserSourceConfiguration } from '../core/catalogs/config.js';
import {
  contributionBase,
  contributionGitHubApi,
  contributionPushTarget,
  GitHubContributionError,
  publishContribution,
  withContributionCheckout,
  type ContributionGitHubApi,
  type ContributionVisibility,
} from '../core/catalogs/contribution-github.js';
import {
  createInstalledContributionPlanner,
  discoverContributionDirectories,
  stageInstalledContribution,
  stagedContribution,
  type InstalledContributionFile,
  type PreviousBlob,
  type StagedContribution,
} from '../core/catalogs/contribution-plan.js';
import { catalogNameKey, type SourceConfiguration } from '../core/catalogs/model.js';
import { availableInstallationDestinations, installationPath } from '../core/installations/destinations.js';
import { trackedPaths } from '../core/installations/files.js';
import {
  containsContributionSecret,
  readContributionFiles,
  readTrackedContributionFiles,
  unmanagedContributionCopies,
} from '../core/inventory/contribution-files.js';
import { readInstallState, sourceResourceRecords, verifiedInstalledSkillTree } from '../core/inventory/inventory.js';
import type { SourceResourceInventoryRecord } from '../core/inventory/model.js';
import { isSkillIgnoreRule } from '../core/inventory/skill-paths.js';
import { parseFrontmatter } from '../core/resources/frontmatter.js';
import { CatalogError, type ResourceKind } from '../core/resources/model.js';
import type { InstallationTargets } from './snapshot.js';

export type ContributionSelector = {
  scope: 'project' | 'user';
  kind: ResourceKind;
  id: string;
  installed?: true;
  catalog?: string;
};
export type ContributionOptions = {
  copies: string[];
  catalogs: { name: string; repository: string }[];
  sourcePath?: string;
  copyWarning?: string;
};
export type ContributionRequest = {
  selector: ContributionSelector;
  catalog: string;
  copy: string;
  destination: string;
  exclude: string[];
};
export type ContributionReview = {
  stamp: string;
  id: string;
  repository: string;
  baseBranch: string;
  baseCommit: string;
  pushRepository: string;
  visibility: ContributionVisibility;
  createFork: boolean;
  sourcePath?: string;
  files: {
    source: string;
    path: string;
    size: number;
    sha256: string;
    text: string | null;
    executable: boolean;
    change?: 'add' | 'modify' | 'delete';
    patch?: string;
  }[];
  excluded: string[];
  blocked: string[];
  problem?: string;
  title: string;
  body: string;
};
export type ContributionSubmission = { request: ContributionRequest; stamp: string; title: string; body: string };

type ContributionCheckout = <T>(
  target: { repository: string; baseBranch: string; baseCommit: string },
  callback: (checkout: string) => T | Promise<T>,
) => Promise<T>;

function inventoryRoot(targets: InstallationTargets, selector: ContributionSelector) {
  const root = path.resolve(targets[selector.scope]);
  if (realpathSync(root) !== root)
    throw new CatalogError('The inventory target has moved. Select its real path and review again.', 'STALE_SOURCE');
  return root;
}

function configuredCatalog(catalog: string) {
  const source = loadUserSourceConfiguration().find(({ name }) => catalogNameKey(name) === catalogNameKey(catalog));
  if (!source) throw new CatalogError('The selected catalog is no longer configured.', 'STALE_SOURCE');
  return source;
}

type InstalledCopy = { copy: string; instructionScope?: 'applyTo' | 'paths' };
type InstalledContribution = {
  source: SourceConfiguration;
  record: SourceResourceInventoryRecord;
  copies: InstalledCopy[];
  tracked?: ReadonlySet<string>;
};

function installedContribution(root: string, selector: ContributionSelector): InstalledContribution {
  const layouts = availableInstallationDestinations(selector.kind, selector.scope);
  if (!layouts.length) throw new CatalogError('Instructions are only installed in project scope.', 'INVALID_ARGUMENT');
  // Inspect the selected files separately so one inaccessible copy does not hide another.
  const state = readInstallState(root, { inspectInstalledPaths: false });
  const matches = [...sourceResourceRecords(state)].flatMap(([key, record]) => {
    const [catalog, kind, id] = key.split(':');
    if (
      kind !== selector.kind ||
      id !== selector.id ||
      (selector.catalog && catalogNameKey(catalog) !== catalogNameKey(selector.catalog))
    )
      return [];
    return [{ catalog, record }];
  });
  if (!matches.length) {
    throw new CatalogError(
      'Kitia cannot verify which catalog installed this artifact. Restore its Kitia installation lock from a trusted copy, or back up your edits, reinstall from the original catalog, and reapply them.',
      'RESOURCE_NOT_FOUND',
    );
  }
  if (matches.length !== 1) {
    throw new CatalogError(
      `Multiple catalogs installed this artifact: ${matches.map(({ catalog }) => catalog).join(', ')}. Select the original catalog with --catalog.`,
      'AMBIGUOUS_RESOURCE',
    );
  }
  const [{ catalog, record }] = matches;
  const source = loadUserSourceConfiguration().find(({ name }) => catalogNameKey(name) === catalogNameKey(catalog));
  if (!source || source.repositoryId.toLowerCase() !== record.source_repository.toLowerCase()) {
    throw new CatalogError(
      `The installed source is ${catalog} (${record.source_repository}). Restore that exact GitHub catalog configuration before contributing; Kitia will not use a different repository.`,
      'RESOURCE_NOT_FOUND',
    );
  }
  const copies = layouts.flatMap((layout) => {
    const copy = installationPath(layout, selector.id);
    return Object.hasOwn(record.files, copy) ? [{ copy, instructionScope: layout.instructionScope }] : [];
  });
  if (!copies.length) {
    throw new CatalogError(
      'The installation lock does not identify a supported copy in this scope. Restore the original installation before contributing.',
      'RESOURCE_NOT_FOUND',
    );
  }
  return { source, record, copies, tracked: selector.kind === 'skill' ? trackedPaths(state) : undefined };
}

function snapshotInstalledCopy(
  root: string,
  kind: ResourceKind,
  { record, tracked }: InstalledContribution,
  selected: InstalledCopy,
  exclude: string[],
  ignoreRules?: ReadonlyMap<string, PreviousBlob>,
) {
  const { copy } = selected;
  const prefix = `${path.posix.dirname(copy)}/`;
  const expected = new Map(
    Object.entries(record.files).filter(([file]) => (kind === 'skill' ? file.startsWith(prefix) : file === copy)),
  );
  const local = readTrackedContributionFiles(root, kind, copy, expected, exclude, tracked, ignoreRules?.keys());
  const proposed: InstalledContributionFile[] = local.files.map((file) => ({
    ...file,
    path: kind === 'skill' ? `${record.source_path}/${file.relative}` : record.source_path,
    expected: expected.get(file.source),
    originalIgnore: ignoreRules?.get(file.relative),
  }));
  return { local, proposed, selected };
}

type InstalledProposal = {
  selected: InstalledCopy;
  proposed: InstalledContributionFile[];
};

function installedSelection(root: string, request: ContributionRequest) {
  const { selector, copy, catalog, destination } = request;
  const installed = installedContribution(root, selector);
  const selected = installed.copies.find((item) => item.copy === copy);
  if (!selected || installed.source.name !== catalog || installed.record.source_path !== destination)
    throw new CatalogError(
      'The selected copy or destination does not match the recorded installation. Open a new review.',
      'STALE_SOURCE',
    );
  return { ...installed, selected };
}

function contributionSnapshot(targets: InstallationTargets, { selector, copy, exclude }: ContributionRequest) {
  const root = inventoryRoot(targets, selector);
  if (!unmanagedContributionCopies(root, selector.kind, selector.id).includes(copy)) {
    throw new CatalogError('The selected copy is no longer detected as unmanaged.', 'STALE_SOURCE');
  }
  return readContributionFiles(root, selector.kind, copy, exclude);
}

function snapshotDigest(local: {
  files: { source: string; sha256: string; executable: boolean; deleted?: boolean }[];
  excluded: string[];
}) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        local.files.map(({ source, sha256, executable, deleted }) => [source, sha256, executable, deleted]),
        local.excluded,
      ]),
    )
    .digest('hex');
}

function unverifiedSkillIgnoreRules() {
  return new CatalogError(
    'The original skill ignore rules cannot be verified. Back up your edits, reinstall from the source catalog, and reapply them.',
    'RESOURCE_NOT_FOUND',
  );
}

function installedSkillTreeObject(
  root: string,
  selector: ContributionSelector,
  record: SourceResourceInventoryRecord,
  copy: string,
): string {
  const recordedTree = record.installed_skill_trees?.[copy];
  if (recordedTree) return recordedTree;
  const pin = record.source_ref?.toLowerCase();
  let tree: string | undefined;
  try {
    tree = verifiedInstalledSkillTree(
      {
        id: selector.id,
        kind: 'skill',
        source_repository: record.source_repository,
        source_path: record.source_path,
        source_ref: pin,
      },
      root,
      copy,
      !pin,
    );
  } catch {
    throw unverifiedSkillIgnoreRules();
  }
  if (pin) return `${pin}:${record.source_path}`;
  if (tree && tree === record.checked_catalog_trees?.[copy]) return tree;
  throw unverifiedSkillIgnoreRules();
}

function skillIgnoreTrees(repository: string, api: ContributionGitHubApi) {
  type TreeEntry = { path: string; type: string; sha: string; mode: string };
  const verified = new Map<string, Promise<ReadonlyMap<string, PreviousBlob>>>();
  async function load(object: string) {
    let result: { sha: string; truncated: boolean; tree: TreeEntry[] };
    try {
      result = await api(`repos/${repository}/git/trees/${encodeURIComponent(object)}?recursive=1`);
    } catch (error) {
      if (!(error instanceof GitHubContributionError) || error.status !== 404) throw error;
      throw unverifiedSkillIgnoreRules();
    }
    if (
      result.truncated !== false ||
      !/^[a-f0-9]{40}$/.test(result.sha) ||
      (!object.includes(':') && result.sha !== object) ||
      !Array.isArray(result.tree) ||
      !result.tree.some(
        ({ path, type, mode }) => path === 'SKILL.md' && type === 'blob' && (mode === '100644' || mode === '100755'),
      )
    )
      throw unverifiedSkillIgnoreRules();
    const rules = new Map<string, PreviousBlob>();
    for (const { path, type, sha, mode } of result.tree) {
      if (!isSkillIgnoreRule(path)) continue;
      if (type !== 'blob' || (mode !== '100644' && mode !== '100755') || !/^[a-f0-9]{40}$/.test(sha) || rules.has(path))
        throw unverifiedSkillIgnoreRules();
      rules.set(path, { sha, mode });
    }
    return rules;
  }
  return (object: string) => {
    let rules = verified.get(object);
    if (!rules) {
      rules = load(object);
      verified.set(object, rules);
    }
    return rules;
  };
}

function installedChangePlanner(
  checkout: string,
  repository: string,
  baseCommit: string,
  { copies, record }: InstalledContribution,
  kind: ResourceKind,
  api: ContributionGitHubApi,
) {
  const normalize = createInstalledContributionPlanner(checkout);
  type Tree = { tree: { type: string; path: string; sha: string }[]; truncated?: boolean };
  type Blob = { type: string; sha: string };
  const trees = new Map<string, Tree>();
  const pinnedFiles = new Map<string, Blob>();
  return ({ selected, proposed }: InstalledProposal) =>
    normalize({ kind, ...selected }, proposed, async (blob, entry) => {
      const pin = record.source_ref?.toLowerCase();
      if (kind === 'skill') {
        const { copy } = selected;
        let tree = record.installed_skill_trees?.[copy];
        // An older inventory can corroborate an unpinned native tree with its previously checked catalog tree.
        const metadata =
          !tree && !entry.deleted && entry.text ? parseFrontmatter(entry.text, copy).get('metadata') : undefined;
        const checked = record.checked_catalog_trees?.[copy];
        if (!tree && checked && metadata instanceof Map && metadata.get('github-tree-sha') === checked) tree = checked;
        if (tree) {
          let result = trees.get(tree);
          if (!result) {
            result = await api<Tree>(`repos/${repository}/git/trees/${tree}`);
            trees.set(tree, result);
          }
          return (
            !result.truncated &&
            result.tree.some((file) => file.type === 'blob' && file.path === 'SKILL.md' && file.sha === blob)
          );
        }
        const nativePin =
          metadata instanceof Map ? (metadata.get('github-pinned') ?? metadata.get('github-ref')) : undefined;
        if (!pin || (nativePin !== undefined ? String(nativePin).toLowerCase() !== pin : copies.length !== 1)) {
          throw new CatalogError(
            'The installed skill entry has no verifiable baseline. Back up your edits, reinstall the skill from its source catalog, then reapply them.',
            'RESOURCE_NOT_FOUND',
          );
        }
      }
      if (!pin) {
        throw new CatalogError(
          'The installed file has no recorded revision. Restore its original installation before proposing its deletion.',
          'RESOURCE_NOT_FOUND',
        );
      }
      if (pin === baseCommit) return true;
      const filePath = entry.path.split('/').map(encodeURIComponent).join('/');
      let response = pinnedFiles.get(filePath);
      if (!response) {
        try {
          response = await api<Blob>(`repos/${repository}/contents/${filePath}?ref=${pin}`);
          pinnedFiles.set(filePath, response);
        } catch (error) {
          if (!(error instanceof GitHubContributionError) || error.status !== 404) throw error;
          throw new CatalogError(
            'GitHub could not resolve the recorded file revision. Back up your edits, reinstall from the original catalog, and reapply them.',
            'RESOURCE_NOT_FOUND',
          );
        }
      }
      return response.type === 'file' && response.sha === blob;
    });
}

export function createContributionWorkflow(
  api: ContributionGitHubApi = contributionGitHubApi,
  withCheckout: ContributionCheckout = withContributionCheckout,
) {
  async function contributionOptions(
    targets: InstallationTargets,
    selector: ContributionSelector,
    explicitCopy?: string,
  ): Promise<ContributionOptions> {
    const root = inventoryRoot(targets, selector);
    if (!selector.installed) {
      const copies = unmanagedContributionCopies(root, selector.kind, selector.id);
      const catalogs = loadUserSourceConfiguration().map(({ name, repository }) => ({ name, repository }));
      return { copies, catalogs };
    }
    const installed = installedContribution(root, selector);
    const { source, record } = installed;
    const copies: string[] = [];
    const options = {
      copies,
      catalogs: [{ name: source.name, repository: source.repository }],
      sourcePath: record.source_path,
    };
    if (explicitCopy !== undefined) {
      // The selected copy is inspected during review; do not inspect or fetch on behalf of other copies.
      if (!installed.copies.some(({ copy }) => copy === explicitCopy)) {
        throw new CatalogError(
          `Copy ${JSON.stringify(explicitCopy)} is not recorded for this installation. Recorded copies: ${installed.copies.map(({ copy }) => copy).join(', ')}.`,
          'INVALID_ARGUMENT',
        );
      }
      copies.push(explicitCopy);
      return options;
    }

    const problems: string[] = [];
    const kind = selector.kind;
    const ignoreTrees = skillIgnoreTrees(source.repositoryId, api);
    async function* candidates() {
      for (const selected of installed.copies) {
        try {
          const ignoreRules =
            kind === 'skill'
              ? await ignoreTrees(installedSkillTreeObject(root, selector, record, selected.copy))
              : undefined;
          const snapshot = snapshotInstalledCopy(root, kind, installed, selected, [], ignoreRules);
          if (snapshot.proposed.length) yield snapshot;
        } catch (error) {
          if (!(error instanceof CatalogError) && !(error instanceof Error && 'code' in error)) throw error;
          problems.push(`${selected.copy}: ${error.message}`);
        }
      }
    }
    const candidatesWithChanges = candidates();
    const first = await candidatesWithChanges.next();
    if (!first.done) {
      const { upstream, baseBranch, baseCommit } = await contributionBase(source.repositoryId, api);
      const repository = upstream.full_name;
      await withCheckout({ repository, baseBranch, baseCommit }, async (checkout) => {
        const inspect = installedChangePlanner(checkout, repository, baseCommit, installed, kind, api);
        for (
          let next: IteratorResult<InstalledProposal, void> = first;
          !next.done;
          next = await candidatesWithChanges.next()
        ) {
          const snapshot = next.value;
          try {
            if ((await inspect(snapshot)).length) copies.push(snapshot.selected.copy);
          } catch (error) {
            if (!(error instanceof CatalogError)) throw error;
            problems.push(`${snapshot.selected.copy}: ${error.message}`);
          }
        }
      });
    }
    return problems.length
      ? {
          ...options,
          copyWarning: `Could not verify every installed copy. ${copies.length ? 'Select a verified changed copy explicitly.' : 'No verified change is available.'} ${problems.join(' ')}`,
        }
      : options;
  }

  async function contributionDestinations(catalog: string, kind: ResourceKind): Promise<string[]> {
    const source = configuredCatalog(catalog);
    const { upstream, baseBranch, baseCommit } = await contributionBase(source.repositoryId, api);
    return withCheckout({ repository: upstream.full_name, baseBranch, baseCommit }, (checkout) =>
      discoverContributionDirectories(checkout, source, kind),
    );
  }

  async function prepare(targets: InstallationTargets, request: ContributionRequest) {
    const { selector, catalog, copy, destination, exclude } = request;
    const { kind } = selector;
    const root = inventoryRoot(targets, selector);
    const installed = selector.installed ? installedSelection(root, request) : undefined;
    const source = installed?.source ?? configuredCatalog(catalog);
    const ignoreObject =
      installed && kind === 'skill' ? installedSkillTreeObject(root, selector, installed.record, copy) : undefined;
    const ignoreRules = ignoreObject ? await skillIgnoreTrees(source.repositoryId, api)(ignoreObject) : undefined;
    const snapshot =
      installed && snapshotInstalledCopy(root, kind, installed, installed.selected, exclude, ignoreRules);
    const local = snapshot?.local ?? contributionSnapshot(targets, request);
    if (installed && !local.files.length)
      throw new CatalogError(
        'No eligible local changes to contribute. Check the selected copy and its exclusions.',
        'NO_CHANGES',
      );
    const base = await contributionBase(source.repositoryId, api);
    const target = await contributionPushTarget(base, api);
    return withCheckout(target, async (checkout) => {
      if (!installed && !discoverContributionDirectories(checkout, source, kind).includes(destination)) {
        throw new CatalogError(
          `The selected catalog directory does not discover new ${kind} artifacts. Select a supported directory and review again.`,
          'STALE_SOURCE',
        );
      }
      const localDigest = snapshotDigest(local);
      const filename = kind === 'skill' ? path.posix.basename(path.posix.dirname(copy)) : path.posix.basename(copy);
      const catalogRoot = installed ? destination : `${destination}/${filename}`;
      const proposed =
        snapshot?.proposed ??
        local.files.map((file) => ({
          ...file,
          path: kind === 'skill' ? `${catalogRoot}/${file.relative}` : catalogRoot,
        }));
      let changed: InstalledContributionFile[] = proposed;
      let staged: StagedContribution | undefined;
      let patches: Map<string, string> | undefined;
      let problem: string | undefined;
      try {
        if (installed && snapshot) {
          changed = await installedChangePlanner(
            checkout,
            target.repository,
            target.baseCommit,
            installed,
            kind,
            api,
          )(snapshot);
        }
        const scoped = changed;
        if (!scoped.length)
          throw new CatalogError(
            'No eligible catalog changes remain after removing installation metadata.',
            'NO_CHANGES',
          );
        if (!scoped.some((file) => file.secret)) {
          if (installed) {
            const result = stageInstalledContribution(
              checkout,
              source,
              kind,
              selector.id,
              catalogRoot,
              scoped,
              target.baseCommit,
            );
            staged = result;
            patches = result.patches;
          } else staged = stagedContribution(checkout, source, kind, catalogRoot, scoped, target.baseCommit);
        }
      } catch (error) {
        if (!(error instanceof CatalogError) || error.code === 'STALE_SOURCE' || error.code === 'NO_CHANGES')
          throw error;
        problem = error.message;
        changed = changed.filter((file) => !file.deleted || !file.originalIgnore);
      }
      const scoped = changed;
      const blocked = scoped.filter((file) => file.secret).map((file) => file.source);
      const id =
        staged?.id ??
        (installed ? selector.id : undefined) ??
        (kind === 'skill'
          ? filename
          : filename
              .replace(kind === 'agent' ? /(?:\.agent)?\.md$/i : /(?:\.instructions)?\.md$/i, '')
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-|-$/g, ''));
      const { repository, baseBranch, baseCommit, pushRepository, visibility, createFork } = target;
      const stamp = createHash('sha256')
        .update(
          JSON.stringify([
            source,
            target,
            root,
            selector,
            copy,
            destination,
            localDigest,
            installed?.record,
            staged?.tree,
          ]),
        )
        .digest('hex');
      const review: ContributionReview = {
        stamp,
        id,
        repository,
        baseBranch,
        baseCommit,
        pushRepository,
        visibility,
        createFork,
        ...(installed ? { sourcePath: catalogRoot } : {}),
        files: scoped.map(({ source, path, content, text, executable, previous, deleted }) => ({
          source,
          path,
          size: content.length,
          sha256: createHash('sha256').update(content).digest('hex'),
          text,
          executable,
          ...(installed
            ? {
                change: deleted ? ('delete' as const) : previous ? ('modify' as const) : ('add' as const),
                patch: patches?.get(path),
              }
            : {}),
        })),
        excluded: local.excluded,
        blocked,
        ...(problem ? { problem } : {}),
        title: installed ? `fix(${kind}): update ${id}` : `feat(${kind}): add ${id}`,
        body: `${installed ? 'Proposes local changes to' : 'Adds'} the \`${kind}:${id}\` artifact at \`${catalogRoot.replaceAll('`', '\\`')}\`.`,
      };
      const branch =
        staged &&
        `kitia/contribute-${createHash('sha256')
          .update(
            JSON.stringify([
              target.account,
              repository,
              baseBranch,
              scoped.map(({ path, content, executable, previous, deleted }) => [
                path,
                createHash('sha256').update(content).digest('hex'),
                executable,
                previous,
                deleted,
              ]),
            ]),
          )
          .digest('hex')
          .slice(0, 32)}`;
      return {
        review,
        target,
        source,
        localDigest,
        installedRecord: installed?.record,
        ignoreObject,
        ignoreRules,
        commit: staged && branch ? { baseTree: staged.baseTree, tree: staged.tree, branch, files: scoped } : null,
      };
    });
  }

  async function reviewContribution(
    targets: InstallationTargets,
    request: ContributionRequest,
  ): Promise<ContributionReview> {
    return (await prepare(targets, request)).review;
  }

  async function submitContribution(targets: InstallationTargets, submission: ContributionSubmission): Promise<string> {
    const { request, stamp, title, body } = submission;
    if (
      !title.trim() ||
      title.length > 256 ||
      /[\x00-\x1f\x7f]/.test(title) ||
      body.length > 65_536 ||
      /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(body)
    ) {
      throw new CatalogError(
        'The pull request needs a non-empty single-line title of at most 256 characters and a body of at most 65,536 characters.',
      );
    }
    if (!/^[a-z][a-z0-9-]*(?:\([^()\s](?:[^()]*[^()\s])?\))?!?: \S/i.test(title)) {
      throw new CatalogError(
        'Use a Conventional Commit title (for example, feat(skill): add review). The title is also used as the commit subject.',
        'INVALID_ARGUMENT',
      );
    }
    if (containsContributionSecret(title) || containsContributionSecret(body)) {
      throw new CatalogError('The pull request title or body contains a possible secret. Remove it and try again.');
    }
    const plan = await prepare(targets, request).catch((error: unknown) => {
      if (error instanceof CatalogError && error.code === 'NO_CHANGES') {
        throw new CatalogError(
          'The selected copy has no eligible changes now. Scan the installed copies again.',
          'STALE_SOURCE',
        );
      }
      throw error;
    });
    if (plan.review.stamp !== stamp)
      throw new CatalogError('The contribution changed. Review the new proposal before sending.', 'STALE_SOURCE');
    if (!plan.commit) {
      throw new CatalogError(
        plan.review.problem ?? 'Detected possible secrets. Remove or exclude the flagged files before sending.',
      );
    }
    const confirmLocal = () => {
      const { selector, copy, exclude } = request;
      const root = inventoryRoot(targets, selector);
      const installed = selector.installed ? installedSelection(root, request) : undefined;
      const ignoreObject =
        installed && selector.kind === 'skill'
          ? installedSkillTreeObject(root, selector, installed.record, copy)
          : undefined;
      const local = installed
        ? snapshotInstalledCopy(root, selector.kind, installed, installed.selected, exclude, plan.ignoreRules).local
        : contributionSnapshot(targets, request);
      if (
        JSON.stringify(installed?.source ?? configuredCatalog(request.catalog)) !== JSON.stringify(plan.source) ||
        JSON.stringify(installed?.record) !== JSON.stringify(plan.installedRecord) ||
        ignoreObject !== plan.ignoreObject ||
        snapshotDigest(local) !== plan.localDigest
      ) {
        throw new CatalogError('The contribution changed. Review the new proposal before sending.', 'STALE_SOURCE');
      }
    };
    return publishContribution(plan.target, plan.commit, title, body, confirmLocal, api);
  }

  return { contributionOptions, contributionDestinations, reviewContribution, submitContribution };
}

export const { contributionOptions, contributionDestinations, reviewContribution, submitContribution } =
  createContributionWorkflow();
