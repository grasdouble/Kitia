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

function createCatalogDefinitions(filePath) {
  return {
    list: () => readDefinitions(filePath),
    async add(definition) {
      const definitions = await readDefinitions(filePath);
      if (definitions.some(({ id }) => id === definition.id))
        throw new Error(`Catalog already exists: ${definition.id}`);
      definitions.push({ ...definition });
      await writeDefinitions(filePath, definitions);
      return definitions;
    },
    async edit(id, changes) {
      const definitions = await readDefinitions(filePath);
      const index = definitions.findIndex((definition) => definition.id === id);
      if (index < 0) throw new Error(`Unknown catalog: ${id}`);
      definitions[index] = { ...definitions[index], ...changes };
      await writeDefinitions(filePath, definitions);
      return definitions;
    },
    async remove(id) {
      const definitions = await readDefinitions(filePath);
      requireCatalog(definitions, id);
      const remaining = definitions.filter((definition) => definition.id !== id);
      await writeDefinitions(filePath, remaining);
      return remaining;
    },
  };
}

function createCatalogIndex(filePath, refreshIndex, readStatus) {
  return {
    async refresh(id) {
      const definition = requireCatalog(await readDefinitions(filePath), id);
      return refreshIndex(definition);
    },
    async status(id) {
      const definition = requireCatalog(await readDefinitions(filePath), id);
      return readStatus(definition);
    },
  };
}

export function createCatalogManagementAdapter({ filePath, refreshIndex, readStatus }) {
  const catalogDefinitions = createCatalogDefinitions(filePath);
  const catalogIndex = createCatalogIndex(filePath, refreshIndex, readStatus);
  return { catalogDefinitions, catalogIndex };
}
