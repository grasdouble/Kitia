// The files of an inspection as the preview shows them. No rendering here.

function parentOf(path) {
  return path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
}

const isSkillFile = (path) => /(?:^|\/)SKILL\.md$/.test(path);
const depth = (path) => path.split('/').length;

// The skill itself, or the first file of anything else.
function mainFile(paths) {
  return paths.filter(isSkillFile).sort((left, right) => depth(left) - depth(right))[0] ?? paths[0];
}

function pluginRoot({ id, repository, sourceRepository, packagePath }, ref) {
  const base = packagePath && packagePath !== '.' ? packagePath : '';
  const name = [repository ?? sourceRepository, base].filter(Boolean).join('/') || id;
  return { base, root: ref ? `${name}@${ref}` : name };
}

// The directory the tree starts from, and its name.
function rootOf({ kind, id }, { scope, files, offer, resource, ref, root, packagePath }) {
  if (scope) return { base: '', root: 'local installations' };
  // An offer of a marketplace names its package itself.
  if (root) return { base: packagePath === '.' ? '' : packagePath, root };
  if (kind === 'plugin') return pluginRoot({ ...resource, ...offer, id }, ref);
  const base = parentOf(mainFile(files.map(({ path }) => path)) ?? '');
  return { base, root: kind === 'skill' ? base.slice(base.lastIndexOf('/') + 1) || id : id };
}

// `{ root, files, main }`, with paths under the root and the name of the file to open first.
export function previewModel(resource, inspection) {
  const { base, root } = rootOf(resource, inspection);
  const prefix = base && `${base}/`;
  // As in the legacy TUI, the line break that ends a file of an offered skill is not one more line.
  const offeredSkill = resource.kind === 'skill' && !inspection.scope;
  const files = inspection.files.map(({ path, contents }) => ({
    path: path.startsWith(prefix) ? path.slice(prefix.length) : path,
    contents: offeredSkill ? contents?.replace(/\r?\n$/, '') : contents,
  }));
  return { root, files, main: mainFile(files.map(({ path }) => path)) };
}

export function previewTitle({ catalog, kind, id }) {
  return `SOURCE PREVIEW · ${catalog || 'source'} / ${kind}:${id}`;
}

// An installed copy records its `sourcePath`, and a resource of a catalog its `path` and `entry`.
function sourceFile({ kind, sourceRepository, sourcePath, path = sourcePath, entry = kind === 'skill' && 'SKILL.md' }) {
  return [sourceRepository, path === '.' ? '' : path, entry].filter(Boolean).join('/');
}

// What could not be read: the file, its repository and its revision, then why.
export function sourceFailure(resource, chosen, { message }) {
  const { kind, sourceRepository, ref } = resource;
  if (!sourceRepository || kind === 'plugin') return message;
  return `Cannot retrieve pinned source file ${sourceFile(resource)}@${chosen ?? ref}: ${message}`;
}

// Why the commits of a resource could not be listed.
export function historyFailure(resource, { message }) {
  if (!resource.sourceRepository) return message;
  return `Cannot list GitHub commit history for ${sourceFile(resource)}: ${message}`;
}
