import { catalogRepositoryId } from '@grasdouble/kitia-domain/catalog-management';

import { createSourceInspection } from '../source-inspection/index.js';

function configuredSource(catalogDefinitions, resource) {
  return catalogDefinitions.then((definitions) => {
    const definition = definitions.find(({ name }) => name.toUpperCase() === resource.catalog.toUpperCase());
    if (!definition) throw new Error(`Unknown source catalog: ${resource.catalog}`);
    return definition;
  });
}

function sourceForResource(repositories, resource, env) {
  let definition;
  const getDefinition = () => (definition ??= configuredSource(repositories.definitions(), resource));
  const external = resource.url || resource.gitSubdir;
  let port;
  async function getPort() {
    if (external) return (port ??= createSourceInspection({}));
    return (port ??= getDefinition().then(async (configured) => {
      const repositoryRoot = await repositories.open(configured, resource.ref ?? resource.sourceRef, env);
      return createSourceInspection({ repositoryRoot, env });
    }));
  }
  return {
    async inspect(input, ref, report) {
      if (!external && /^[\da-f]{40,64}$/i.test(ref ?? '') && ref !== resource.ref) {
        await repositories.open(await getDefinition(), ref, env);
      }
      return (await getPort()).inspect(input, ref, report);
    },
    // What was installed, by its Git tree or its commit. A catalog name can be used again for another repository.
    async skillFiles({ sourceRepository, ...revision }) {
      const definition = await getDefinition();
      if (catalogRepositoryId(definition.url).toLowerCase() !== sourceRepository.toLowerCase())
        throw new Error(`Catalog ${definition.name} is no longer ${sourceRepository}`);
      const read = async (ref) => {
        const repositoryRoot = await repositories.open(definition, ref, env);
        return createSourceInspection({ repositoryRoot, env }).skillFiles(revision);
      };
      // The clone usually has the tree, also when the recorded commit was rewritten.
      if (revision.tree) return read().catch(() => read(revision.ref));
      return read(revision.ref);
    },
    async skillRevision(...args) {
      const repositoryRoot = await repositories.open(await getDefinition(), undefined, env);
      return createSourceInspection({ repositoryRoot, env }).skillRevision(...args);
    },
    async list(...args) {
      return (await getPort()).list(...args);
    },
    async listStandalone(...args) {
      return (await getPort()).listStandalone(...args);
    },
    async listPluginRevisions(...args) {
      return (await getPort()).listPluginRevisions(...args);
    },
    async latest() {
      return repositories.latest(await getDefinition(), env);
    },
  };
}

function oncePerKey(pending, key, read) {
  if (!pending.has(key)) pending.set(key, read());
  return pending.get(key);
}

// Returns `sourceFor(resource, env)`: `env` is the environment of Git, the one of the process by default.
export function createCatalogSourceResolver({ catalogDefinitions, readCatalogRepository }) {
  let definitions;
  const opened = new Map();
  const latest = new Map();
  const repositories = {
    definitions: () => (definitions ??= catalogDefinitions.list()),
    open: (definition, ref, env) =>
      oncePerKey(opened, `${definition.id}:${ref ?? ''}`, () => readCatalogRepository.open(definition, ref, env)),
    latest: (definition, env) => oncePerKey(latest, definition.id, () => readCatalogRepository.latest(definition, env)),
  };
  return (resource, env) => sourceForResource(repositories, resource, env);
}
