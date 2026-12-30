import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, posix, relative, resolve, sep } from 'node:path';

import { spdxExpression } from '@grasdouble/kitia-domain/catalogs';

import { prepareInstruction } from '../installations/instructions.js';
import { readFrontmatter } from './frontmatter.js';
import { declaredMarketplaces, pluginSourcePath } from './plugin-manifests.js';

const RESOURCE_STATUSES = new Set(['experimental', 'stable', 'deprecated']);
const MANIFEST_BYTE_LIMIT = 2 * 1024 * 1024;
const RESOURCE_KINDS = new Set(['skill', 'agent', 'instruction']);

const ROOTS = {
  agent: ['agents', '.agents/agents', '.claude/agents', '.github/agents', '.copilot/agents'],
  instruction: ['instructions', '.agents/instructions', '.claude/rules', '.github/instructions'],
};

function entries(directory) {
  return readdirSync(directory, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name));
}

function validateRelativePath(relative) {
  return (
    relative &&
    !relative.includes('\\') &&
    !relative.startsWith('/') &&
    !relative.split('/').some((part) => !part || part === '.' || part === '..')
  );
}

function isRepositoryChild(root, target) {
  const relativePath = relative(root, target);
  return (
    relativePath !== '' && relativePath !== '..' && !relativePath.startsWith(`..${sep}`) && !isAbsolute(relativePath)
  );
}

function checkedPath(root, relative) {
  if (!validateRelativePath(relative)) throw new Error(`Unsafe source resource path: ${relative}`);
  const base = realpathSync(root);
  const target = resolve(base, ...relative.split('/'));
  if (!isRepositoryChild(base, target)) throw new Error(`Source resource escapes repository: ${relative}`);
  let current = base;
  for (const part of relative.split('/')) {
    current = join(current, part);
    if (!existsSync(current)) throw new Error(`Source resource does not exist: ${relative}`);
    if (lstatSync(current).isSymbolicLink()) throw new Error(`Symbolic links are not allowed: ${relative}`);
  }
  return target;
}

function repositoryPath(root, file) {
  const base = realpathSync(root);
  const target = realpathSync(file);
  if (!isRepositoryChild(base, target)) throw new Error(`Source resource escapes repository: ${file}`);
  return target
    .slice(base.length + 1)
    .split('\\')
    .join('/');
}

// How messages name a file: by its path in the repository, as the user does not know where its clone is.
function displayPath(root, file) {
  return relative(realpathSync(root), file).split(sep).join('/');
}

function resourceDescription(metadata, text, match, id) {
  const rawDescription = metadata.get('description');
  return (
    (typeof rawDescription === 'string' && rawDescription.trim().replace(/\s+/g, ' ')) ||
    text
      .slice(match?.[0].length ?? 0)
      .trim()
      .split('\n')[0]
      ?.replace(/^#\s*/, '')
      .trim() ||
    id
  );
}

function resourceName(metadata, kind, id, path) {
  const rawName = metadata.get('name');
  const name = kind === 'instruction' && (typeof rawName !== 'string' || !rawName.trim()) ? id : rawName;
  if (typeof name !== 'string' || !name.trim()) throw new Error(`${path} must define a non-empty name`);
  return name;
}

function resourceLicense(metadata) {
  const rawLicense = metadata.get('license');
  const status = typeof rawLicense === 'string' && rawLicense.trim() ? rawLicense.trim() : 'not-declared';
  const spdx = spdxExpression(status);
  return { license_status: status, ...(spdx ? { license_spdx: spdx } : {}) };
}

// Another tool can give these fields another meaning, so what is not a Kitia value is ignored.
function resourceMetadata(metadata) {
  const tags = metadata.get('tags');
  const status = metadata.get('status');
  const hasTags = Array.isArray(tags) && tags.every((tag) => typeof tag === 'string');
  return { ...(hasTags ? { tags } : {}), ...(RESOURCE_STATUSES.has(status) ? { status } : {}) };
}

function contentDigest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

/** The digest of each form in which a resource is installed. A skill is known by its Git tree instead. */
export function destinationDigests(kind, bytes, path) {
  if (kind === 'skill') return undefined;
  if (kind === 'agent') return { default: contentDigest(bytes) };
  const { render } = prepareInstruction(bytes, path);
  return {
    applyTo: contentDigest(render('.github/instructions/entry')),
    paths: contentDigest(render('.claude/rules/entry')),
  };
}

// Agents and instructions are named by their file, which can hold any character. An identifier is also a file name.
function resourceId(kind, name) {
  if (kind === 'skill') return name;
  const id = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return id || name;
}

function markdown(root, file, kind, name) {
  const id = resourceId(kind, name);
  const bytes = readFileSync(file);
  const text = bytes.toString('utf8').replace(/^\uFEFF/, '');
  const path = repositoryPath(root, file);
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  const instruction = kind === 'instruction' ? prepareInstruction(bytes, path) : undefined;
  const metadata = instruction?.values ?? readFrontmatter(text, path);
  resourceName(metadata, kind, id, path);
  const digests = destinationDigests(kind, bytes, path);
  return {
    id,
    kind,
    source_path: kind === 'skill' ? posix.dirname(path) : path,
    description: resourceDescription(metadata, text, match, id),
    ...resourceLicense(metadata),
    ...resourceMetadata(metadata),
    ...(digests ? { destination_digests: digests } : {}),
    ...(instruction ? { apply_to: instruction.applyTo } : {}),
  };
}

function markdownFile(root, file, item, kind, suffix, found) {
  if (!item.isFile() || !item.name.toLowerCase().endsWith('.md') || item.name.toLowerCase() === 'readme.md') return;
  const localId = item.name.replace(/\.md$/i, '').replace(suffix, '');
  found.push(markdown(root, file, kind, localId));
}

function visitMarkdown(root, directory, kind, suffix, found) {
  for (const item of entries(directory)) {
    const file = join(directory, item.name);
    if (item.isSymbolicLink()) throw new Error(`Symbolic links are not allowed: ${displayPath(root, file)}`);
    if (item.isDirectory()) visitMarkdown(root, file, kind, suffix, found);
    else markdownFile(root, file, item, kind, suffix, found);
  }
}

function walkMarkdown(root, sourceRoot, kind, suffix) {
  const found = [];
  const target = join(root, ...sourceRoot.split('/'));
  if (existsSync(target)) {
    const safe = checkedPath(root, sourceRoot);
    if (!statSync(safe).isDirectory()) throw new Error(`${sourceRoot} must be a directory`);
    visitMarkdown(root, safe, kind, suffix, found);
  }
  return found;
}

function skillDirectory(root, sourceRoot, idOverride) {
  const skillFile = join(root, ...sourceRoot.split('/'), 'SKILL.md');
  if (!existsSync(skillFile)) return [];
  checkedPath(root, `${sourceRoot}/SKILL.md`);
  return [markdown(root, skillFile, 'skill', idOverride || basename(sourceRoot))];
}

function discoverSkills(root) {
  const directory = join(root, 'skills');
  if (!existsSync(directory)) return [];
  const safe = checkedPath(root, 'skills');
  if (!statSync(safe).isDirectory()) throw new Error('skills must be a directory');
  const found = [];
  const visit = (current, relative) => {
    if (existsSync(join(current, 'SKILL.md'))) {
      found.push(...skillDirectory(root, posix.join('skills', relative), basename(current)));
      return;
    }
    for (const item of entries(current)) {
      if (item.isSymbolicLink()) throw new Error(`Symbolic links are not allowed: ${item.name}`);
      if (item.isDirectory()) visit(join(current, item.name), posix.join(relative, item.name));
    }
  };
  visit(safe, '');
  return found;
}

function pluginText(value) {
  if (typeof value !== 'string') return undefined;
  const text = value.replace(/[\u0000-\u001f\u007f-\u009f]/gu, ' ').trim();
  return text.slice(0, 1024) || undefined;
}

function pluginMetadata(declaration) {
  const { version } = declaration;
  const description = pluginText(declaration.description);
  return {
    ...resourceMetadata(new Map(Object.entries(declaration))),
    ...(typeof version === 'string' && /^[a-z\d][a-z\d._+-]{0,127}$/i.test(version) ? { version } : {}),
    ...(description ? { description } : {}),
  };
}

// A regular file or directory of the repository, reached without a symbolic link.
function repositoryEntry(root, path) {
  let current = root;
  let stat;
  for (const part of path.split('/')) {
    if (stat && !stat.isDirectory()) return null;
    current = join(current, part);
    stat = lstatSync(current, { throwIfNoEntry: false });
    if (!stat) return undefined;
  }
  return stat;
}

function parsedManifest(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

// Undefined for a missing manifest, null for one that cannot be used.
function readManifest(root, path) {
  const stat = repositoryEntry(root, path);
  if (stat === undefined) return undefined;
  return stat?.isFile() && stat.size <= MANIFEST_BYTE_LIMIT ? parsedManifest(join(root, path)) : null;
}

function declaredPlugins(root) {
  const isDirectory = (path) => Boolean(repositoryEntry(root, path)?.isDirectory());
  const marketplaces = declaredMarketplaces((path) => readManifest(root, path));
  const plugins = marketplaces.flatMap(({ client, manifest, declarations }) =>
    declarations.map((declaration) => {
      const sourcePath = pluginSourcePath(declaration, { client, manifest, isDirectory });
      return {
        client,
        id: `${declaration.name}@${manifest.name}`,
        marketplace: manifest.name,
        ...(sourcePath ? { sourcePath } : {}),
        ...pluginMetadata(declaration),
      };
    }),
  );
  return { plugins, marketplaces: [...new Set(marketplaces.map(({ manifest }) => manifest.name))] };
}

function defaultResources(root) {
  return [
    ...discoverSkills(root),
    ...ROOTS.agent.flatMap((sourceRoot) => walkMarkdown(root, sourceRoot, 'agent', /\.agent$/i)),
    ...ROOTS.instruction.flatMap((sourceRoot) => walkMarkdown(root, sourceRoot, 'instruction', /\.instructions$/i)),
  ];
}

function nestedSkills(root, directory, sourcePath, id) {
  const found = [];
  const visit = (current, relative) => {
    for (const item of entries(current)) {
      if (item.isSymbolicLink()) throw new Error(`Symbolic links are not allowed: ${item.name}`);
      if (!item.isDirectory()) continue;
      const path = posix.join(relative, item.name);
      const nested = skillDirectory(root, path, id);
      if (nested.length) found.push(...nested);
      else visit(join(current, item.name), path);
    }
  };
  visit(directory, sourcePath);
  return found;
}

function customSkillResources(root, target, sourcePath, id) {
  const direct = skillDirectory(root, sourcePath, id);
  return direct.length ? direct : nestedSkills(root, target, sourcePath, id);
}

function mappingSourcePath(mapping) {
  return mapping.kind === 'skill' && mapping.path.endsWith('/SKILL.md') ? mapping.path.slice(0, -9) : mapping.path;
}

function customDirectoryResources(root, target, sourcePath, mapping) {
  if (mapping.kind === 'skill') return customSkillResources(root, target, sourcePath, mapping.id);
  const suffix = mapping.kind === 'agent' ? /\.agent$/i : /\.instructions$/i;
  return walkMarkdown(root, sourcePath, mapping.kind, suffix);
}

function customFileResource(root, target, sourcePath, mapping) {
  if (mapping.kind === 'skill' || !target.toLowerCase().endsWith('.md')) return null;
  const suffix = mapping.kind === 'agent' ? /(?:\.agent)?\.md$/i : /(?:\.instructions)?\.md$/i;
  const fallback = basename(target).replace(suffix, '');
  return [markdown(root, target, mapping.kind, mapping.id || fallback)];
}

function customMappingResources(root, mapping) {
  const sourcePath = mappingSourcePath(mapping);
  const target = checkedPath(root, sourcePath);
  const stat = statSync(target);
  if (stat.isDirectory()) return customDirectoryResources(root, target, sourcePath, mapping);
  const fileResource = stat.isFile() ? customFileResource(root, target, sourcePath, mapping) : null;
  if (fileResource) return fileResource;
  throw new Error(`Source resource must be a directory or supported Markdown file: ${sourcePath}`);
}

function mappingPaths(kind, configuredPaths) {
  if (!RESOURCE_KINDS.has(kind)) throw new Error(`Unsupported custom artifact kind: ${kind}`);
  const paths = Array.isArray(configuredPaths) ? configuredPaths : [configuredPaths];
  return paths.map((path) => {
    if (typeof path !== 'string' || !path.trim()) throw new Error(`Invalid custom ${kind} mapping path`);
    return { kind, path };
  });
}

function customMappings(definition) {
  if (Array.isArray(definition.entries) && definition.entries.length > 0) return definition.entries;
  const mappings = definition.mappings ?? {};
  if (mappings === null || typeof mappings !== 'object' || Array.isArray(mappings))
    throw new Error('Custom catalog mappings must be an object');
  return Object.entries(mappings).flatMap(([kind, paths]) => mappingPaths(kind, paths));
}

function configuredResources(root, definition) {
  const setup = definition.setup ?? 'basic';
  if (setup === 'basic') return defaultResources(root);
  if (setup !== 'custom') throw new Error(`Unsupported catalog setup: ${setup}`);
  return customMappings(definition).flatMap((mapping) => customMappingResources(root, mapping));
}

export function discoverConfiguredRepository(root, definition, sourceRef, sourceRepository) {
  const resources = configuredResources(root, definition);
  const { plugins, marketplaces } = declaredPlugins(root);
  return {
    catalog_version: 1,
    catalog_name: definition.name,
    source_repository: sourceRepository,
    source_ref: sourceRef,
    resources,
    ...(plugins.length ? { plugins } : {}),
    ...(marketplaces.length ? { marketplaces } : {}),
  };
}
