// A managed resource of a custom catalog is labelled `catalog[folder]`, as in the legacy terminal.

const trimmed = (path) => path.replace(/\/+$/u, '');
const parentOf = (path) => path.slice(0, path.lastIndexOf('/'));
const basename = (path) => path.split('/').at(-1) || '.';

function mappingPath({ kind, path }) {
  const configured = trimmed(path);
  return kind === 'skill' && configured.endsWith('/SKILL.md') ? configured.slice(0, -'/SKILL.md'.length) : configured;
}

// A skill is grouped by the folder holding it under its mapping, another resource by its configured folder.
function skillFolder(sourcePath, mapping, configured) {
  if (sourcePath === configured) {
    const parent = trimmed(mapping.path).endsWith('/SKILL.md') ? parentOf(configured) : '';
    return parent.includes('/') ? parent : configured;
  }
  const [child, ...rest] = sourcePath.slice(configured.length + 1).split('/');
  return rest.length ? `${configured}/${child}` : configured;
}

const names = (mapping, { kind, id }) => kind === mapping.kind && (!mapping.id || mapping.id === id);

function matchedFolder(resource, mapping) {
  if (!names(mapping, resource)) return undefined;
  const { kind, sourcePath } = resource;
  const configured = mappingPath(mapping);
  const exact = sourcePath === configured;
  if (!exact && !sourcePath.startsWith(`${configured}/`)) return undefined;
  if (kind === 'skill') return skillFolder(sourcePath, mapping, configured);
  return exact ? parentOf(configured) || '.' : configured;
}

// The folders of the mappings that cover the resource, the most specific mapping first.
function foldersOf(resource, entries) {
  return [...entries]
    .sort((a, b) => mappingPath(b).length - mappingPath(a).length)
    .map((mapping) => matchedFolder(resource, mapping))
    .filter((folder) => folder !== undefined);
}

// The shortest ending of the path that no other folder of the same kind shares.
function folderLabel(folder, folders) {
  const colliding = [...folders].filter((other) => other !== folder && basename(other) === basename(folder));
  if (!colliding.length) return basename(folder);
  const segments = folder.split('/');
  for (let length = 2; length <= segments.length; length += 1) {
    const suffix = segments.slice(-length).join('/');
    if (colliding.every((other) => other !== suffix && !other.endsWith(`/${suffix}`))) return suffix;
  }
  return `./${folder}`;
}

function coveredResources(resources, { name, entries }) {
  const wanted = name.toUpperCase();
  return resources
    .filter(({ managed, sourcePath, catalog }) => managed && sourcePath && catalog.toUpperCase() === wanted)
    .map((resource) => ({ resource, folders: foldersOf(resource, entries) }))
    .filter(({ folders }) => folders.length);
}

// What is shown only serves lists, searches and filters: what acts on a resource gets the original.
const originals = new WeakMap();

export const unlabelled = (resource) => originals.get(resource) ?? resource;

export function shownAs(resource, changes) {
  const shown = { ...resource, ...changes };
  originals.set(shown, unlabelled(resource));
  return shown;
}

export function relabelled(resource, catalog) {
  return catalog === undefined || catalog === resource.catalog ? resource : shownAs(resource, { catalog });
}

// `other` is the inventory of the other scope: as in the legacy terminal, the folders installed in both scopes
// tell two same-named ones apart.
export function labelInventory(inventory, other) {
  if (!inventory?.catalogs?.length) return inventory;
  const installed = other ? [...inventory.resources, ...other.resources] : inventory.resources;
  const labels = new Map();
  for (const definition of inventory.catalogs) {
    const covered = coveredResources(installed, definition);
    for (const { resource, folders } of covered) {
      const ofKind = covered.filter((other) => other.resource.kind === resource.kind);
      const known = new Set(ofKind.flatMap((other) => other.folders));
      labels.set(resource, `${resource.catalog}[${folderLabel(folders[0], known)}]`);
    }
  }
  return { ...inventory, resources: inventory.resources.map((resource) => relabelled(resource, labels.get(resource))) };
}
