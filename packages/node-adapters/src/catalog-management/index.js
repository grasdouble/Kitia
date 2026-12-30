import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

function missingDefinitions(error) {
  if (error.code === 'ENOENT') return [];
  throw error;
}

async function readDefinitions(filePath) {
  try {
    return JSON.parse(await readFile(filePath, 'utf8'));
  } catch (error) {
    return missingDefinitions(error);
  }
}

async function writeDefinitions(filePath, definitions) {
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(definitions, null, 2)}\n`, 'utf8');
}

function requireCatalog(definitions, id) {
  const definition = definitions.find((item) => item.id === id);
  if (!definition) throw new Error(`Unknown catalog: ${id}`);
  return definition;
}

function createCatalogDefinitions({ read, write, exclusive = (apply) => apply() }) {
  return {
    list: read,
    add: (definition) =>
      exclusive(async () => {
        const definitions = await read();
        if (definitions.some(({ id }) => id === definition.id))
          throw new Error(`Catalog already exists: ${definition.id}`);
        definitions.push({ ...definition });
        await write(definitions);
        return definitions;
      }),
    edit: (id, changes) =>
      exclusive(async () => {
        const definitions = await read();
        const index = definitions.findIndex((definition) => definition.id === id);
        if (index < 0) throw new Error(`Unknown catalog: ${id}`);
        definitions[index] = { ...definitions[index], ...changes };
        await write(definitions);
        return definitions;
      }),
    remove: (id) =>
      exclusive(async () => {
        const definitions = await read();
        requireCatalog(definitions, id);
        const remaining = definitions.filter((definition) => definition.id !== id);
        await write(remaining);
        return remaining;
      }),
  };
}

function createCatalogIndex(read, refreshIndex, readStatus) {
  return {
    async refresh(id) {
      const definition = requireCatalog(await read(), id);
      return refreshIndex(definition);
    },
    async status(id) {
      const definition = requireCatalog(await read(), id);
      return readStatus(definition);
    },
  };
}

export function createCatalogManagementAdapter({ filePath, refreshIndex, readStatus, storage }) {
  const store = storage ?? {
    read: () => readDefinitions(filePath),
    write: (definitions) => writeDefinitions(filePath, definitions),
  };
  const catalogDefinitions = createCatalogDefinitions(store);
  const catalogIndex = createCatalogIndex(store.read, refreshIndex, readStatus);
  return { catalogDefinitions, catalogIndex };
}

export { readImportText } from './import-file.js';
export { createCatalogWorkspace } from './workspace.js';
export { createCatalogSourceResolver } from './source.js';
