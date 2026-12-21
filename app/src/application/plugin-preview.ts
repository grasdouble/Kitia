import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { contributionGitEnvironment } from '../core/catalogs/contribution-github.js';
import { catalogNameKey } from '../core/catalogs/model.js';
import { declaredPluginVersion } from '../core/plugins/catalog.js';
import { pluginHistoryDepth, readPluginHistory, type CatalogPluginRevision } from '../core/plugins/history.js';
import { inspectPluginTree } from '../core/plugins/inspection.js';
import { isPluginClient, type CatalogPlugin, type PluginClient } from '../core/plugins/model.js';
import { resolveSourceVersionPrefix } from '../core/resources/history.js';
import { CatalogError } from '../core/resources/model.js';
import { readCatalogPlugins } from './catalog-plugins.js';
import type { SourceInspection } from './catalog-preview.js';

const exec = promisify(execFile);

export type CatalogPluginPreviewSelector = {
  catalog: string;
  id: string;
  client?: PluginClient;
  sourcePath?: string;
  ref?: string;
  revision?: string;
  version?: string;
};

export type { CatalogPluginRevision };

type VerifiedPlugin = CatalogPlugin & { sourcePath: string };

function resolveCatalogPlugin(selector: CatalogPluginPreviewSelector): VerifiedPlugin {
  const { catalog, client, id, sourcePath, ref } = selector;
  if (
    !catalog ||
    (client !== undefined && !isPluginClient(client)) ||
    !id ||
    (ref !== undefined && !/^[a-f0-9]{40}$/i.test(ref))
  )
    throw new CatalogError('Select a catalog and plugin name or qualified ID.', 'INVALID_ARGUMENT');
  const catalogKey = catalogNameKey(catalog);
  const offers = readCatalogPlugins().filter(
    (offer) =>
      (client === undefined || offer.client === client) &&
      catalogNameKey(offer.catalog) === catalogKey &&
      (offer.id === id || (!id.includes('@') && offer.id.split('@')[0] === id)),
  );
  const pinned = ref === undefined ? offers : offers.filter((offer) => offer.ref === ref);
  if (offers.length && !pinned.length)
    throw new CatalogError(
      'The catalog pin changed. Reopen Browse resources and review the current revision.',
      'STALE_SOURCE',
    );
  const matches = sourcePath === undefined ? pinned : pinned.filter((offer) => (offer.sourcePath ?? '') === sourcePath);
  const [plugin] = matches;
  if (!plugin) throw new CatalogError('This plugin is no longer available in the catalog.', 'RESOURCE_NOT_FOUND');
  if (
    matches.some(
      (offer) =>
        offer.sourcePath !== plugin.sourcePath ||
        offer.repository.toLowerCase() !== plugin.repository.toLowerCase() ||
        offer.ref !== plugin.ref,
    )
  )
    throw new CatalogError(
      'Multiple plugin packages match. Specify the package path with --path.',
      'AMBIGUOUS_RESOURCE',
    );
  if (!plugin.sourcePath)
    throw new CatalogError(
      'Preview requires a verified package path in the indexed repository. Refresh the catalog; external or unresolved sources cannot be previewed.',
      'INVALID_ARGUMENT',
    );
  return { ...plugin, sourcePath: plugin.sourcePath };
}

async function withPluginRepository<T>(
  plugin: VerifiedPlugin,
  depth: number,
  read: (directory: string, env: NodeJS.ProcessEnv) => T,
): Promise<T> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'kitia-plugin-preview-'));
  try {
    const env = contributionGitEnvironment(directory);
    const options = { env, cwd: directory, encoding: 'utf8' as const, timeout: 45_000, maxBuffer: 1024 * 1024 };
    try {
      await exec('git', ['init', '--bare', '--quiet', '--template='], options);
      await exec(
        'git',
        [
          '-c',
          'credential.helper=!gh auth git-credential',
          'fetch',
          '--quiet',
          `--depth=${depth}`,
          '--no-tags',
          '--no-recurse-submodules',
          '--',
          `https://github.com/${plugin.repository}.git`,
          plugin.ref,
        ],
        options,
      );
    } catch {
      throw new CatalogError(
        'Cannot fetch the pinned plugin revision. Verify access to the GitHub repository and refresh the catalog if needed.',
        'CATALOG_UNAVAILABLE',
      );
    }
    return read(directory, env);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function listCatalogPluginRevisions(
  selector: CatalogPluginPreviewSelector,
): Promise<CatalogPluginRevision[]> {
  const plugin = resolveCatalogPlugin(selector);
  return withPluginRepository(plugin, pluginHistoryDepth, (directory, env) =>
    readPluginHistory(directory, env, plugin).map(({ tree: _tree, ...revision }) => revision),
  );
}

export async function inspectCatalogPlugin(
  selector: CatalogPluginPreviewSelector,
  audit = true,
): Promise<SourceInspection> {
  const { revision, version } = selector;
  if (
    (revision !== undefined && !/^[a-f0-9]{7,40}$/i.test(revision)) ||
    (version !== undefined && !declaredPluginVersion(version)) ||
    (revision !== undefined && version !== undefined)
  )
    throw new CatalogError(
      'Select either one commit SHA (7–40 hex digits) or one declared plugin version.',
      'INVALID_ARGUMENT',
    );
  const plugin = resolveCatalogPlugin(selector);
  const historical = revision !== undefined || version !== undefined;
  return withPluginRepository(plugin, historical ? pluginHistoryDepth : 1, (directory, env) => {
    let ref = plugin.ref;
    if (historical) {
      const history = readPluginHistory(directory, env, plugin);
      if (revision !== undefined) ref = resolveSourceVersionPrefix(history, revision);
      else if (version !== undefined) {
        const byTree = new Map<string, CatalogPluginRevision>();
        for (const entry of history)
          if (entry.versions.includes(version) && !byTree.has(entry.tree)) byTree.set(entry.tree, entry);
        if (!byTree.size)
          throw new CatalogError(
            `Version '${version}' was not found in the indexed plugin history.`,
            'RESOURCE_NOT_FOUND',
          );
        if (byTree.size > 1)
          throw new CatalogError(
            `Version '${version}' matches different package contents: ${[...byTree.values()].map(({ prefix }) => prefix).join(', ')}. Choose a commit with --ref.`,
            'AMBIGUOUS_RESOURCE',
          );
        ref = byTree.values().next().value!.sha;
      }
    }
    const inspected = inspectPluginTree(directory, { ...plugin, ref }, env, audit);
    return { origin: 'source', root: `${plugin.repository}/${plugin.sourcePath}@${ref}`, ...inspected };
  });
}
