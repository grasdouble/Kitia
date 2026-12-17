import { createHash } from 'node:crypto';
import { realpathSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  contributionBase,
  contributionGitHubApi,
  contributionPushTarget,
  publishContribution,
  withContributionCheckout,
  type ContributionGitHubApi,
} from '../core/catalogs/contribution-github.js';
import { readPluginPackageFiles } from '../core/inventory/contribution-files.js';
import { planPluginContribution, type PluginContributionRequest } from '../core/plugins/contribution.js';
import { isPluginClient, type NativeMarketplace, type PluginClient } from '../core/plugins/model.js';
import { githubMarketplaceRepository } from '../core/plugins/repository.js';
import { CatalogError } from '../core/resources/model.js';
import { validateContributionMessage, type ContributionReview } from './contribution.js';

export interface PreparedPluginContribution {
  review: ContributionReview;
  submit: (title: string, body: string) => Promise<string>;
}

type ListMarketplaces = (client: PluginClient) => Promise<NativeMarketplace[]>;

export function readPluginContributionRequest(value: unknown): PluginContributionRequest {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const { client, marketplace, source, action, destination, plugin } = value as Record<string, unknown>;
    if (
      isPluginClient(client) &&
      typeof marketplace === 'string' &&
      /^[a-z\d][a-z\d._-]{0,63}$/i.test(marketplace) &&
      typeof source === 'string' &&
      source.length <= 4096 &&
      source.length > 0 &&
      source.trim() === source &&
      !/[\x00-\x1f\x7f-\x9f]/.test(source) &&
      Object.keys(value).length === 5
    ) {
      if (
        action === 'add' &&
        typeof destination === 'string' &&
        destination.length <= 512 &&
        destination.trim() === destination &&
        destination
      ) {
        return { client, marketplace, source, action, destination };
      }
      if (action === 'update' && typeof plugin === 'string' && /^[a-z\d][a-z\d._-]{0,63}$/i.test(plugin)) {
        return { client, marketplace, source, action, plugin };
      }
    }
  }
  throw new CatalogError(
    'Select a configured marketplace, an editable source directory, and a new package path or existing plugin name.',
    'INVALID_ARGUMENT',
  );
}

function editableDirectory(cwd: string, source: string) {
  const requested = path.resolve(cwd, source);
  let real: string;
  try {
    real = realpathSync(requested);
    if (!statSync(real).isDirectory()) throw new Error('Not a directory');
  } catch {
    throw new CatalogError('Select an existing editable plugin directory.', 'INVALID_ARGUMENT');
  }
  if (real !== requested)
    throw new CatalogError('Select the real plugin directory, not a symbolic link.', 'INVALID_ARGUMENT');
  const home = os.homedir();
  const { CLAUDE_CONFIG_DIR, COPILOT_HOME, COPILOT_CACHE_HOME, XDG_CACHE_HOME, XDG_DATA_HOME, PI_CODING_AGENT_DIR } =
    process.env;
  const caches = [
    path.join(home, '.claude/plugins'),
    CLAUDE_CONFIG_DIR && path.resolve(CLAUDE_CONFIG_DIR, 'plugins'),
    path.join(home, '.copilot/installed-plugins'),
    COPILOT_HOME && path.resolve(COPILOT_HOME, 'installed-plugins'),
    path.join(home, '.cache/copilot/marketplaces'),
    path.join(home, 'Library/Caches/copilot/marketplaces'),
    COPILOT_CACHE_HOME && path.resolve(COPILOT_CACHE_HOME, 'marketplaces'),
    XDG_CACHE_HOME && path.resolve(XDG_CACHE_HOME, 'copilot/marketplaces'),
    XDG_DATA_HOME && path.resolve(XDG_DATA_HOME, 'omp'),
    XDG_CACHE_HOME && path.resolve(XDG_CACHE_HOME, 'omp'),
    PI_CODING_AGENT_DIR && path.resolve(PI_CODING_AGENT_DIR, 'plugins'),
  ];
  if (
    /(?:^|[\\/])\.omp[\\/](?:profiles[\\/][^\\/]+[\\/])?(?:agent[\\/])?plugins(?:[\\/]|$)/i.test(real) ||
    caches.some((cache) => {
      if (!cache) return false;
      let root = cache;
      try {
        root = realpathSync(cache);
      } catch {
        /* A missing cache cannot be selected by its real path. */
      }
      const relative = path.relative(root.toLowerCase(), real.toLowerCase());
      return (
        relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`))
      );
    })
  )
    throw new CatalogError(
      'Select an editable source checkout, not a native plugin installation or marketplace cache.',
      'INVALID_ARGUMENT',
    );
  return real;
}

function digest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function snapshot(cwd: string, source: string) {
  const root = editableDirectory(cwd, source);
  const files = readPluginPackageFiles(root);
  return {
    root,
    files,
    stamp: digest([root, files.map(({ relative, sha256, executable }) => [relative, sha256, executable])]),
  };
}

export function createPluginContributionWorkflow(
  cwd: string,
  listMarketplaces: ListMarketplaces,
  api: ContributionGitHubApi = contributionGitHubApi,
  withCheckout: typeof withContributionCheckout = withContributionCheckout,
) {
  return async function preparePluginContribution(
    input: PluginContributionRequest,
  ): Promise<PreparedPluginContribution> {
    const request = readPluginContributionRequest(input);
    async function marketplaceRepository() {
      const matches = (await listMarketplaces(request.client)).filter(
        ({ name }) => name.toLowerCase() === request.marketplace.toLowerCase(),
      );
      const [market] = matches;
      const repository = market && githubMarketplaceRepository(market.source);
      if (
        matches.length !== 1 ||
        market.name !== request.marketplace ||
        !repository ||
        market.unsupportedContributionSource ||
        (request.client === 'omp' && /\.json$/i.test(market.source))
      ) {
        throw new CatalogError(
          'Select one configured GitHub repository marketplace on its default branch. Local sources, catalog URLs, and pinned or ambiguous registrations are unsupported.',
          'INVALID_ARGUMENT',
        );
      }
      return { repository, source: market.source };
    }
    const market = await marketplaceRepository();
    const { root, files, stamp: localStamp } = snapshot(cwd, request.source);
    const base = await contributionBase(market.repository, api);
    const target = await contributionPushTarget(base, api);
    const proposal = await withCheckout(target, (checkout) =>
      planPluginContribution(checkout, request, target.repository, files),
    );
    const { id, destination, staged, blocked } = proposal;
    const { account, repository, baseBranch, baseCommit, pushRepository, visibility, createFork } = target;
    const stamp = digest([request, market, localStamp, target, staged?.tree]);
    const review: ContributionReview = {
      id,
      repository,
      baseBranch,
      baseCommit,
      pushRepository,
      visibility,
      createFork,
      stamp,
      sourcePath: destination,
      files: proposal.files.map(({ source, path, content, text, executable, previous, deleted }) => ({
        source,
        path,
        executable,
        text,
        size: content.length,
        sha256: createHash('sha256').update(content).digest('hex'),
        change: deleted ? 'delete' : previous ? 'modify' : 'add',
        patch: proposal.patch(path),
      })),
      blocked,
      excluded: [],
      title: request.action === 'add' ? `feat(plugin): add ${id}` : `fix(plugin): update ${id}`,
      body: `${request.action === 'add' ? 'Adds' : 'Updates'} the \`${id}\` plugin at \`${destination.replaceAll('`', '\\`')}\` in the \`${request.marketplace}\` marketplace.`,
    };
    const commit = staged && {
      tree: staged.tree,
      baseTree: staged.baseTree,
      files: proposal.files,
      branch: `kitia/contribute-${digest([account, pushRepository, baseCommit, staged.tree]).slice(0, 32)}`,
    };
    let submitted = false;
    return {
      review,
      async submit(title, body) {
        if (submitted) throw new CatalogError('Review the contribution again before submitting.', 'STALE_SOURCE');
        if (!commit)
          throw new CatalogError('Remove detected potential secrets from the editable package and review again.');
        validateContributionMessage(title, body);
        submitted = true;
        const changed = () =>
          new CatalogError(
            'The plugin source or marketplace changed. Review the new proposal before sending.',
            'STALE_SOURCE',
          );
        const current = await marketplaceRepository().catch(() => {
          throw changed();
        });
        if (current.repository !== market.repository || current.source !== market.source) throw changed();
        function confirmLocal() {
          try {
            const fresh = snapshot(cwd, root);
            if (fresh.stamp === localStamp) return;
          } catch {
            /* An unreadable or unsafe package is no longer the reviewed source. */
          }
          throw changed();
        }
        // Check before the publisher can create a fork, not just before uploading files.
        const latest = await contributionBase(repository, api);
        const push = await contributionPushTarget(latest, api);
        if (digest(push) !== digest(target)) throw changed();
        return publishContribution(target, commit, title, body, confirmLocal, api);
      },
    };
  };
}
