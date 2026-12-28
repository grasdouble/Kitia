import { createSourceInspection } from '../source-inspection/index.js';

function configuredSource(catalogDefinitions, resource) {
  return catalogDefinitions.then((definitions) => {
    const definition = definitions.find(({ name }) => name.toUpperCase() === resource.catalog.toUpperCase());
    if (!definition) throw new Error(`Unknown source catalog: ${resource.catalog}`);
    return definition;
  });
}

function sourceForResource(repositories, resource) {
  let definition;
  const getDefinition = () => (definition ??= configuredSource(repositories.definitions(), resource));
  const external = resource.url || resource.gitSubdir;
  let port;
  async function getPort() {
    if (external) return (port ??= createSourceInspection({}));
    return (port ??= getDefinition().then(async (configured) => {
      const repositoryRoot = await repositories.open(configured, resource.ref ?? resource.sourceRef);
      return createSourceInspection({ repositoryRoot });
    }));
  }
  return {
    async inspect(input, ref, report) {
      if (!external && /^[\da-f]{40,64}$/i.test(ref ?? '') && ref !== resource.ref) {
        await repositories.open(await getDefinition(), ref);
      }
      return (await getPort()).inspect(input, ref, report);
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
      return repositories.latest(await getDefinition());
    },
  };
}

function oncePerKey(pending, key, read) {
  if (!pending.has(key)) pending.set(key, read());
  return pending.get(key);
}

export function createCatalogSourceResolver({ catalogDefinitions, readCatalogRepository }) {
  let definitions;
  const opened = new Map();
  const latest = new Map();
  const repositories = {
    definitions: () => (definitions ??= catalogDefinitions.list()),
    open: (definition, ref) =>
      oncePerKey(opened, `${definition.id}:${ref ?? ''}`, () => readCatalogRepository.open(definition, ref)),
    latest: (definition) => oncePerKey(latest, definition.id, () => readCatalogRepository.latest(definition)),
  };
  return (resource) => sourceForResource(repositories, resource);
}
