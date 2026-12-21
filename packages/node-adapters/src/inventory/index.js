import { readdir } from 'node:fs/promises';

export function createInventoryDirectory() {
  return {
    async list(path) {
      const entries = await readdir(path, { withFileTypes: true });
      return entries.map((entry) => ({ name: entry.name, isDirectory: entry.isDirectory() }));
    },
  };
}
