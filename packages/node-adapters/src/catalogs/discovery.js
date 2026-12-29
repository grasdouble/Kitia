import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, posix, relative, resolve, sep } from 'node:path';

import { spdxExpression } from '@grasdouble/kitia-domain/catalogs';
import { parse } from 'yaml';

import { prepareInstruction } from '../installations/instructions.js';

const RESOURCE_STATUSES = new Set(['experimental', 'stable', 'deprecated']);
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

function parseMetadata(match) {
  const parsed = match ? parse(match[1]) : {};
  if (parsed === null) return new Map();
  if (typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Resource frontmatter must be a mapping');
  return new Map(Object.entries(parsed));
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

function validApplyTo(applyTo) {
  return (
    applyTo === undefined ||
    typeof applyTo === 'string' ||
    (Array.isArray(applyTo) && applyTo.every((pattern) => typeof pattern === 'string'))
  );
}

function resourceName(metadata, kind, id, file) {
  const rawName = metadata.get('name');
  const name = kind === 'instruction' && (typeof rawName !== 'string' || !rawName.trim()) ? id : rawName;
  if (typeof name !== 'string' || !name.trim()) throw new Error(`${file} must define a non-empty name`);
  return name;
}

function resourceLicense(metadata) {
  const rawLicense = metadata.get('license');
  const status = typeof rawLicense === 'string' && rawLicense.trim() ? rawLicense.trim() : 'not-declared';
  const spdx = spdxExpression(status);
  return { license_status: status, ...(spdx ? { license_spdx: spdx } : {}) };
}

function resourceMetadata(metadata) {
  const tags = metadata.get('tags');
  const status = metadata.get('status');
  if (tags !== undefined && (!Array.isArray(tags) || tags.some((tag) => typeof tag !== 'string')))
    throw new Error('Resource tags must be an array of strings');
  if (status !== undefined && !RESOURCE_STATUSES.has(status)) throw new Error('Invalid resource status');
  return { ...(tags === undefined ? {} : { tags }), ...(status === undefined ? {} : { status }) };
}

function contentDigest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function destinationDigests(kind, bytes, path) {
  if (kind === 'skill') return {};
  if (kind === 'agent') return { destination_digests: { default: contentDigest(bytes) } };
  const { render } = prepareInstruction(bytes, path);
  return {
    destination_digests: {
      applyTo: contentDigest(render('.github/instructions/entry')),
      paths: contentDigest(render('.claude/rules/entry')),
    },
  };
}

function markdown(root, file, kind, id) {
  const bytes = readFileSync(file);
  const text = bytes.toString('utf8');
  const path = repositoryPath(root, file);
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  const metadata = parseMetadata(match);
  resourceName(metadata, kind, id, file);
  const applyTo = metadata.get('applyTo') ?? metadata.get('apply-to');
  if (!validApplyTo(applyTo)) throw new Error(`${file} has invalid applyTo frontmatter`);
  return {
    id,
    kind,
    source_path: kind === 'skill' ? posix.dirname(path) : path,
    description: resourceDescription(metadata, text, match, id),
    ...resourceLicense(metadata),
    ...resourceMetadata(metadata),
    ...destinationDigests(kind, bytes, path),
    ...(applyTo === undefined ? {} : { apply_to: applyTo }),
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
    if (item.isSymbolicLink()) throw new Error(`Symbolic links are not allowed: ${file}`);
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

function validMarketplace(data) {
  return (
    typeof data?.name === 'string' &&
    /^[a-z\d][a-z\d._-]{0,63}$/i.test(data.name) &&
    Array.isArray(data.plugins) &&
    typeof data.owner?.name === 'string' &&
    Boolean(data.owner.name)
  );
}

function validPluginDeclaration(declaration) {
  return declaration && typeof declaration.name === 'string' && /^[a-z\d][a-z\d._-]{0,63}$/i.test(declaration.name);
}

function pluginSourcePath(root, declaration) {
  const source = typeof declaration.source === 'string' ? declaration.source : undefined;
  if (source === '.' || source === './') return '.';
  const packageSource = source?.replace(/^\.\//, '');
  return packageSource &&
    packageSource !== source &&
    packageSource.split('/').every((part) => part && part !== '.' && part !== '..') &&
    existsSync(join(root, ...packageSource.split('/')))
    ? packageSource
    : undefined;
}

function pluginMetadata(declaration) {
  return {
    ...resourceMetadata(new Map(Object.entries(declaration))),
    ...(typeof declaration.version === 'string' && /^[a-z\d][a-z\d._+-]{0,127}$/i.test(declaration.version)
      ? { version: declaration.version }
      : {}),
    ...(typeof declaration.description === 'string' && declaration.description.trim()
      ? { description: declaration.description.trim().slice(0, 1024) }
      : {}),
  };
}

function addManifestPlugins(root, client, marketplace, declarations, plugins) {
  const seen = new Set();
  for (const declaration of declarations) {
    if (!validPluginDeclaration(declaration)) continue;
    const key = declaration.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const sourcePath = pluginSourcePath(root, declaration);
    plugins.push({
      client,
      id: `${declaration.name}@${marketplace}`,
      marketplace,
      ...(sourcePath ? { sourcePath } : {}),
      ...pluginMetadata(declaration),
    });
  }
}

function readManifest(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function loadMarketplace(root, client, relative) {
  const file = join(root, ...relative.split('/'));
  if (!existsSync(file)) return null;
  const data = readManifest(file);
  return validMarketplace(data) ? data : null;
}

function declaredPlugins(root) {
  const plugins = [];
  const marketplaces = new Set();
  const manifests = [
    ['claude', '.claude-plugin/marketplace.json'],
    ['copilot', 'marketplace.json'],
    ['copilot', '.plugin/marketplace.json'],
    ['copilot', '.github/plugin/marketplace.json'],
    ['copilot', '.claude-plugin/marketplace.json'],
    ['omp', '.omp-plugin/marketplace.json'],
    ['omp', '.claude-plugin/marketplace.json'],
  ];
  for (const [client, relative] of manifests) {
    const data = loadMarketplace(root, client, relative);
    if (!data) continue;
    marketplaces.add(data.name);
    addManifestPlugins(root, client, data.name, data.plugins, plugins);
  }
  return { plugins, marketplaces: [...marketplaces] };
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
