import fs from 'node:fs';
import path from 'node:path';

import { CatalogError } from '../resources/model.js';
import {
  isPluginClient,
  pluginClients,
  type CatalogMarketplace,
  type CatalogPlugin,
  type CatalogPluginEntry,
  type PluginClient,
} from './model.js';

export const marketplaceManifests: Record<PluginClient, readonly string[]> = {
  claude: ['.claude-plugin/marketplace.json'],
  copilot: [
    'marketplace.json',
    '.plugin/marketplace.json',
    '.github/plugin/marketplace.json',
    '.claude-plugin/marketplace.json',
  ],
  omp: ['.omp-plugin/marketplace.json', '.claude-plugin/marketplace.json'],
};

const identifier = /^[a-z\d][a-z\d._-]{0,63}$/i;
const versionPattern = /^[a-z\d][a-z\d._+-]{0,127}$/i;
export const marketplaceManifestByteLimit = 2 * 1024 * 1024;

export function declaredPluginVersion(value: unknown): string | undefined {
  return typeof value === 'string' && versionPattern.test(value) ? value : undefined;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string'
    ? value
        .replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')
        .trim()
        .slice(0, 1024) || undefined
    : undefined;
}

// A higher-priority manifest found but rejected must not promote a different native marketplace.
function readManifest(root: string, file: string): unknown {
  const segments = file.split('/');
  let current = root;
  try {
    for (const [index, segment] of segments.entries()) {
      current = path.join(current, segment);
      const stat = fs.lstatSync(current);
      if (index < segments.length - 1) {
        if (!stat.isDirectory()) return {};
      } else if (!stat.isFile() || stat.size > marketplaceManifestByteLimit) return {};
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  try {
    return JSON.parse(fs.readFileSync(current, 'utf8')) as unknown;
  } catch (error) {
    if (error instanceof SyntaxError) return {};
    throw error;
  }
}

export function isPackagePath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 4096 &&
    (value === '.' ||
      value
        .split('/')
        .every(
          (part) =>
            part &&
            part !== '.' &&
            part !== '..' &&
            !/[. ]$/.test(part) &&
            !/[\\:\x00-\x1f\x7f-\x9f]/.test(part) &&
            !/^(?:\.git|git~1)$/i.test(part),
        ))
  );
}

function localPackagePath(
  source: unknown,
  client: PluginClient,
  pluginRoot: unknown,
  isDirectory: (file: string) => boolean,
): string | undefined {
  if (typeof source !== 'string') return undefined;
  if (source === '.' || source === './') return '.';
  const relative = source.replace(/^\.\//, '').replace(/\/$/, '');
  if (!isPackagePath(relative) || relative === '.') return undefined;
  const prefix = typeof pluginRoot === 'string' ? pluginRoot.replace(/^\.\//, '').replace(/\/$/, '') : '';
  if (pluginRoot != null && typeof pluginRoot !== 'string') return undefined;
  if (prefix && !isPackagePath(prefix)) return undefined;
  const rooted = prefix && prefix !== '.' ? `${prefix}/${relative}` : undefined;
  if (source.startsWith('./')) return isDirectory(relative) ? relative : undefined;
  // Do not infer identity when a legacy unprefixed source can be read under pluginRoot.
  if (client === 'copilot') return !rooted && isDirectory(relative) ? relative : undefined;
  return !relative.includes('/') && rooted && isDirectory(rooted) ? rooted : undefined;
}

export function declaredMarketplacePluginVersions(
  read: (path: string) => unknown,
  name: string,
  sourcePath: string,
): string[] {
  const versions = new Set<string>();
  for (const client of Object.keys(pluginClients) as PluginClient[]) {
    for (const path of marketplaceManifests[client]) {
      const value = read(path);
      if (value === undefined) continue;
      const manifest = record(value);
      if (!manifest || !Array.isArray(manifest.plugins)) break;
      const matching = manifest.plugins.map(record).filter((entry) => entry?.name === name);
      if (matching.length === 1) {
        const entry = matching[0];
        const version = declaredPluginVersion(entry?.version);
        if (
          version &&
          localPackagePath(
            entry?.source,
            client,
            record(manifest.metadata)?.pluginRoot,
            (path) => path === sourcePath,
          ) === sourcePath
        )
          versions.add(version);
      }
      break;
    }
  }
  return [...versions];
}

export function discoverCatalogPlugins(root: string, onMarketplace?: (name: string) => void): CatalogPluginEntry[] {
  const directories = new Map<string, boolean>();
  const isDirectory = (file: string) => {
    const cached = directories.get(file);
    if (cached !== undefined) return cached;
    let current = root;
    let result = true;
    try {
      for (const segment of file.split('/')) {
        current = path.join(current, segment);
        if (!fs.lstatSync(current).isDirectory()) {
          result = false;
          break;
        }
      }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && code !== 'ENAMETOOLONG') throw error;
      result = false;
    }
    directories.set(file, result);
    return result;
  };
  return discoverPluginsFromManifests((file) => readManifest(root, file), isDirectory, undefined, onMarketplace);
}

export function discoverPluginsFromManifests(
  read: (file: string) => unknown,
  isDirectory: (file: string) => boolean,
  offer?: { client: PluginClient; id: string; manifest?: string },
  onMarketplace?: (name: string) => void,
): (CatalogPluginEntry & { externalSource?: unknown })[] {
  const manifests = new Map<string, unknown>();
  const entries: (CatalogPluginEntry & { externalSource?: unknown })[] = [];
  for (const client of offer ? [offer.client] : (Object.keys(pluginClients) as PluginClient[])) {
    for (const file of offer?.manifest ? [offer.manifest] : marketplaceManifests[client]) {
      if (!manifests.has(file)) manifests.set(file, read(file));
      const found = manifests.get(file);
      if (found === undefined) continue;
      const manifest = record(found);
      const marketplace = manifest?.name;
      const plugins = manifest?.plugins;
      if (
        typeof marketplace !== 'string' ||
        !identifier.test(marketplace) ||
        !Array.isArray(plugins) ||
        !text(record(manifest?.owner)?.name)
      )
        break;
      onMarketplace?.(marketplace);
      const pluginRoot = record(manifest?.metadata)?.pluginRoot;
      const seen = new Map<string, (typeof entries)[number] | undefined>();
      for (const value of plugins) {
        const plugin = record(value);
        if (
          !plugin ||
          typeof plugin.name !== 'string' ||
          !identifier.test(plugin.name) ||
          (typeof plugin.source !== 'string' && !record(plugin.source))
        )
          continue;
        const id = `${plugin.name}@${marketplace}`;
        const key = plugin.name.toLowerCase();
        if (offer && id.toLowerCase() !== offer.id.toLowerCase()) continue;
        if (seen.has(key)) {
          seen.set(key, undefined);
          continue;
        }
        seen.set(key, {
          client,
          marketplace,
          id,
          sourcePath: localPackagePath(plugin.source, client, pluginRoot, isDirectory),
          ...(offer && typeof plugin.source !== 'string' ? { externalSource: plugin.source } : {}),
          description: text(plugin.description),
          version: declaredPluginVersion(plugin.version),
        });
      }
      for (const entry of seen.values()) if (entry) entries.push(entry);
      break;
    }
  }
  return entries;
}

export function catalogMarketplacesFromIndex(
  value: unknown,
  catalog: string,
  repository: string,
): CatalogMarketplace[] {
  const index = record(value);
  // Older indexes already carry marketplace names on their plugin offers.
  if (index?.marketplaces === undefined) {
    const names = new Set(catalogPluginsFromIndex(value, catalog, repository).map(({ marketplace }) => marketplace));
    return Array.from(names, (name) => ({ name, catalog, repository }));
  }
  if (
    index.catalog_version !== 1 ||
    index.catalog_name !== catalog ||
    index.source_repository !== repository ||
    typeof index.source_ref !== 'string' ||
    !/^[a-f0-9]{40}$/i.test(index.source_ref) ||
    !Array.isArray(index.marketplaces)
  )
    throw new CatalogError(`Invalid native marketplace index for ${catalog}`);
  const names = new Set<string>();
  for (const name of index.marketplaces) {
    if (typeof name !== 'string' || !identifier.test(name))
      throw new CatalogError(`Invalid native marketplace name for ${catalog}`);
    names.add(name);
  }
  return Array.from(names, (name) => ({ name, catalog, repository }));
}

export function catalogPluginsFromIndex(value: unknown, catalog: string, repository: string): CatalogPlugin[] {
  const index = record(value);
  if (index?.plugins === undefined) return [];
  const { plugins, source_ref: ref } = index;
  if (
    index.catalog_version !== 1 ||
    index.catalog_name !== catalog ||
    index.source_repository !== repository ||
    typeof ref !== 'string' ||
    !/^[a-f0-9]{40}$/i.test(ref) ||
    !Array.isArray(plugins)
  ) {
    throw new CatalogError(`Invalid native plugin index for ${catalog}`);
  }
  const seen = new Set<string>();
  return plugins.map((raw) => {
    const entry = record(raw);
    const { client, id, marketplace, version, sourcePath } = entry ?? {};
    if (
      !isPluginClient(client) ||
      typeof id !== 'string' ||
      typeof marketplace !== 'string' ||
      !identifier.test(marketplace) ||
      !id.endsWith(`@${marketplace}`) ||
      !identifier.test(id.slice(0, -marketplace.length - 1)) ||
      (version !== undefined && (typeof version !== 'string' || !versionPattern.test(version))) ||
      (sourcePath !== undefined && !isPackagePath(sourcePath))
    ) {
      throw new CatalogError(`Invalid native plugin entry for ${catalog}`);
    }
    const key = `${client}:${id.toLowerCase()}`;
    if (seen.has(key)) throw new CatalogError(`Ambiguous native plugin entry for ${catalog}: ${id}`);
    seen.add(key);
    return {
      kind: 'plugin',
      catalog,
      repository,
      ref,
      client,
      id,
      marketplace,
      description: text(entry?.description),
      version,
      ...(sourcePath === undefined ? {} : { sourcePath }),
    };
  });
}
