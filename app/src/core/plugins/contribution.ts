import { execFileSync } from 'node:child_process';
import path from 'node:path';

import { isMap, isScalar, isSeq, parseDocument } from 'yaml';

import { contributionGitEnvironment } from '../catalogs/contribution-github.js';
import {
  stageContributionPatch,
  type InstalledContributionFile,
  type PreviousBlob,
} from '../catalogs/contribution-plan.js';
import {
  containsContributionSecret,
  contributionLocalFile,
  type ContributionLocalFile,
} from '../inventory/contribution-files.js';
import { CatalogError } from '../resources/model.js';
import type { PluginClient } from './model.js';

const marketplaceManifests: Record<PluginClient, string[]> = {
  claude: ['.claude-plugin/marketplace.json'],
  copilot: [
    'marketplace.json',
    '.plugin/marketplace.json',
    '.github/plugin/marketplace.json',
    '.claude-plugin/marketplace.json',
  ],
  omp: ['.omp-plugin/marketplace.json', '.claude-plugin/marketplace.json'],
};
const pluginManifests: Record<PluginClient, string[]> = {
  claude: ['.claude-plugin/plugin.json'],
  copilot: ['.plugin/plugin.json', 'plugin.json', '.github/plugin/plugin.json', '.claude-plugin/plugin.json'],
  omp: ['.claude-plugin/plugin.json', 'plugin.json', 'package.json'],
};
const identifier = /^[a-z\d][a-z\d._-]{0,63}$/i;
const versionPattern = /^[a-z\d][a-z\d._+-]{0,127}$/i;
const repositoryPattern = /^([a-z\d][a-z\d-]*\/[a-z\d_.-]+?)(?:\.git)?\/?$/i;
const normalize = (value: string) => value.normalize('NFC').toLowerCase();
const overlaps = (a: string, b: string) => !a || !b || a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
const MAX_FILE = 2 * 1024 * 1024;
const MAX_TOTAL = 8 * 1024 * 1024;

export type PluginContributionRequest = {
  client: PluginClient;
  marketplace: string;
  source: string;
} & ({ action: 'add'; destination: string } | { action: 'update'; plugin: string });

function invalid(message: string): never {
  throw new CatalogError(message, 'INVALID_ARGUMENT');
}

export function githubMarketplaceRepository(source: string): string | undefined {
  const value = source.replace(/^GitHub:\s+/i, '');
  const url = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)(.+)$/i.exec(value);
  if (!url && /\.json$/i.test(value)) return undefined;
  const repository = repositoryPattern.exec(url?.[1] ?? value)?.[1];
  if (!repository || /\/\.{1,2}$/.test(repository)) return undefined;
  return repository;
}

function safePath(value: string) {
  if (
    value
      .split('/')
      .some(
        (part) =>
          !part ||
          part === '.' ||
          part === '..' ||
          /[. ]$/.test(part) ||
          /[\\:\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff<>|?*"]/.test(part) ||
          /^(?:\.git|git~1)$|^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part),
      )
  )
    invalid(`Unsafe plugin contribution path: ${JSON.stringify(value)}`);
  return value;
}

function packagePath(value: string) {
  const relative = safePath(value.replace(/^\.\//, '').replace(/\/$/, ''));
  if (/^(?:\.github|\.claude-plugin|\.omp-plugin|\.plugin)(?:\/|$)/i.test(relative)) {
    invalid('Select a dedicated package directory outside marketplace metadata.');
  }
  return relative;
}

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

function json(text: string | null, file: string) {
  if (text === null) invalid(`Expected a UTF-8 JSON object at ${file}.`);
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    invalid(`Invalid JSON at ${file}.`);
  }
  const result = object(value);
  if (!result) invalid(`Expected a JSON object at ${file}.`);
  const syntax = parseDocument(text, { schema: 'json', prettyErrors: false });
  if (syntax.errors.length || !isMap(syntax.contents)) invalid(`Invalid or ambiguous JSON fields at ${file}.`);
  return { value: result, syntax };
}

type RepositoryFile = ContributionLocalFile & { previous: PreviousBlob };

function packageManifest(client: PluginClient, read: (file: string) => ContributionLocalFile | undefined) {
  let selected: { value: Record<string, unknown>; file: ContributionLocalFile } | undefined;
  if (client === 'copilot') {
    const root = read('plugin.json');
    if (root) {
      const { value } = json(root.text ?? (root.secret ? root.content.toString('utf8') : null), root.source);
      if (typeof value.$schema === 'string' && value.$schema.startsWith('https://agent-plugins.org/')) {
        if (!/^https:\/\/agent-plugins\.org\/schemas\/1\.[01]\.0\/plugin\.schema\.json$/.test(value.$schema)) {
          invalid('This Copilot Agent Plugins schema is not supported.');
        }
        selected = { value, file: root };
      }
    }
  }
  for (const candidate of pluginManifests[client]) {
    if (selected) break;
    const file = read(candidate);
    if (file)
      selected = {
        file,
        value: json(file.text ?? (file.secret ? file.content.toString('utf8') : null), file.source).value,
      };
  }
  if (!selected) invalid(`The plugin directory needs a supported manifest (${pluginManifests[client].join(', ')}).`);
  const {
    value: { name, version, $schema },
    file,
  } = selected;
  const npm = client === 'omp' && file.relative === 'package.json';
  const plainName = typeof name === 'string' && npm ? name.replace(/^@[a-z\d][a-z\d._-]*\//i, '') : name;
  const pattern =
    client === 'claude'
      ? identifier
      : client === 'omp'
        ? /^[a-z\d](?:[a-z\d.-]{0,62}[a-z\d])?$/i
        : typeof $schema === 'string' && $schema.startsWith('https://agent-plugins.org/')
          ? /^[a-z\d](?:[a-z\d.-]{0,62}[a-z\d])?$/
          : /^[a-z\d](?:[a-z\d-]{0,62}[a-z\d])?$/i;
  if (
    typeof plainName !== 'string' ||
    !pattern.test(plainName) ||
    plainName.includes('..') ||
    (client === 'copilot' && plainName.includes('--'))
  )
    invalid(`Invalid plugin name in ${file.source}.`);
  if (
    version !== undefined &&
    (typeof version !== 'string' || !versionPattern.test(version) || version.includes('..'))
  ) {
    invalid(`Invalid plugin version in ${file.source}.`);
  }
  return { name: name as string, id: plainName, version };
}

type GitEntry = { mode: string; type: string; sha: string; size: number; file: string };

function checkoutReader(checkout: string) {
  const options = {
    cwd: checkout,
    env: contributionGitEnvironment(path.join(checkout, '.git')),
    timeout: 15_000,
    maxBuffer: MAX_TOTAL,
  };
  const tree = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
    execFileSync('git', ['ls-tree', '-r', '-t', '-z', '-l', 'HEAD'], options),
  );
  const entries = new Map<string, GitEntry>();
  const aliases = new Set<string>();
  for (const line of tree.split('\0')) {
    if (!line) continue;
    const match = /^(\d+) (\w+) ([a-f0-9]{40}) +([\d-]+)\t([^\0]+)$/.exec(line);
    if (!match) invalid('Cannot verify marketplace repository paths.');
    const [, mode, type, sha, size, file] = match;
    const key = normalize(file);
    if (entries.has(key)) aliases.add(key);
    entries.set(key, { mode, type, sha, size: Number(size), file });
  }
  function get(file: string) {
    const key = normalize(file);
    const entry = entries.get(key);
    if (aliases.has(key) || (entry && entry.file !== file)) invalid(`Ambiguous marketplace path: ${file}`);
    return entry;
  }
  function read(file: string, relative = file): RepositoryFile | undefined {
    for (let folder = path.posix.dirname(file); folder !== '.'; folder = path.posix.dirname(folder)) {
      const ancestor = get(folder);
      if (ancestor && ancestor.type !== 'tree') invalid(`Marketplace path is not a regular directory: ${folder}`);
    }
    const entry = get(file);
    if (!entry) return undefined;
    if (entry.type !== 'blob' || (entry.mode !== '100644' && entry.mode !== '100755') || entry.size > MAX_FILE) {
      invalid(`Expected a regular file of at most 2 MiB at ${file}.`);
    }
    const bytes = execFileSync('git', ['cat-file', 'blob', entry.sha], options);
    const previous: PreviousBlob = { mode: entry.mode, sha: entry.sha };
    return { ...contributionLocalFile(file, relative, bytes, entry.mode === '100755'), previous };
  }
  return { entries, get, read };
}

export function planPluginContribution(
  checkout: string,
  request: PluginContributionRequest,
  repository: string,
  local: ContributionLocalFile[],
) {
  const { client } = request;
  const index = checkoutReader(checkout);
  let manifest: RepositoryFile | undefined;
  for (const candidate of marketplaceManifests[client]) {
    manifest = index.read(candidate);
    if (manifest) break;
  }
  if (!manifest) invalid(`No supported marketplace manifest found (${marketplaceManifests[client].join(', ')}).`);
  const { value, syntax } = json(manifest.text, manifest.source);
  const plugins = syntax.get('plugins', true);
  if (
    value.name !== request.marketplace ||
    typeof object(value.owner)?.name !== 'string' ||
    !isSeq(plugins) ||
    !Array.isArray(value.plugins)
  ) {
    invalid(
      'The marketplace manifest must identify the configured marketplace and contain an owner and plugins array.',
    );
  }
  const byPath = new Map(local.map((file) => [file.relative, file]));
  const metadata = packageManifest(client, (file) => byPath.get(file));
  const selectedName = request.action === 'update' ? request.plugin : metadata.id;
  const pluginRoot = object(value.metadata)?.pluginRoot;
  if (pluginRoot !== undefined && typeof pluginRoot !== 'string') invalid('Invalid marketplace pluginRoot.');
  const prefix =
    pluginRoot && pluginRoot !== '.' && pluginRoot !== './'
      ? safePath(pluginRoot.replace(/^\.\//, '').replace(/\/$/, ''))
      : '';
  const seen = new Set<string>();
  const paths: { name: string; roots: string[] }[] = [];
  let selected: { entry: Record<string, unknown>; position: number; root?: string } | undefined;
  for (const [position, item] of value.plugins.entries()) {
    const entry = object(item);
    if (!entry || typeof entry.name !== 'string' || !identifier.test(entry.name) || seen.has(normalize(entry.name))) {
      invalid('The marketplace contains an invalid or ambiguous plugin entry.');
    }
    const { name, source } = entry;
    seen.add(normalize(name));
    const roots: string[] = [];
    let root: string | undefined;
    if (typeof source === 'string') {
      if (source === '.' || source === './') root = '';
      else if (source.startsWith('./')) {
        root = safePath(source.slice(2).replace(/\/$/, ''));
        if (client === 'omp' && prefix) {
          const fallback = `${prefix}/${root}`;
          const direct = index.get(root);
          roots.push(root, fallback);
          if (!direct) root = fallback;
        }
      } else if (client === 'copilot') {
        root = safePath(source.replace(/\/$/, ''));
        if (prefix) {
          const alternative = `${prefix}/${root}`;
          roots.push(alternative);
          if (normalize(name) === normalize(selectedName) && index.get(alternative))
            invalid(
              `Cannot verify the package source for ${name}: the unprefixed source also resolves under pluginRoot.`,
            );
        }
      } else if (prefix && !source.includes('/')) root = `${prefix}/${safePath(source)}`;
      else invalid(`Unsupported relative source for marketplace plugin ${name}.`);
      roots.push(root);
    } else {
      const remote = object(source);
      if (!remote || typeof remote.source !== 'string') invalid(`Invalid source for marketplace plugin ${name}.`);
      const location = typeof remote.repo === 'string' ? remote.repo : typeof remote.url === 'string' ? remote.url : '';
      if (githubMarketplaceRepository(location)?.toLowerCase() === repository.toLowerCase()) {
        const subdirectory = typeof remote.path === 'string' ? safePath(remote.path.replace(/^\.\//, '')) : '';
        roots.push(subdirectory);
      }
    }
    paths.push({ name, roots });
    if (normalize(name) === normalize(selectedName)) selected = { entry, root, position };
  }

  const destination = request.action === 'add' ? packagePath(request.destination) : selected?.root;
  if (request.action === 'add' && selected)
    invalid(`Marketplace plugin ${selectedName} already exists. Select update explicitly.`);
  if (!destination)
    invalid('Select an existing marketplace entry whose source is a dedicated directory in this repository.');
  packagePath(destination);
  if (
    paths.some(
      ({ name, roots }) =>
        name !== selected?.entry.name && roots.some((root) => overlaps(normalize(root), normalize(destination))),
    )
  ) {
    invalid(`The package path ${destination} overlaps another marketplace plugin.`);
  }
  if (
    Object.values(marketplaceManifests)
      .flat()
      .some((file) => overlaps(normalize(file), normalize(destination)))
  ) {
    invalid('The package path overlaps a marketplace manifest.');
  }
  for (let folder = path.posix.dirname(destination); folder !== '.'; folder = path.posix.dirname(folder)) {
    const entry = index.get(folder);
    if (entry && entry.type !== 'tree') invalid(`Package path is blocked at ${folder}.`);
  }

  const original = new Map<string, RepositoryFile>();
  const target = index.get(destination);
  let manifestContent = manifest.content;
  const text = manifest.text!;
  if (request.action === 'add') {
    if (target) invalid(`The repository already contains ${destination}. Select an unused package directory.`);
    const entry = JSON.stringify({
      name: selectedName,
      source: `./${destination}`,
      ...(metadata.version ? { version: metadata.version } : {}),
    });
    const range = plugins.range;
    if (!range) invalid('Cannot locate the marketplace plugins array.');
    const tail = plugins.items.at(-1);
    const tailRange = isMap(tail) ? tail.range : undefined;
    const insertion = tailRange?.[1] ?? range[0] + 1;
    const padding = tailRange ? text.slice(text.lastIndexOf('\n', tailRange[0] - 1) + 1, tailRange[0]) : '';
    const separator = tailRange
      ? /^[ \t]+$/.test(padding)
        ? `,${text.includes('\r\n') ? '\r\n' : '\n'}${padding}`
        : ', '
      : '';
    manifestContent = Buffer.from(`${text.slice(0, insertion)}${separator}${entry}${text.slice(insertion)}`);
  } else {
    if (target?.type !== 'tree' || !selected) invalid(`The marketplace package directory is missing: ${destination}`);
    let size = 0;
    let count = 0;
    for (const [key, entry] of index.entries) {
      if (!key.startsWith(`${normalize(destination)}/`)) continue;
      if (++count > 512 || !entry.file.startsWith(`${destination}/`))
        invalid('Cannot safely verify every existing package path.');
      safePath(entry.file);
      index.get(entry.file);
      if (entry.type === 'tree') continue;
      if ((size += entry.size) > MAX_TOTAL) invalid('The existing package exceeds the 8 MiB total limit.');
      const relative = entry.file.slice(destination.length + 1);
      original.set(relative, index.read(entry.file, relative)!);
    }
    const baseline = packageManifest(client, (file) => original.get(file));
    if (metadata.name !== baseline.name) invalid(`The edited package name must match ${baseline.name}.`);
    const { version } = selected.entry;
    if (version !== undefined) {
      const node = plugins.items[selected.position];
      const literal = isMap(node) ? node.get('version', true) : undefined;
      if (typeof version !== 'string' || !metadata.version || !isScalar(literal) || !literal.range) {
        invalid('The marketplace entry declares a version. The edited package must declare a supported version too.');
      }
      if (version !== metadata.version) {
        const [start, end] = literal.range;
        manifestContent = Buffer.from(`${text.slice(0, start)}${JSON.stringify(metadata.version)}${text.slice(end)}`);
      }
    }
  }

  const files: InstalledContributionFile[] = [];
  const redacted = new Set<string>();
  const seenPaths = new Map<string, string>();
  for (const file of local) {
    safePath(file.relative);
    const target: string = `${destination}/${file.relative}`;
    for (let part = target; part !== destination; part = path.posix.dirname(part)) {
      const key = normalize(part);
      const other = seenPaths.get(key);
      if (other !== undefined && other !== part) invalid(`Ambiguous package paths: ${part} and ${other}`);
      seenPaths.set(key, part);
      const existing = index.get(part);
      if (existing && (existing.type === 'tree') === (part === target)) {
        invalid(`File/directory replacements are unsupported: ${part}`);
      }
    }
    const previous = original.get(file.relative);
    original.delete(file.relative);
    const executable = process.platform === 'win32' && previous ? previous.executable : file.executable;
    if (previous?.content.equals(file.content) && previous.executable === executable && !file.secret) continue;
    if (previous?.secret) redacted.add(target);
    files.push({ ...file, executable, source: `Package: ${file.source}`, path: target, previous: previous?.previous });
  }
  for (const [relative, before] of original) {
    if (before.secret) redacted.add(before.source);
    files.push({
      ...before,
      text: null,
      source: `Marketplace: ${before.source}`,
      path: `${destination}/${relative}`,
      content: Buffer.alloc(0),
      executable: false,
      deleted: true,
      secret: false,
    });
  }
  if (!manifest.content.equals(manifestContent)) {
    const file = contributionLocalFile(manifest.source, manifest.source, manifestContent, manifest.executable);
    files.push({ ...file, source: `Manifest: ${manifest.source}`, path: manifest.source, previous: manifest.previous });
  }
  if (manifestContent.length > MAX_FILE || files.reduce((total, file) => total + file.content.length, 0) > MAX_TOTAL)
    invalid('The proposal exceeds the 2 MiB file or 8 MiB total limit.');
  if (!files.length) throw new CatalogError('The selected package already matches the marketplace.', 'NO_CHANGES');
  const blocked = files.filter(({ secret }) => secret).map(({ source }) => source);
  const staged = blocked.length ? undefined : stageContributionPatch(checkout, files);
  return {
    id: selectedName,
    destination,
    files,
    blocked,
    staged,
    patch(file: string) {
      const patch = staged?.patches.get(file);
      return patch && !redacted.has(file) && !containsContributionSecret(patch) ? patch : undefined;
    },
  };
}
