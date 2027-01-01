import { installationDestinations, isResourceId } from '../installations/index.js';

const catalogName = 'grasdouble/Kitia';
const kinds = new Map([
  ['skills', 'skill'],
  ['agents', 'agent'],
  ['instructions', 'instruction'],
]);
const recordFields = new Set([
  'source_repository',
  'source_path',
  'source_ref',
  'checked_catalog_trees',
  'installed_skill_trees',
  'verified_skill_copies',
  'apply_to',
  'license_status',
  'files',
]);
const gitId = /^[a-f0-9]{40}$/i;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const optional = (value, valid) => value === undefined || valid(value);
const isTextList = (value) => Array.isArray(value) && value.every((item) => typeof item === 'string');

function onlyFields(value, fields) {
  return isObject(value) && Object.keys(value).every((field) => fields.has(field));
}

function isSafePath(path) {
  return (
    typeof path === 'string' &&
    !/[\\:\0]/.test(path) &&
    path.split('/').every((part) => part && part !== '.' && part !== '..')
  );
}

function validCatalogName(name) {
  return Boolean(name) && name === name.trim() && !/[/\\:\u0000-\u001f\u007f-\u009f]/u.test(name);
}

// The entries that installing the resource can write, in either scope.
function entryPaths(kind, id) {
  return new Set(
    ['project', 'user'].flatMap((scope) => installationDestinations({ kind, id }, scope).map(({ path }) => path)),
  );
}

function skillDirectory(path) {
  return path.slice(0, -'SKILL.md'.length);
}

// A record of one resource never names the file of something else, whatever the lock comes from: `uninstall` would
// remove it.
function belongsTo(kind, entries, path) {
  if (kind !== 'skill') return entries.has(path);
  return isSafePath(path) && [...entries].some((entry) => path.startsWith(skillDirectory(entry)));
}

function validFile(file) {
  return (
    isObject(file) &&
    typeof file.sha256 === 'string' &&
    /^[a-f0-9]{64}$/.test(file.sha256) &&
    typeof file.executable === 'boolean'
  );
}

function validFiles(kind, entries, files) {
  if (!isObject(files) || !Object.keys(files).length) return false;
  if (kind === 'skill' && ![...entries].some((entry) => Object.hasOwn(files, entry))) return false;
  return Object.entries(files).every(([path, file]) => belongsTo(kind, entries, path) && validFile(file));
}

function validTrees(kind, entries, files) {
  return (trees) =>
    kind === 'skill' &&
    isObject(trees) &&
    Object.entries(trees).every(
      ([path, tree]) =>
        entries.has(path) && Object.hasOwn(files, path) && typeof tree === 'string' && /^[a-f0-9]{40}$/.test(tree),
    );
}

function validCopies(kind, entries, files) {
  return (copies) =>
    kind === 'skill' &&
    isTextList(copies) &&
    copies.length > 0 &&
    new Set(copies).size === copies.length &&
    copies.every((copy) => entries.has(copy) && Object.hasOwn(files, copy));
}

function validSource({ source_repository: repository, source_path: path, source_ref: ref }) {
  return (
    typeof repository === 'string' &&
    /^[\w.-]+\/[\w.-]+$/.test(repository) &&
    isSafePath(path) &&
    optional(ref, (value) => typeof value === 'string' && gitId.test(value))
  );
}

function validSkillMetadata(kind, entries, record) {
  const trees = validTrees(kind, entries, record.files);
  return (
    optional(record.checked_catalog_trees, trees) &&
    optional(record.installed_skill_trees, trees) &&
    optional(record.verified_skill_copies, validCopies(kind, entries, record.files))
  );
}

function validRecord(kind, id, record) {
  if (!isResourceId(id) || !onlyFields(record, recordFields)) return false;
  const entries = entryPaths(kind, id);
  return (
    validSource(record) &&
    validFiles(kind, entries, record.files) &&
    optional(record.apply_to, isTextList) &&
    optional(record.license_status, (value) => typeof value === 'string') &&
    validSkillMetadata(kind, entries, record)
  );
}

function validCollection([collection, records]) {
  const kind = kinds.get(collection);
  return (
    Boolean(kind) && isObject(records) && Object.entries(records).every(([id, record]) => validRecord(kind, id, record))
  );
}

function validSources(sources) {
  return (
    isObject(sources) &&
    Object.entries(sources).every(
      ([catalog, collections]) =>
        validCatalogName(catalog) && isObject(collections) && Object.entries(collections).every(validCollection),
    )
  );
}

/** Whether a version-1 inventory only holds what an installation writes. */
export function isInstallationInventory(lock) {
  return (
    onlyFields(lock, new Set(['lock_version', 'catalog', 'sources'])) &&
    lock.lock_version === 1 &&
    lock.catalog === catalogName &&
    validSources(lock.sources)
  );
}
