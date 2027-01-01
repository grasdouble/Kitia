import { catalogRepositoryId } from '@grasdouble/kitia-domain/catalog-management';
import { groupPluginOffers } from '@grasdouble/kitia-domain/catalogs';

import { commits, repositories, unreadRepository, type SampleRepository, type SampleResource } from './demoData.ts';
import { digests } from './demoFiles.ts';

const clients = ['claude', 'copilot', 'omp'];

// No audit runs in this page, and every report says so.
const auditOf = (files: unknown[]) => ({
  analyzed: 0,
  discovered: files.length,
  complete: false,
  skipped: [{ path: 'the audit', reason: 'the demo runs none, Kitia audits the real source' }],
  findings: [],
});

export function inspectionOf(files: Record<string, string>) {
  const list = Object.entries(files).map(([path, contents]) => ({ path, contents }));
  return { files: list, audit: auditOf(list) };
}

export function repositoryAt(address: string): { repository: string; sample: SampleRepository } {
  const repository = catalogRepositoryId(address);
  return { repository, sample: repositories[repository.toLowerCase()] ?? unreadRepository(repository) };
}

const revisionAt = ({ revisions }: SampleResource, position: number) =>
  revisions[Math.min(position, revisions.length - 1)];

function position(ref: string) {
  const found = commits.findIndex((commit) => commit.ref === ref);
  if (found < 0) throw new Error(`The demo has no commit ${ref}.`);
  return found;
}

/** The files of the package of a plugin, for every client that takes it. */
export function pluginFiles({ name, description, version }: { name: string; description: string; version: string }) {
  const directory = `plugins/${name}`;
  return {
    [`${directory}/.claude-plugin/plugin.json`]: `${JSON.stringify({ name, description, version }, null, 2)}\n`,
    [`${directory}/commands/${name}.md`]: `---\ndescription: ${description}\n---\n\nSample command of the demo.\n`,
  };
}

const isMapped = (resource: SampleResource, entries: { kind: string; path: string }[]) =>
  !entries.length ||
  entries.some(({ kind, path }) => kind === resource.kind && `${resource.path}/`.startsWith(`${path}/`));

function indexOf(definition: any, at: number) {
  const { repository, sample } = repositoryAt(definition.url);
  const { ref } = commits[at];
  const source = { catalog: definition.name, ref };
  const resources = sample.resources
    .filter((resource) => isMapped(resource, definition.entries))
    .map((resource) => {
      const { kind, id, description, license, path } = resource;
      const slash = path.lastIndexOf('/');
      const place = kind === 'skill' ? [path, 'SKILL.md'] : [path.slice(0, slash), path.slice(slash + 1)];
      return {
        ...source,
        kind,
        id,
        name: id,
        description,
        licenseStatus: license,
        sourceRepository: repository,
        sourceRef: ref,
        path: place[0],
        entry: place[1],
        ...digests(resource, revisionAt(resource, at)),
      };
    });
  const plugins = sample.plugins.flatMap((plugin) =>
    clients.map((client) => ({
      ...source,
      ...plugin,
      kind: 'plugin',
      client,
      id: `${plugin.name}@${sample.marketplace}`,
      marketplace: sample.marketplace,
      repository,
      packagePath: `plugins/${plugin.name}`,
    })),
  );
  return definition.entries.length ? resources : [...resources, ...plugins];
}

function countOf(index: any[]) {
  const plugins = index.filter(({ kind }) => kind === 'plugin');
  return index.length - plugins.length + groupPluginOffers(plugins).length;
}

/** The ports of the catalogs and of their sources, over the sample repositories. */
export function createDemoCatalogs() {
  const catalogIdForName = (name: string) => name.toUpperCase();
  const definitions = ['Toolkit', 'Team'].map((name) => ({
    id: catalogIdForName(name),
    name,
    url: `https://github.com/grasdouble/demo-${name.toLowerCase()}`,
    setup: 'basic',
    entries: [] as { kind: string; path: string }[],
  }));
  const indexes = new Map<string, any[]>();
  const index = (definition: any, at = 0) => {
    indexes.set(definition.id, indexOf(definition, at));
    return { resources: countOf(indexes.get(definition.id)!) };
  };
  for (const definition of definitions) index(definition, repositoryAt(definition.url).sample.indexedAt);
  const defined = (id: string) => definitions.find((definition) => definition.id === id)!;
  const sampleOf = (resource: any) => {
    const { sample } = repositoryAt(`https://github.com/${resource.repository ?? resource.sourceRepository}`);
    if (resource.kind === 'plugin') return sample.plugins.find(({ name }) => name === resource.name)!;
    return sample.resources.find(({ kind, id }) => kind === resource.kind && id === resource.id)!;
  };

  return {
    catalogIdForName,
    catalogDefinitions: {
      list: async () => [...definitions],
      async add(definition: any) {
        definitions.push(definition);
      },
      async edit(id: string, changes: any) {
        const edited = { ...defined(id), ...changes };
        definitions[definitions.indexOf(defined(id))] = { ...edited, id: catalogIdForName(edited.name) };
      },
      async remove(id: string) {
        definitions.splice(definitions.indexOf(defined(id)), 1);
      },
    },
    catalogFiles: {
      index: async (definition: any) => index(definition),
      async release() {},
      async forget({ id }: any) {
        indexes.delete(id);
      },
    },
    catalogRegistryIndex: {
      refresh: async (id: string) => index(defined(id)),
      async status(id: string) {
        const entries = indexes.get(id)!;
        const current = entries.every(({ ref }) => ref === commits[0].ref);
        return { freshness: current ? 'current' : 'outdated', resourceCount: countOf(entries) };
      },
    },
    catalogIndex: {
      async read() {
        const resources = definitions.flatMap(({ id }) => indexes.get(id)!);
        return { resources, unavailable: [], empty: [] };
      },
    },
    resourceCount: (id: string) => countOf(indexes.get(id)!),
    source: {
      async inspect(resource: any, ref: string) {
        const sample = sampleOf(resource);
        const at = position(ref);
        const files = 'revisions' in sample ? revisionAt(sample, at) : pluginFiles(sample);
        return { ref, sourceTree: JSON.stringify(files), ...inspectionOf(files) };
      },
      latest: async () => commits[0],
      async list(resource: any) {
        const sample = sampleOf(resource);
        const count = 'revisions' in sample ? sample.revisions.length : 1;
        // A resource with one version was added by the first commit.
        return count === 1 ? commits.slice(-1) : commits;
      },
      async listPluginRevisions(resource: any) {
        const { ref, date, message } = commits.at(-1)!;
        return [{ sha: ref, prefix: ref.slice(0, 7), date, subject: message, versions: [resource.version] }];
      },
    },
  };
}
