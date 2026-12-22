import { lstat, readFile, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const INVENTORY_PATH = join('.agents', 'kitia-lock.json');
const CURRENT_VERSION = 1;
const CATALOG = 'grasdouble/Kitia';
const RECORD_FIELDS = new Set([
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

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function invalidInventory() {
  throw new Error(`Invalid installation inventory in ${INVENTORY_PATH}; it was not changed.`);
}

function validPath(path) {
  return (
    typeof path === 'string' &&
    path.length > 0 &&
    !path.includes('\\') &&
    path.split('/').every((part) => part && part !== '.' && part !== '..')
  );
}

function optionalString(value, pattern) {
  return value === undefined || (typeof value === 'string' && pattern.test(value));
}

function validSource(record) {
  return (
    typeof record.source_repository === 'string' &&
    /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(record.source_repository) &&
    validPath(record.source_path) &&
    optionalString(record.source_ref, /^[a-f0-9]{40}$/i)
  );
}

function validOptionalList(list) {
  return list === undefined || (Array.isArray(list) && list.every((value) => typeof value === 'string'));
}

function validOptionalTrees(trees) {
  return trees === undefined || (isObject(trees) && Object.values(trees).every((tree) => typeof tree === 'string'));
}

function validCopies(copies, files) {
  return (
    copies === undefined ||
    (Array.isArray(copies) &&
      copies.length > 0 &&
      new Set(copies).size === copies.length &&
      copies.every((copy) => typeof copy === 'string' && Object.hasOwn(files, copy)))
  );
}

function validFile([relativePath, file]) {
  return (
    validPath(relativePath) &&
    isObject(file) &&
    Object.keys(file).length === 2 &&
    typeof file.sha256 === 'string' &&
    /^[a-f0-9]{64}$/i.test(file.sha256) &&
    typeof file.executable === 'boolean'
  );
}

function validMetadata(record) {
  return (
    validOptionalList(record.apply_to) &&
    (record.license_status === undefined || typeof record.license_status === 'string') &&
    validOptionalTrees(record.checked_catalog_trees) &&
    validOptionalTrees(record.installed_skill_trees)
  );
}

function validFiles(record) {
  if (!isObject(record.files)) return false;
  const files = Object.entries(record.files);
  return files.length > 0 && files.every(validFile) && validCopies(record.verified_skill_copies, record.files);
}

function validRecord(record) {
  return (
    isObject(record) &&
    Object.keys(record).every((field) => RECORD_FIELDS.has(field)) &&
    validSource(record) &&
    validMetadata(record) &&
    validFiles(record)
  );
}

function validateCurrentInventory(inventory) {
  if (
    !isObject(inventory) ||
    Object.keys(inventory).some((key) => !['lock_version', 'catalog', 'sources'].includes(key)) ||
    inventory.lock_version !== CURRENT_VERSION ||
    inventory.catalog !== CATALOG ||
    !isObject(inventory.sources)
  ) {
    invalidInventory();
  }
  for (const [catalog, collections] of Object.entries(inventory.sources)) validateCollections(catalog, collections);
}

function validateCollections(catalog, collections) {
  if (
    !catalog ||
    catalog !== catalog.trim() ||
    /[\/\\:\u0000-\u001f\u007f-\u009f]/u.test(catalog) ||
    !isObject(collections)
  ) {
    invalidInventory();
  }
  for (const [collection, records] of Object.entries(collections)) validateRecords(collection, records);
}

function validateRecords(collection, records) {
  if (!['skills', 'agents', 'instructions'].includes(collection) || !isObject(records)) invalidInventory();
  for (const [id, record] of Object.entries(records)) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || id.length > 64 || !validRecord(record)) invalidInventory();
  }
}

function missingStat(error) {
  if (error.code !== 'ENOENT') throw error;
  return null;
}

async function inventoryFile(root) {
  const directory = join(root, '.agents');
  const directoryStat = await lstat(directory).catch(missingStat);
  if (!directoryStat) return null;
  if (!directoryStat.isDirectory()) throw new Error(`Inventory directory must be a regular directory: ${directory}`);
  const file = join(root, INVENTORY_PATH);
  const fileStat = await lstat(file).catch(missingStat);
  if (!fileStat) return null;
  if (!fileStat.isFile()) throw new Error(`Inventory must be a regular file: ${file}`);
  return file;
}

function parseInventory(text) {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`Cannot parse ${INVENTORY_PATH}: ${error.message}`, { cause: error });
  }
}

function validateInventoryVersion(inventory) {
  const version = isObject(inventory) ? inventory.lock_version : undefined;
  if (version === CURRENT_VERSION) return;
  if (!Number.isSafeInteger(version) || version < 0) invalidInventory();
  if (version > CURRENT_VERSION) {
    throw new Error(
      `Inventory version ${version} is newer than supported version ${CURRENT_VERSION}; it was not changed.`,
    );
  }
  throw new Error(`No migration path is available from inventory version ${version}; it was not changed.`);
}

async function inventoryAt(root) {
  const canonicalRoot = await realpath(root);
  if (!(await stat(canonicalRoot)).isDirectory()) throw new Error(`Inventory target must be a directory: ${root}`);
  const file = await inventoryFile(canonicalRoot);
  if (!file) return { root: canonicalRoot, state: 'missing' };
  const inventory = parseInventory(await readFile(file, 'utf8'));
  validateInventoryVersion(inventory);
  validateCurrentInventory(inventory);
  return { root: canonicalRoot, state: 'current', version: CURRENT_VERSION };
}

export function createInventoryMigrationAdapter() {
  return {
    async inspectTargets(cwd = process.cwd(), home = homedir()) {
      const candidates = [
        { label: 'Project', directory: cwd },
        { label: 'Home', directory: home },
      ];
      const targets = new Map();
      for (const candidate of candidates) {
        const inspected = await inventoryAt(candidate.directory);
        const existing = targets.get(inspected.root);
        if (existing) existing.labels.push(candidate.label);
        else targets.set(inspected.root, { ...inspected, labels: [candidate.label] });
      }
      return [...targets.values()].map(({ labels, ...target }) => ({
        ...target,
        label: labels.length === 2 ? `${labels[0]} and ${labels[1]}` : labels[0],
      }));
    },
  };
}
