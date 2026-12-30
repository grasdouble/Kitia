import { readFile, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';

import { isInstallationInventory } from '@grasdouble/kitia-domain/inventory';

import { LOCK_PATH } from '../installations/lock.js';
import { managedPath, statOrMissing } from '../installations/paths.js';

const CURRENT_VERSION = 1;

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function invalidInventory() {
  throw new Error(`Invalid installation inventory in ${LOCK_PATH}; it was not changed.`);
}

async function inventoryFile(root) {
  const file = await managedPath(root, LOCK_PATH);
  const info = await statOrMissing(file);
  if (!info) return null;
  if (!info.isFile()) throw new Error(`Inventory must be a regular file: ${file}`);
  return file;
}

function parseInventory(text) {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`Cannot parse ${LOCK_PATH}: ${error.message}`, { cause: error });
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
  if (!isInstallationInventory(inventory)) invalidInventory();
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
