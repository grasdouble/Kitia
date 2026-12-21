import { readdir } from 'node:fs/promises';
import { homedir } from 'node:os';

export function resolveInventoryRoot(scope, { cwd = process.cwd(), home = homedir() } = {}) {
  if (scope === 'project') return cwd;
  if (scope === 'user') return home;
  throw new Error(`Unsupported inventory scope: ${scope}`);
}

export function createInventoryDirectory() {
  return {
    async list(path) {
      const entries = await readdir(path, { withFileTypes: true });
      return entries.map((entry) => ({ name: entry.name, isDirectory: entry.isDirectory() }));
    },
  };
}
