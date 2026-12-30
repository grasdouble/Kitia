// The marketplace manifests of each native client, as that client reads them. No file access here.

const manifests = {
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

export const marketplacePaths = [...new Set(Object.values(manifests).flat())];

/**
 * The manifest that each client uses: the first one it finds, even an invalid one, which never gives way to the
 * manifest of another marketplace. `read` returns undefined for a missing file.
 */
export function clientManifests(read) {
  return Object.entries(manifests).flatMap(([client, paths]) => {
    const path = paths.find((candidate) => read(candidate) !== undefined);
    return path === undefined ? [] : [{ client, path, manifest: read(path) }];
  });
}

function isPackagePart(part) {
  if (!part || /[. ]$/.test(part) || /[\\:\u0000-\u001f\u007f-\u009f]/u.test(part)) return false;
  return !/^(?:\.git|git~1)$/i.test(part);
}

function isPackagePath(value) {
  return value.length <= 4096 && value.split('/').every(isPackagePart);
}

const trimmedPath = (path) => path.replace(/^\.\//, '').replace(/\/$/, '');

// The directory in front of the plugins of a marketplace, '' for none, or null when it cannot be used.
function pluginRootPrefix(pluginRoot) {
  if (pluginRoot === undefined || pluginRoot === null) return '';
  if (typeof pluginRoot !== 'string') return null;
  const prefix = trimmedPath(pluginRoot);
  if (prefix === '' || prefix === '.') return '';
  return isPackagePath(prefix) ? prefix : null;
}

// Without `./`, a source is under the plugin root. Copilot reads it from two places: it is only known without a root.
function unprefixedPath(client, path, prefix) {
  if (client === 'copilot') return prefix ? undefined : path;
  return prefix && !path.includes('/') ? `${prefix}/${path}` : undefined;
}

function declaredPath(source, client, pluginRoot) {
  const path = trimmedPath(source);
  const prefix = pluginRootPrefix(pluginRoot);
  if (prefix === null || !isPackagePath(path)) return undefined;
  return source.startsWith('./') ? path : unprefixedPath(client, path, prefix);
}

/** The directory in the repository of a plugin, or undefined when it is elsewhere or not known. */
export function pluginSourcePath({ source }, { client, manifest, isDirectory }) {
  if (source === '.' || source === './') return '.';
  if (typeof source !== 'string') return undefined;
  const path = declaredPath(source, client, manifest.metadata?.pluginRoot);
  return path !== undefined && isDirectory(path) ? path : undefined;
}

function isMarketplace(data) {
  if (typeof data?.name !== 'string' || !identifier.test(data.name) || !Array.isArray(data.plugins)) return false;
  return typeof data.owner?.name === 'string' && Boolean(data.owner.name.trim());
}

function isDeclaration(declaration) {
  if (typeof declaration?.name !== 'string' || !identifier.test(declaration.name)) return false;
  const { source } = declaration;
  return typeof source === 'string' || (source !== null && typeof source === 'object' && !Array.isArray(source));
}

// A name declared twice says nothing certain about either plugin.
function uniqueDeclarations(plugins) {
  const byName = Map.groupBy(plugins.filter(isDeclaration), ({ name }) => name.toLowerCase());
  return [...byName.values()].filter(({ length }) => length === 1).flat();
}

/** The marketplaces of a repository, each with its client and the plugins it declares. */
export function declaredMarketplaces(read) {
  return clientManifests(read)
    .filter(({ manifest }) => isMarketplace(manifest))
    .map(({ client, manifest }) => ({ client, manifest, declarations: uniqueDeclarations(manifest.plugins) }));
}
