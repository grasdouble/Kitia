import { useEffect, useMemo, useState } from 'react';

import type { CatalogSnapshot, InstallationTargets, InventorySnapshot } from '../../application/snapshot.js';
import type { InstallationScope } from '../../core/installations/model.js';
import { inventoryCatalogLabels } from '../../core/inventory/view.js';
import { pluginClients, type CatalogPlugin, type PluginInventory } from '../../core/plugins/model.js';
import { catalogCandidateLabel, filterCatalogResources } from '../../core/resources/catalog-view.js';
import type { CatalogResource } from '../../core/resources/model.js';
import {
  catalogPluginState,
  catalogPluginSummary,
  groupCatalogPlugins,
  matchesCatalogPlugin,
  type CatalogPluginGroup,
} from '../../presentation/catalog-plugins.js';
import { CatalogPluginInstallDialog } from './catalog-plugin-install.js';
import { InspectionDialog } from './inspection.js';
import { InstallDialog } from './install.js';
import { InventoryActionDialog } from './inventory-action.js';
import { PageLoader } from './page-loader.js';
import { ResourceFilters, resourceFilterOptions, useResourceFilters } from './resource-filters.js';
import { RevisionHistory } from './revision-history.js';
import { readSessionJson } from './session-api.js';
import { SessionDialog } from './session-dialog.js';

type CatalogSession = {
  inventory: InventorySnapshot;
  targets: InstallationTargets;
  token: string;
  onInstalled: (inventory: InventorySnapshot) => void;
  onPluginsChanged: () => void;
  onBack: () => void;
};

export function BrowseCatalog(session: CatalogSession) {
  const { token } = session;
  const [snapshot, setSnapshot] = useState<CatalogSnapshot>();
  const [plugins, setPlugins] = useState<CatalogPlugin[]>([]);
  const [pluginError, setPluginError] = useState<string>();
  const [pluginInventory, setPluginInventory] = useState<PluginInventory | null>();
  const [pluginInventoryRefresh, setPluginInventoryRefresh] = useState(0);
  const [error, setError] = useState<string>();
  useEffect(() => {
    const controller = new AbortController();
    void readSessionJson<CatalogSnapshot>('/api/catalog', token, controller.signal).then(
      setSnapshot,
      (failure: unknown) => {
        if (!controller.signal.aborted)
          setError(failure instanceof Error ? failure.message : 'Could not load the catalogs.');
      },
    );
    void readSessionJson<CatalogPlugin[]>('/api/catalog/plugins', token, controller.signal).then(
      setPlugins,
      (failure: unknown) => {
        if (!controller.signal.aborted)
          setPluginError(failure instanceof Error ? failure.message : 'Could not load catalog plugins.');
      },
    );
    return () => controller.abort();
  }, [token]);
  useEffect(() => {
    if (!plugins.length) {
      setPluginInventory(undefined);
      return;
    }
    const controller = new AbortController();
    setPluginInventory(undefined);
    void readSessionJson<PluginInventory>('/api/plugins', token, controller.signal).then(
      (inventory) => {
        if (!controller.signal.aborted) setPluginInventory(inventory);
      },
      () => {
        if (!controller.signal.aborted) setPluginInventory(null);
      },
    );
    return () => controller.abort();
  }, [plugins, token, pluginInventoryRefresh]);
  if (!snapshot) return error ? <p role="alert">{error}</p> : <PageLoader label="Loading catalog resources…" />;
  return (
    <CatalogResources
      snapshot={snapshot}
      plugins={plugins}
      pluginError={pluginError}
      pluginInventory={pluginInventory}
      onPluginInstalled={() => {
        session.onPluginsChanged();
        setPluginInventoryRefresh((value) => value + 1);
      }}
      {...session}
    />
  );
}

const resourceKey = ({ catalog, kind, id }: CatalogResource) => `${catalog}:${kind}:${id}`;

function CatalogResources({
  snapshot,
  plugins,
  pluginError,
  pluginInventory,
  onPluginInstalled,
  onBack,
  inventory,
  targets,
  token,
  onInstalled,
}: CatalogSession & {
  snapshot: CatalogSnapshot;
  plugins: CatalogPlugin[];
  pluginError?: string;
  pluginInventory?: PluginInventory | null;
  onPluginInstalled: () => void;
  onBack: () => void;
}) {
  const [selection, setSelection] = useState<CatalogResource>();
  const [pluginSelection, setPluginSelection] = useState<CatalogPluginGroup>();
  const [installingPlugin, setInstallingPlugin] = useState<CatalogPlugin>();
  const [inspectingPlugin, setInspectingPlugin] = useState<{ plugin: CatalogPluginGroup; revision?: string }>();
  const [pluginRevisions, setPluginRevisions] = useState<CatalogPluginGroup>();
  const [dialog, setDialog] = useState<
    | { kind: 'preview' | 'revisions' }
    | { kind: 'install'; revision?: string }
    | { kind: 'replace'; revision: string; scope: InstallationScope }
  >();
  const { filters, set } = useResourceFilters();
  const [sort, setSort] = useState<'default' | 'name' | 'catalog'>('default');
  const { resources, catalogs, warnings } = snapshot;
  const labels = useMemo(() => {
    const result = inventoryCatalogLabels(resources, catalogs);
    for (const resource of resources) result.set(resource, catalogCandidateLabel(resource, result));
    return result;
  }, [resources, catalogs]);
  const options = useMemo(() => {
    const base = resourceFilterOptions(resources, labels);
    return {
      ...base,
      kind: [...new Set([...base.kind, ...(plugins.length ? ['plugin'] : [])])].sort(),
      catalog: [...new Set([...base.catalog, ...plugins.map(({ catalog }) => catalog)])].sort(),
    };
  }, [resources, labels, plugins]);
  const installed = useMemo(() => {
    const scopes = new Map<string, Set<string>>();
    for (const resource of inventory.resources) {
      if (!resource.scope || resource.managed === false) continue;
      const key = resourceKey(resource);
      const entries = scopes.get(key);
      if (entries) entries.add(resource.scope);
      else scopes.set(key, new Set([resource.scope]));
    }
    return scopes;
  }, [inventory.resources]);
  const partial = inventory.errors.some(({ scope }) => scope === 'project' || scope === 'user');
  const installation = (resource: CatalogResource) => {
    const scopes = installed.get(resourceKey(resource));
    if (scopes?.has('project')) return scopes.has('user') ? 'Project and user' : 'Project';
    if (scopes?.has('user')) return 'User';
    return partial ? 'Unknown' : 'Not installed';
  };
  const filtered = filterCatalogResources(resources, filters.query, filters.catalog, filters.kind, catalogs, {
    license: filters.license === 'all' ? undefined : filters.license,
    labels,
  });
  const visible = useMemo(
    () =>
      sort === 'default'
        ? filtered
        : [...filtered].sort((a, b) => {
            const byName = sort === 'name' ? a.id.localeCompare(b.id) : 0;
            const catalogName =
              sort === 'catalog' ? catalogCandidateLabel(a, labels).localeCompare(catalogCandidateLabel(b, labels)) : 0;
            return byName || catalogName || a.id.localeCompare(b.id);
          }),
    [filtered, labels, sort],
  );
  const pluginGroups = useMemo(() => groupCatalogPlugins(plugins), [plugins]);
  const pluginVisible = useMemo(() => {
    const entries = pluginGroups.filter(
      (group) =>
        (filters.kind === 'all' || filters.kind === 'plugin') &&
        (filters.catalog === 'all' || filters.catalog === group.catalog) &&
        filters.license === 'all' &&
        matchesCatalogPlugin(group, filters.query),
    );
    return sort === 'default'
      ? entries
      : [...entries].sort(
          (a, b) => (sort === 'catalog' ? a.catalog.localeCompare(b.catalog) : 0) || a.id.localeCompare(b.id),
        );
  }, [filters.catalog, filters.kind, filters.license, filters.query, pluginGroups, sort]);
  const activePlugin =
    pluginSelection && pluginVisible.some((group) => group.key === pluginSelection.key)
      ? pluginVisible.find((group) => group.key === pluginSelection.key)
      : !visible.length
        ? pluginVisible[0]
        : undefined;
  const selected = activePlugin ? undefined : selection && visible.includes(selection) ? selection : visible[0];
  const query =
    selected?.catalog && selected.source_repository && selected.source_path && selected.source_ref
      ? new URLSearchParams({
          catalog: selected.catalog,
          kind: selected.kind,
          id: selected.id,
          ref: selected.source_ref,
        })
      : undefined;
  return (
    <section aria-label="Browse resources">
      {warnings.length ? (
        <ul className="warnings panel" aria-label="Catalog warnings">
          {warnings.map(({ catalog, message }) => (
            <li key={catalog}>{message}</li>
          ))}
        </ul>
      ) : null}
      {partial ? <p>Some installed scopes are unavailable. Check Inventory for details.</p> : null}
      {pluginError ? <p role="alert">{pluginError}</p> : null}
      <ResourceFilters
        filters={filters}
        set={set}
        options={options}
        sort={sort}
        sortOptions={[
          { value: 'default', label: 'Default' },
          { value: 'name', label: 'Name' },
          { value: 'catalog', label: 'Catalog' },
        ]}
        onSortChange={(value) => setSort(value as typeof sort)}
      />
      <div className="resource-actions">
        <button type="button" onClick={onBack}>
          Back to Inventory
        </button>
      </div>
      <div className="workspace">
        <section className="panel resource-list" aria-labelledby="catalog-heading">
          <h2 id="catalog-heading">Catalog resources and plugins</h2>
          <p role="status" className="result-count">
            {visible.length + pluginVisible.length} of {resources.length + pluginGroups.length} catalog entries
          </p>
          {visible.length || pluginVisible.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Resource</th>
                    <th scope="col">Kind</th>
                    <th scope="col">Catalog</th>
                    <th scope="col">Installation</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((resource) => (
                    <tr
                      key={resourceKey(resource)}
                      data-selected={selected === resource}
                      onClick={() => {
                        setSelection(resource);
                        setPluginSelection(undefined);
                      }}
                    >
                      <th scope="row">
                        <button type="button" className="row-button" aria-pressed={selected === resource}>
                          {resource.id}
                        </button>
                      </th>
                      <td>
                        <span className="resource-kind">{resource.kind}</span>
                      </td>
                      <td>{labels.get(resource)}</td>
                      <td>{installation(resource)}</td>
                    </tr>
                  ))}
                  {pluginVisible.map((group) => (
                    <tr
                      key={group.key}
                      data-selected={activePlugin?.key === group.key}
                      onClick={() => {
                        setPluginSelection(group);
                        setSelection(undefined);
                      }}
                    >
                      <th scope="row">
                        <button type="button" className="row-button" aria-pressed={activePlugin?.key === group.key}>
                          {group.id}
                        </button>
                      </th>
                      <td>
                        <span className="resource-kind">Plugin</span>
                      </td>
                      <td>{group.catalog}</td>
                      <td>{catalogPluginSummary(group, pluginInventory)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>
              {pluginError
                ? 'Catalog plugins could not be loaded.'
                : resources.length || plugins.length
                  ? 'No resources match the current filters.'
                  : catalogs.length
                    ? 'The configured catalogs contain no resources.'
                    : 'No catalogs are configured. Add a catalog in the dashboard or with the CLI.'}
            </p>
          )}
        </section>
        {activePlugin ? (
          <aside className="panel details" aria-labelledby="catalog-plugin-heading">
            <p className="details-title">Details</p>
            <p className="eyebrow">Plugin</p>
            <h2 id="catalog-plugin-heading">{activePlugin.id}</h2>
            <p>{activePlugin.description || 'No description available.'}</p>
            <dl className="detail-fields">
              <div>
                <dt>Catalog</dt>
                <dd>{activePlugin.catalog}</dd>
              </div>
              <div>
                <dt>Pinned source</dt>
                <dd>
                  <code>
                    {activePlugin.repository}
                    {activePlugin.sourcePath ? `/${activePlugin.sourcePath}` : ''}@{activePlugin.ref}
                  </code>
                </dd>
              </div>
            </dl>
            <button type="button" onClick={() => setInspectingPlugin({ plugin: activePlugin })}>
              Preview / audit
            </button>
            {activePlugin.sourcePath ? (
              <button type="button" onClick={() => setPluginRevisions(activePlugin)}>
                Revisions
              </button>
            ) : null}
            <h3>Client installation status</h3>
            <ul>
              {activePlugin.targets.map((target) => {
                const state = catalogPluginState(target, pluginInventory);
                return (
                  <li key={`${target.client}:${target.id}:${target.marketplace}`}>
                    <strong>{pluginClients[target.client]}</strong>: {state.text}{' '}
                    <button
                      type="button"
                      aria-label={`Review install for ${pluginClients[target.client]}`}
                      onClick={() => setInstallingPlugin(target)}
                    >
                      Review install
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>
        ) : null}
        {selected ? (
          <aside className="panel details" aria-labelledby="catalog-selection-heading">
            <p className="details-title">Details</p>
            <p className="eyebrow">{selected.kind}</p>
            <h2 id="catalog-selection-heading">{selected.id}</h2>
            <p>{selected.description || 'No description available.'}</p>
            {query ? (
              <div className="resource-actions">
                <button className="primary-action" type="button" onClick={() => setDialog({ kind: 'install' })}>
                  Install
                </button>
                <button type="button" onClick={() => setDialog({ kind: 'preview' })}>
                  Preview / audit
                </button>
                <button type="button" onClick={() => setDialog({ kind: 'revisions' })}>
                  Revisions
                </button>
              </div>
            ) : null}
            <dl className="detail-fields">
              <div>
                <dt>Catalog</dt>
                <dd>{labels.get(selected)}</dd>
              </div>
              <div>
                <dt>License</dt>
                <dd>
                  {selected.license_spdx ||
                    (selected.license_status === 'not-declared' ? 'Not declared' : selected.license_status) ||
                    'Not declared'}
                </dd>
              </div>
              <div>
                <dt>Installed in</dt>
                <dd>{installation(selected)}</dd>
              </div>
              <div>
                <dt>Pinned source</dt>
                <dd>
                  <code>
                    {selected.source_repository && selected.source_path && selected.source_ref
                      ? `${selected.source_repository}/${selected.source_path}@${selected.source_ref}`
                      : 'Unavailable'}
                  </code>
                </dd>
              </div>
              {selected.tags?.length ? (
                <div>
                  <dt>Tags</dt>
                  <dd>{selected.tags.join(' · ')}</dd>
                </div>
              ) : null}
              {selected.status ? (
                <div>
                  <dt>Status</dt>
                  <dd>{selected.status}</dd>
                </div>
              ) : null}
              {selected.source_path ? (
                <div>
                  <dt>Source path</dt>
                  <dd>
                    <code>{selected.source_path}</code>
                  </dd>
                </div>
              ) : null}
              {selected.category ? (
                <div>
                  <dt>Category</dt>
                  <dd>{selected.category}</dd>
                </div>
              ) : null}
              {selected.use_when ? (
                <div>
                  <dt>Use when</dt>
                  <dd>{selected.use_when}</dd>
                </div>
              ) : null}
              {selected.example ? (
                <div>
                  <dt>Example</dt>
                  <dd>{selected.example}</dd>
                </div>
              ) : null}
              {selected.prerequisites?.length ? (
                <div>
                  <dt>Prerequisites</dt>
                  <dd>{selected.prerequisites.join(' · ')}</dd>
                </div>
              ) : null}
              {selected.owner ? (
                <div>
                  <dt>Owner</dt>
                  <dd>{selected.owner}</dd>
                </div>
              ) : null}
              {selected.expected_output ? (
                <div>
                  <dt>Expected output</dt>
                  <dd>{selected.expected_output}</dd>
                </div>
              ) : null}
              {selected.limitations?.length ? (
                <div>
                  <dt>Limitations</dt>
                  <dd>{selected.limitations.join(' · ')}</dd>
                </div>
              ) : null}
              {selected.deprecation_reason ? (
                <div>
                  <dt>Deprecation</dt>
                  <dd>{selected.deprecation_reason}</dd>
                </div>
              ) : null}
              {selected.replacement ? (
                <div>
                  <dt>Replacement</dt>
                  <dd>{selected.replacement}</dd>
                </div>
              ) : null}
              {(selected.apply_to || selected.applyTo)?.length ? (
                <div>
                  <dt>Applies to</dt>
                  <dd>{(selected.apply_to || selected.applyTo)!.join(' · ')}</dd>
                </div>
              ) : null}
            </dl>
          </aside>
        ) : null}
      </div>
      {query && selected && dialog?.kind === 'preview' ? (
        <InspectionDialog
          title={selected.id}
          subtitle={`Pinned catalog source · ${selected.source_ref}`}
          endpoint={`/api/catalog/preview?${query}`}
          token={token}
          onClose={() => setDialog(undefined)}
        />
      ) : null}
      {query && selected && dialog?.kind === 'revisions' ? (
        <SessionDialog
          title={selected.id}
          subtitle="Source revisions"
          closeLabel="Close revisions"
          onClose={() => setDialog(undefined)}
        >
          <p>
            Catalog pin: <code>{query.get('ref')}</code>
          </p>
          <p>
            GitHub history for{' '}
            <code>{selected.kind === 'skill' ? `${selected.source_path}/SKILL.md` : selected.source_path}</code>.
          </p>
          <RevisionHistory
            endpoint={`/api/catalog/revisions?${query}`}
            catalogPin={query.get('ref')!}
            token={token}
            onSelect={(revision) => setDialog({ kind: 'install', revision })}
          />
        </SessionDialog>
      ) : null}
      {query && selected && dialog?.kind === 'install' ? (
        <InstallDialog
          resource={selected}
          selector={query}
          revision={dialog.revision}
          onReplace={(scope, revision) => setDialog({ kind: 'replace', scope, revision })}
          inventory={inventory}
          targets={targets}
          token={token}
          onInstalled={onInstalled}
          onClose={() => setDialog(undefined)}
        />
      ) : null}
      {query && selected && dialog?.kind === 'replace' ? (
        <InventoryActionDialog
          action="update"
          selector={{
            scope: dialog.scope,
            catalog: query.get('catalog')!,
            kind: selected.kind,
            id: selected.id,
            managed: true,
          }}
          initialRevision={dialog.revision}
          target={targets[dialog.scope]}
          token={token}
          onChanged={onInstalled}
          onClose={() => setDialog(undefined)}
        />
      ) : null}
      {inspectingPlugin ? (
        <InspectionDialog
          title={inspectingPlugin.plugin.id}
          subtitle={`Catalog plugin · ${inspectingPlugin.plugin.catalog} · ${inspectingPlugin.revision ?? inspectingPlugin.plugin.ref}`}
          auditScope="Static audit of the selected package revision. Dependencies were not fetched and no code was run."
          endpoint={`/api/catalog/plugin-preview?${new URLSearchParams({
            catalog: inspectingPlugin.plugin.catalog,
            id: inspectingPlugin.plugin.id,
            ref: inspectingPlugin.plugin.ref,
            path: inspectingPlugin.plugin.sourcePath ?? '',
            ...(inspectingPlugin.revision ? { revision: inspectingPlugin.revision } : {}),
          })}`}
          token={token}
          onClose={() => setInspectingPlugin(undefined)}
        />
      ) : null}
      {pluginRevisions ? (
        <SessionDialog
          title={pluginRevisions.id}
          subtitle="Source revisions"
          closeLabel="Close revisions"
          onClose={() => setPluginRevisions(undefined)}
        >
          <p>
            Catalog pin: <code>{pluginRevisions.ref}</code>
          </p>
          <p>
            GitHub history for <code>{pluginRevisions.sourcePath}</code>.
          </p>
          <RevisionHistory
            endpoint={`/api/catalog/plugin-revisions?${new URLSearchParams({
              catalog: pluginRevisions.catalog,
              id: pluginRevisions.id,
              ref: pluginRevisions.ref,
              path: pluginRevisions.sourcePath!,
            })}`}
            catalogPin={pluginRevisions.ref}
            token={token}
            showVersions
            actionLabel="Inspect revision"
            onSelect={(revision) => {
              setPluginRevisions(undefined);
              setInspectingPlugin({ plugin: pluginRevisions, revision });
            }}
          />
        </SessionDialog>
      ) : null}
      {installingPlugin ? (
        <CatalogPluginInstallDialog
          plugin={installingPlugin}
          token={token}
          onInstalled={onPluginInstalled}
          onClose={() => setInstallingPlugin(undefined)}
        />
      ) : null}
    </section>
  );
}
