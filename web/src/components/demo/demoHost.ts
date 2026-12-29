import {
  addIndexedCatalog,
  addIndexedPreset,
  editIndexedCatalog,
  exportCatalogConfiguration,
  getCatalogStatuses,
  importIndexedCatalogs,
  refreshAllCatalogs,
  refreshCatalog,
  removeIndexedCatalog,
} from '@grasdouble/kitia-application/catalog-management';
import { assessCatalogSnapshot, matchInstalledResource } from '@grasdouble/kitia-application/catalogs';
import {
  applyReviewedCatalogResourceLifecycle,
  inferDestinations,
  installCatalogResource,
  installedLockResource,
  reviewCatalogResourceLifecycle,
} from '@grasdouble/kitia-application/installations';
import {
  applyReviewedUnmanagedArtifactRemoval,
  reviewUnmanagedArtifactRemoval,
} from '@grasdouble/kitia-application/inventory';
import {
  inspectSource,
  listPluginSourceRevisions,
  listSourceRevisions,
} from '@grasdouble/kitia-application/source-inspection';
import { CATALOG_PRESETS } from '@grasdouble/kitia-domain/catalog-management';
import { groupPluginOffers } from '@grasdouble/kitia-domain/catalogs';
import { githubMarketplaceRepository } from '@grasdouble/kitia-domain/plugins';

import { createDemoCatalogs, inspectionOf } from './demoCatalogs.ts';
import { createDemoMarketplace } from './demoClients.ts';
import { createDemoContributions } from './demoContributions.ts';
import { commits, localNotes, repositories } from './demoData.ts';
import { createDemoFiles, createDemoInventory, roots } from './demoFiles.ts';

type Scope = keyof typeof roots;

const identity = ({ catalog, kind, id, client, packagePath }: any) =>
  JSON.stringify([catalog, kind, id, client ?? null, packagePath ?? null]);

function entryOf(entries: any[], id: string) {
  const entry = entries.find((resource) => identity(resource) === id);
  if (!entry) throw new Error('Resource not found in the demo. Refresh and try again.');
  return entry;
}

const keyed = (resource: any) => ({ ...resource, key: identity(resource) });

// What the dashboard says instead of what Kitia does: no audit runs here, and no source is verified.
const statements = {
  installAudit: 'This demo runs no audit, and installs without one. Kitia itself audits the source first.',
  installSafeguards: 'This demo runs no audit, and only changes this page. --force is not used.',
  readingPlugin: 'Loading sample plugin sources…',
};

/**
 * What the dashboard of the demo asks its host. The rules are those of Kitia: the use cases of `kitia-application` run
 * over ports that only hold sample data in the memory of the page. Each call starts from the same samples.
 */
export async function createDemoHost(version: string) {
  const catalogs = createDemoCatalogs();
  const files = createDemoFiles();
  const inventory = createDemoInventory(files);
  const ports = { source: catalogs.source, files };
  const registry = { ...catalogs, catalogIndex: catalogs.catalogRegistryIndex };
  const reviews = new Map<string, any>();
  let reviewed = 0;

  const indexed = async (id: string) => entryOf((await catalogs.catalogIndex.read()).resources, id);
  const inspect = (scope: Scope) => inventory.inspect({ root: roots[scope] });
  const installed = async (id: string, scope: Scope) => entryOf(await inspect(scope), id);
  const named = async (kind: string, id: string) =>
    (await catalogs.catalogIndex.read()).resources.find((resource) => resource.kind === kind && resource.id === id)!;
  const remember = (review: any) => {
    const token = String((reviewed += 1));
    reviews.set(token, review);
    return token;
  };
  const take = (token: string) => {
    const review = reviews.get(token);
    reviews.delete(token);
    if (!review) throw new Error('Review expired. Review the current files before confirming again.');
    return review;
  };

  async function customCatalogs() {
    const definitions = await catalogs.catalogDefinitions.list();
    return definitions.filter(({ setup }) => setup === 'custom').map(({ name, entries }) => ({ name, entries }));
  }

  async function catalogListing(entries: any[]) {
    const resources = [...(await inspect('project')), ...(await inspect('user'))];
    const order = (await catalogs.catalogDefinitions.list()).map(({ id }) => id);
    return {
      catalogs: entries
        .map((catalog) => ({
          ...catalog,
          installedCount: resources.filter((resource) => resource.catalog === catalog.name).length,
          installedCountPartial: false,
        }))
        .sort((left, right) => order.indexOf(left.id) - order.indexOf(right.id)),
      installedCountUnavailableScopes: [],
      presets: CATALOG_PRESETS,
      unavailable: [],
    };
  }

  // What a request changes. Another revision of an installed resource replaces its copies.
  async function selected({ operation, id, installedId, scope, ref, destinations }: any) {
    if (operation === 'uninstall') return { operation, resource: installedLockResource(await installed(id, scope)) };
    const source = await indexed(id);
    const copy = installedId
      ? await installed(installedId, scope)
      : ref && (await inspect(scope)).find((resource) => resource.managed && identity(resource) === id);
    if (!copy) return { operation, resource: { ...source, destinations } };
    return { operation: 'update', resource: { ...source, destinations: inferDestinations(copy) } };
  }

  const actions = {
    session: async () => ({ roots, version, firstRun: false }),
    migrations: async () => [],
    availableVersion: async () => ({ status: 'current' }),
    checkVersion: async () => ({ status: 'current' }),
    async requestUpdate() {
      throw new Error('The demo has nothing to update.');
    },

    async browse() {
      const { resources } = await catalogs.catalogIndex.read();
      const plugins = resources.filter(({ kind }) => kind === 'plugin').map(keyed);
      return {
        resources: resources.filter(({ kind }) => kind !== 'plugin').map(keyed),
        pluginGroups: groupPluginOffers(plugins),
        catalogs: await customCatalogs(),
      };
    },
    async inventory({ scope }: { scope: Scope }) {
      const [resources, snapshot] = [await inspect(scope), await catalogs.catalogIndex.read()];
      assessCatalogSnapshot(resources, snapshot);
      return {
        resources: resources.map((resource: any) => {
          const source = resource.managed ? matchInstalledResource(resource, snapshot.resources) : undefined;
          return {
            ...keyed(resource),
            name: resource.id,
            licenseStatus: source?.licenseStatus,
            description:
              source?.description ?? (resource.managed ? undefined : 'Sample skill that Kitia did not install.'),
            sourceKey: source && identity(source),
            // The sample repositories only exist in this page: a link to one would be dead.
            sourceUnpublished: resource.managed && Object.hasOwn(repositories, resource.sourceRepository.toLowerCase()),
            updateAvailable: resource.issues.length === 1 && resource.issues[0].code === 'UPDATE_AVAILABLE',
          };
        }),
        catalogs: await customCatalogs(),
        unavailable: [],
      };
    },

    async localInspection({ id, scope }: { id: string; scope: Scope }) {
      const resource = await installed(id, scope);
      const disk = files.disks[roots[scope]];
      const contents = Object.fromEntries(resource.paths.map((path: string) => [path, disk.get(path)!]));
      return { resource, scope, ...inspectionOf(contents) };
    },
    sourceInspection: async ({ id, ref }: any) =>
      inspectSource(await indexed(id), { ref, sourceInspection: catalogs.source }),
    async history({ id }: { id: string }) {
      const resource = await indexed(id);
      const list = resource.kind === 'plugin' ? listPluginSourceRevisions : listSourceRevisions;
      return list(resource, { sourceInspection: catalogs.source });
    },

    async review(request: any) {
      const { scope, ref, force } = request;
      const change = await selected(request);
      const review: any = await reviewCatalogResourceLifecycle(
        { ...change, root: roots[scope as Scope], scope, ref, force: force === true && change.operation === 'update' },
        ports,
      );
      const { paths, expected, replacements } = review;
      return {
        token: remember({ apply: () => applyReviewedCatalogResourceLifecycle(review, ports) }),
        resource: change.resource,
        scope,
        ref: review.sourceRef,
        paths,
        audit: review.audit,
        auditBlocked: false,
        modified: review.modified,
        unchanged:
          change.operation === 'update' &&
          paths.every((path: string) => replacements[path]?.contents.toString() === expected[path]),
      };
    },
    async reviewRemoval({ id, scope }: { id: string; scope: Scope }) {
      const root = roots[scope];
      const resource = await installed(id, scope);
      const unmanagedArtifacts = {
        reviewUnmanaged: async ({ paths }: any) => paths,
        async removeUnmanaged({ paths }: any) {
          for (const path of files.disks[root].keys())
            if (paths.some((target: string) => path.startsWith(`${target}/`))) files.disks[root].delete(path);
          return { removed: paths };
        },
      };
      const review = await reviewUnmanagedArtifactRemoval(
        { scope, root, kind: resource.kind, id: resource.id },
        { installedInventory: inventory, unmanagedArtifacts },
      );
      const apply = () => applyReviewedUnmanagedArtifactRemoval(review, { unmanagedArtifacts });
      const details = { resource, scope, paths: review.paths };
      return { ...details, token: remember({ apply, details }) };
    },
    confirmRemoval({ token }: { token: string }) {
      const review = take(token);
      return { ...review.details, token: remember(review) };
    },
    apply: async ({ token }: { token: string }) => take(token).apply(),
    cancel({ token }: { token: string }) {
      reviews.delete(token);
      return null;
    },

    catalogs: async () => catalogListing((await getCatalogStatuses({}, registry)).catalogs),
    async listedCatalogs() {
      const definitions = await catalogs.catalogDefinitions.list();
      return catalogListing(
        definitions.map((definition) => ({
          ...definition,
          freshness: 'checking',
          resourceCount: catalogs.resourceCount(definition.id),
        })),
      );
    },
    catalogAdd: (definition: object) => addIndexedCatalog(definition, registry),
    catalogPreset: ({ id }: { id: string }) => addIndexedPreset(id, registry),
    catalogEdit: ({ id, changes }: { id: string; changes: object }) => editIndexedCatalog(id, changes, registry),
    catalogRemove: ({ id }: { id: string }) => removeIndexedCatalog(id, registry),
    catalogRefresh: ({ id }: { id: string }) => refreshCatalog(id, registry),
    catalogRefreshAll: () => refreshAllCatalogs({}, registry),
    catalogExport: () => exportCatalogConfiguration({}, registry),
    catalogImport: (configuration: object) => importIndexedCatalogs(configuration, registry),
    async copyText(text: string) {
      if (!navigator.clipboard) throw new Error('The browser only gives a secure page access to the clipboard.');
      await navigator.clipboard.writeText(text);
    },
  };

  const entryPaths = (paths: string[]) => paths.filter((path) => path.endsWith('/SKILL.md'));
  const copiesOf = async ({ kind, id, scope }: any) =>
    (await inspect(scope)).filter((resource) => resource.kind === kind && resource.id === id);
  const marketplace = createDemoMarketplace(catalogs.catalogIndex.read);
  const clients = marketplace.marketplaceClients;
  const contributions = createDemoContributions({
    catalogs: catalogs.catalogDefinitions.list,
    async marketplace({ client, marketplace: name }) {
      const markets: any[] = await clients[client as keyof typeof clients].listMarketplaces();
      const { source } = markets.find((market) => market.name === name);
      const repository = githubMarketplaceRepository(source);
      if (!repository)
        throw new Error(
          'Select one configured GitHub repository marketplace on its default branch. Local sources, catalog URLs, and pinned or ambiguous registrations are unsupported.',
        );
      return `https://github.com/${repository}`;
    },
    async copies(request) {
      const found: any[] = await copiesOf(request);
      return found.flatMap(({ managed, paths, issues }) =>
        managed
          ? issues.filter(({ code }: any) => code === 'LOCAL_MODIFICATIONS').flatMap((issue: any) => issue.paths)
          : entryPaths(paths),
      );
    },
    async sourcePath(request) {
      const [resource]: any[] = await copiesOf(request);
      return resource?.sourcePath;
    },
    async changes(request) {
      const after = files.disks[roots[request.scope as Scope]].get(request.copy)!;
      if (request.mode === 'unmanaged') return [{ path: `${request.destination}/${request.id}/SKILL.md`, after }];
      const [resource]: any[] = await copiesOf(request);
      return [{ path: `${resource.sourcePath}/SKILL.md`, before: resource.files[request.copy].sha256, after }];
    },
  });

  // The workspace that every session starts from: a skill with an update, one that was edited, an instruction, an agent
  // whose catalog is behind its repository, and a skill that Kitia did not install.
  const seed = async (scope: Scope, kind: string, id: string, destinations: string[], ref?: string) => {
    const resource = await named(kind, id);
    const sourceRef = ref ?? resource.sourceRef;
    await installCatalogResource(
      { root: roots[scope], scope, resource: { ...resource, sourceRef, destinations } },
      ports,
    );
  };
  await seed('user', 'skill', 'code-review', ['standard', 'claude'], commits[1].ref);
  await seed('project', 'skill', 'testing', ['standard']);
  await seed('project', 'instruction', 'typescript', ['copilot', 'claude']);
  await seed('user', 'agent', 'planner', ['claude']);
  const edited = '.agents/skills/testing/SKILL.md';
  const project = files.disks[roots.project];
  project.set(edited, `${project.get(edited)}Name a test after the behavior it protects.\n`);
  files.disks[roots.user].set('.agents/skills/local-notes/SKILL.md', localNotes);

  return { actions, marketplace, contributions, statements };
}
