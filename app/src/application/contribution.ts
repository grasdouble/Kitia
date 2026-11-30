import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import path from 'node:path';

import { loadUserSourceConfiguration } from '../core/catalogs/config.js';
import {
  contributionBase,
  contributionGitHubApi,
  contributionPushTarget,
  publishContribution,
  withContributionCheckout,
  type ContributionGitHubApi,
  type ContributionVisibility,
} from '../core/catalogs/contribution-github.js';
import { discoverContributionDirectories, stagedContribution } from '../core/catalogs/contribution-plan.js';
import { catalogNameKey } from '../core/catalogs/model.js';
import {
  containsContributionSecret,
  readContributionFiles,
  unmanagedContributionCopies,
} from '../core/inventory/contribution-files.js';
import { CatalogError, type ResourceKind } from '../core/resources/model.js';
import type { InstallationTargets } from './snapshot.js';

export type ContributionSelector = { scope: 'project' | 'user'; kind: ResourceKind; id: string };
export type ContributionOptions = { copies: string[]; catalogs: { name: string; repository: string }[] };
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
  files: { source: string; path: string; size: number; sha256: string; text: string | null; executable: boolean }[];
  excluded: string[];
  blocked: string[];
  problem?: string;
  title: string;
  body: string;
};
export type ContributionSubmission = { request: ContributionRequest; stamp: string; title: string; body: string };

type ContributionCheckout = <T>(
  target: { repository: string; baseBranch: string; baseCommit: string },
  callback: (checkout: string) => T,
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

function contributionSnapshot(targets: InstallationTargets, { selector, copy, exclude }: ContributionRequest) {
  const root = inventoryRoot(targets, selector);
  if (!unmanagedContributionCopies(root, selector.kind, selector.id).includes(copy)) {
    throw new CatalogError('The selected copy is no longer detected as unmanaged.', 'STALE_SOURCE');
  }
  return readContributionFiles(root, selector.kind, copy, exclude);
}

function snapshotDigest(local: {
  files: { source: string; sha256: string; executable: boolean }[];
  excluded: string[];
}) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        local.files.map(({ source, sha256, executable }) => [source, sha256, executable]),
        local.excluded,
      ]),
    )
    .digest('hex');
}

export function contributionOptions(targets: InstallationTargets, selector: ContributionSelector): ContributionOptions {
  const copies = unmanagedContributionCopies(inventoryRoot(targets, selector), selector.kind, selector.id);
  const catalogs = loadUserSourceConfiguration().map(({ name, repository }) => ({ name, repository }));
  return { copies, catalogs };
}

export function createContributionWorkflow(
  api: ContributionGitHubApi = contributionGitHubApi,
  withCheckout: ContributionCheckout = withContributionCheckout,
) {
  async function contributionDestinations(catalog: string, kind: ResourceKind): Promise<string[]> {
    const source = configuredCatalog(catalog);
    const { upstream, baseBranch, baseCommit } = await contributionBase(source.repositoryId, api);
    return withCheckout({ repository: upstream.full_name, baseBranch, baseCommit }, (checkout) =>
      discoverContributionDirectories(checkout, source, kind),
    );
  }

  async function prepare(targets: InstallationTargets, request: ContributionRequest) {
    const { selector, catalog, copy, destination } = request;
    const { kind } = selector;
    const source = configuredCatalog(catalog);
    const base = await contributionBase(source.repositoryId, api);
    const target = await contributionPushTarget(base, api);
    return withCheckout(target, (checkout) => {
      if (!discoverContributionDirectories(checkout, source, kind).includes(destination)) {
        throw new CatalogError(
          `The selected catalog directory does not discover new ${kind} artifacts. Select a supported directory and review again.`,
          'STALE_SOURCE',
        );
      }
      const local = contributionSnapshot(targets, request);
      const localDigest = snapshotDigest(local);
      const filename = kind === 'skill' ? path.posix.basename(path.posix.dirname(copy)) : path.posix.basename(copy);
      const catalogRoot = `${destination}/${filename}`;
      const changed = local.files.map((file) => ({
        ...file,
        path: kind === 'skill' ? `${catalogRoot}/${file.relative}` : catalogRoot,
      }));
      const blocked = changed.filter((file) => file.secret).map((file) => file.source);
      let staged;
      let problem: string | undefined;
      if (!blocked.length) {
        try {
          staged = stagedContribution(checkout, source, kind, catalogRoot, changed, target.baseCommit);
        } catch (error) {
          if (!(error instanceof CatalogError) || error.code === 'STALE_SOURCE') throw error;
          problem = error.message;
        }
      }
      const id =
        staged?.id ??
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
            inventoryRoot(targets, selector),
            selector,
            copy,
            destination,
            localDigest,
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
        files: changed.map(({ source, path, content, sha256, text, executable }) => ({
          source,
          path,
          size: content.length,
          sha256,
          text,
          executable,
        })),
        excluded: local.excluded,
        blocked,
        ...(problem ? { problem } : {}),
        title: `feat(${kind}): add ${id}`,
        body: `Adds the \`${kind}:${id}\` artifact at \`${catalogRoot.replaceAll('`', '\\`')}\`.`,
      };
      const branch =
        staged &&
        `kitia/contribute-${createHash('sha256')
          .update(
            JSON.stringify([
              target.account,
              repository,
              baseBranch,
              changed.map(({ path, sha256, executable }) => [path, sha256, executable]),
            ]),
          )
          .digest('hex')
          .slice(0, 32)}`;
      return {
        review,
        target,
        source,
        localDigest,
        commit: staged && branch ? { baseTree: staged.baseTree, tree: staged.tree, branch, files: changed } : null,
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
    const plan = await prepare(targets, request);
    if (plan.review.stamp !== stamp)
      throw new CatalogError('The contribution changed. Review the new proposal before sending.', 'STALE_SOURCE');
    if (!plan.commit) {
      throw new CatalogError(
        plan.review.problem ?? 'Detected possible secrets. Remove or exclude the flagged files before sending.',
      );
    }
    const confirmLocal = () => {
      if (
        JSON.stringify(configuredCatalog(request.catalog)) !== JSON.stringify(plan.source) ||
        snapshotDigest(contributionSnapshot(targets, request)) !== plan.localDigest
      ) {
        throw new CatalogError('The contribution changed. Review the new proposal before sending.', 'STALE_SOURCE');
      }
    };
    return publishContribution(plan.target, plan.commit, title, body, confirmLocal, api);
  }

  return { contributionDestinations, reviewContribution, submitContribution };
}

export const { contributionDestinations, reviewContribution, submitContribution } = createContributionWorkflow();
