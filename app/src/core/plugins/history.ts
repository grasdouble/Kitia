import { execFileSync } from 'node:child_process';

import { uniqueSourceVersionPrefixes } from '../resources/history.js';
import { CatalogError } from '../resources/model.js';
import { declaredMarketplacePluginVersions, declaredPluginVersion, marketplaceManifests } from './catalog.js';
import type { CatalogPlugin } from './model.js';

export const pluginHistoryDepth = 256;
const metadataPaths = [...new Set(Object.values(marketplaceManifests).flat())];
const packageManifests = [
  '.claude-plugin/plugin.json',
  'plugin.json',
  '.plugin/plugin.json',
  '.github/plugin/plugin.json',
  '.omp-plugin/plugin.json',
  'package.json',
];
const maxMetadataBytes = 2 * 1024 * 1024;
const maxBatchBytes = 32 * 1024 * 1024;
const utf8 = new TextDecoder('utf-8', { fatal: true });

export type CatalogPluginRevision = {
  sha: string;
  prefix: string;
  date: string;
  subject: string;
  versions: string[];
};

type PluginHistoryEntry = CatalogPluginRevision & { tree: string };

export function readPluginHistory(
  directory: string,
  env: NodeJS.ProcessEnv,
  plugin: CatalogPlugin & { sourcePath: string },
): PluginHistoryEntry[] {
  const git = (args: string[], input?: string, maxBuffer = 2 * 1024 * 1024) =>
    execFileSync('git', ['-C', directory, ...args], {
      env,
      input,
      maxBuffer,
      timeout: 15_000,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  const invalid = () => new CatalogError('Cannot verify plugin revision metadata.', 'CATALOG_UNAVAILABLE');
  const root = plugin.sourcePath === '.';
  const manifests = packageManifests.map((file) => (root ? file : `${plugin.sourcePath}/${file}`));
  const paths = [...new Set([...manifests, ...metadataPaths])];
  try {
    const fields = git([
      'log',
      '--first-parent',
      `--max-count=${pluginHistoryDepth}`,
      '--no-show-signature',
      '-z',
      '--format=%H%x00%cI%x00%s',
      plugin.ref,
      '--',
    ])
      .toString('utf8')
      .split('\0');
    if (fields.pop() !== '' || fields.length % 3) throw invalid();
    const history: Omit<PluginHistoryEntry, 'prefix'>[] = [];
    const queries: string[] = [];
    for (let index = 0; index < fields.length; index += 3) {
      const [sha, date, subject] = fields.slice(index, index + 3);
      if (!/^[a-f0-9]{40}$/.test(sha)) throw invalid();
      history.push({ sha, date, subject, versions: [], tree: '' });
      queries.push(root ? `${sha}^{tree}` : `${sha}:${plugin.sourcePath}`, ...paths.map((path) => `${sha}:${path}`));
    }
    if (!history.length || history[0].sha !== plugin.ref) throw invalid();

    const objects = git(['cat-file', '--batch-check'], `${queries.join('\n')}\n`)
      .toString('utf8')
      .split('\n');
    if (objects.pop() !== '' || objects.length !== queries.length) throw invalid();
    const metadata = new Map<string, number>();
    const snapshots: Map<string, string>[] = [];
    for (const [index, entry] of history.entries()) {
      const start = index * (paths.length + 1);
      const files = new Map<string, string>();
      snapshots.push(files);
      const tree = /^([a-f0-9]{40}) tree \d+$/.exec(objects[start]);
      if (!tree) {
        history.length = index;
        break;
      }
      entry.tree = tree[1];
      for (const [offset, path] of paths.entries()) {
        const info = /^([a-f0-9]{40}) blob (\d+)$/.exec(objects[start + offset + 1]);
        if (!info) continue;
        const size = Number(info[2]);
        if (size > maxMetadataBytes)
          throw new CatalogError(
            'Plugin revision history contains oversized manifest metadata.',
            'CATALOG_UNAVAILABLE',
          );
        metadata.set(info[1], size);
        files.set(path, info[1]);
      }
    }
    const decoded = new Map<string, unknown>();
    if (metadata.size) {
      const total = [...metadata.values()].reduce((sum, size) => sum + size + 72, 0);
      if (total > maxBatchBytes)
        throw new CatalogError('Plugin revision history exceeds the manifest metadata limit.', 'CATALOG_UNAVAILABLE');
      const objects = git(['cat-file', '--batch'], `${[...metadata.keys()].join('\n')}\n`, maxBatchBytes);
      let offset = 0;
      for (const [sha, size] of metadata) {
        const header = `${sha} blob ${size}\n`;
        if (objects.toString('ascii', offset, offset + header.length) !== header) throw invalid();
        const start = offset + header.length;
        offset = start + size + 1;
        if (objects[offset - 1] !== 10) throw invalid();
        try {
          decoded.set(sha, JSON.parse(utf8.decode(objects.subarray(start, offset - 1))) ?? null);
        } catch {
          decoded.set(sha, null);
        }
      }
      if (offset !== objects.length) throw invalid();
    }
    const name = plugin.id.split('@')[0];
    const changes: typeof history = [];
    let previous: Omit<PluginHistoryEntry, 'prefix'> | undefined;
    for (let index = history.length - 1; index >= 0; index--) {
      const entry = history[index];
      const files = snapshots[index];
      const read = (file: string) => decoded.get(files.get(file) ?? '');
      const versions = new Set(declaredMarketplacePluginVersions(read, name, plugin.sourcePath));
      for (const manifest of manifests) {
        const file = read(manifest);
        if (file && typeof file === 'object' && 'version' in file) {
          const version = declaredPluginVersion(file.version);
          if (version) versions.add(version);
        }
      }
      entry.versions = [...versions].sort();
      if (
        index === 0 ||
        !previous ||
        previous.tree !== entry.tree ||
        previous.versions.join('\0') !== entry.versions.join('\0')
      )
        changes.push(entry);
      previous = entry;
    }
    if (changes.at(-1)?.sha !== plugin.ref) throw invalid();
    changes.reverse();
    const prefixes = uniqueSourceVersionPrefixes(changes);
    return changes.map((entry, index) => ({ ...entry, prefix: prefixes[index] }));
  } catch (error) {
    if (error instanceof CatalogError) throw error;
    throw invalid();
  }
}
