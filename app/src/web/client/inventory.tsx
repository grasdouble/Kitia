import { useEffect, useMemo, useState } from 'react';

import type { ContributionSelector } from '../../application/contribution.js';
import type { InventoryMutation } from '../../application/inventory-mutation.js';
import type { InstalledResourceSelector } from '../../application/inventory-preview.js';
import type { SkillUpdatesResult } from '../../application/skill-updates.js';
import type { InventorySnapshot, InventoryWorkspace } from '../../application/snapshot.js';
import type { InstallationScope } from '../../core/installations/model.js';
import {
  filterInventory,
  inventoryCatalogLabels,
  isSkillUpdateAvailable,
  summarizeInventory,
} from '../../core/inventory/view.js';
import {
  pluginClients,
  pluginScopes,
  type NativePlugin,
  type PluginInventory,
  type PluginRequest,
} from '../../core/plugins/model.js';
import type { CatalogResource } from '../../core/resources/model.js';
import {
  matchesInstalledPlugin,
  nativePluginActivation,
  nativePluginScopeLabel,
} from '../../presentation/native-plugin-inventory.js';
import { ContributionDialog } from './contribution.js';
import { InspectionDialog } from './inspection.js';
import { InventoryActionDialog } from './inventory-action.js';
import { InventoryDetails, installationStatus } from './inventory-details.js';
import { PluginActionDialog } from './plugin-action.js';
import { ResourceFilters, resourceFilterOptions, useResourceFilters } from './resource-filters.js';
import { readSessionJson, runSessionMutation } from './session-api.js';
import { SessionDialog } from './session-dialog.js';

export function InventorySummary({ inventory }: { inventory: InventorySnapshot }) {
  const { project, user, current, updates, warnings } = summarizeInventory(inventory.resources);
  const unavailableScopes = new Set(inventory.errors.map(({ scope }) => scope));
  const incomplete = unavailableScopes.has('project') || unavailableScopes.has('user');
  return (
    <dl className="summary" aria-label="Inventory totals">
      {(
        [
          ['user', 'User resources', user],
          ['project', 'Project resources', project],
        ] as const
      ).map(([scope, label, counts]) => (
        <div className="panel" key={scope}>
          <dt>{label}</dt>
          <dd>
            {unavailableScopes.has(scope) ? (
              'Unavailable'
            ) : (
              <>
                <strong>{counts.total}</strong>
                <span>
                  {counts.managed} managed · {counts.total - counts.managed} unmanaged
                </span>
              </>
            )}
          </dd>
        </div>
      ))}
      <div className="panel">
        <dt>Available updates</dt>
        <dd>
          <strong>{updates}</strong>
          <span>
            {current} current · {warnings} warnings{incomplete ? ' · Partial inventory' : ''}
          </span>
        </dd>
      </div>
    </dl>
  );
}

const resourceKey = ({ catalog, kind, id, managed }: CatalogResource) =>
  JSON.stringify([catalog, kind, id, managed !== false]);
const pluginKey = ({ client, id, scope }: NativePlugin) => JSON.stringify(['plugin', client, id, scope]);

function selectorFor(resource: CatalogResource, scope: InstallationScope): InstalledResourceSelector {
  return {
    scope,
    kind: resource.kind,
    id: resource.id,
    catalog: resource.catalog || '',
    managed: resource.managed !== false,
  };
}

export function Inventory({
  data,
  scope,
  target,
  token,
  showUnmanaged,
  onShowUnmanagedChange,
  onChanged,
  onPluginsChanged,
  onRefresh,
  refreshing,
}: {
  data: InventoryWorkspace;
  scope: InstallationScope;
  target: string;
  token: string;
  showUnmanaged: boolean;
  onShowUnmanagedChange: (show: boolean) => void;
  onChanged: (inventory: InventorySnapshot) => void;
  onPluginsChanged: () => void;
  onRefresh: () => Promise<void>;
  refreshing: boolean;
}) {
  const { filters, set } = useResourceFilters();
  const [selection, setSelection] = useState<string>();
  const [preview, setPreview] = useState<CatalogResource>();
  const [contribution, setContribution] = useState<ContributionSelector>();
  const [pluginInventory, setPluginInventory] = useState<PluginInventory>();
  const [pluginError, setPluginError] = useState<string>();
  const [pluginRefreshing, setPluginRefreshing] = useState(false);
  const [pluginAction, setPluginAction] = useState<PluginRequest>();
  const [mutation, setMutation] = useState<{ action: InventoryMutation; selector: InstalledResourceSelector }>();
  const [updates, setUpdates] = useState<
    | { step: 'running'; progress?: string }
    | { step: 'result'; result: SkillUpdatesResult }
    | { step: 'error'; message: string }
  >();
  const { inventory, catalogs } = data;
  const labels = useMemo(() => inventoryCatalogLabels(inventory.resources, catalogs), [inventory.resources, catalogs]);
  const pluginResources = (pluginInventory?.plugins ?? []).filter(
    (plugin) => (plugin.scope === 'project' || plugin.scope === 'local' ? 'project' : 'user') === scope,
  );
  const visiblePlugins =
    (filters.kind === 'all' || filters.kind === 'plugin') && filters.catalog === 'all' && filters.license === 'all'
      ? pluginResources.filter((plugin) => !filters.query || matchesInstalledPlugin(plugin, filters.query))
      : [];
  const resources = useMemo(
    () => inventory.resources.filter((resource) => resource.scope === scope),
    [inventory.resources, scope],
  );
  const options = useMemo(() => {
    const base = resourceFilterOptions(resources, labels);
    return {
      ...base,
      kind: [...new Set([...base.kind, ...(pluginResources.length ? ['plugin'] : [])])].sort(),
    };
  }, [resources, labels, pluginResources.length]);
  const issues = inventory.errors.filter((issue) => issue.scope === scope || issue.scope === 'catalog');
  const visible = filterInventory(
    resources,
    filters.query,
    filters.catalog,
    filters.kind,
    catalogs,
    labels,
    filters.license,
    showUnmanaged,
  );
  const visibleRowCount = visible.length + visiblePlugins.length;
  const totalRowCount = resources.length + pluginResources.length;
  useEffect(() => {
    const controller = new AbortController();
    void readSessionJson<PluginInventory>('/api/plugins', token, controller.signal).then(
      setPluginInventory,
      (failure: unknown) => {
        if (!controller.signal.aborted)
          setPluginError(failure instanceof Error ? failure.message : 'Could not load native plugins.');
      },
    );
    return () => controller.abort();
  }, [token]);
  const selectedResource = visible.find((resource) => resourceKey(resource) === selection);
  const selectedPlugin = selectedResource
    ? undefined
    : (visiblePlugins.find((plugin) => pluginKey(plugin) === selection) ??
      (visible.length ? undefined : visiblePlugins[0]));
  const selected = selectedPlugin ? undefined : (selectedResource ?? visible[0]);
  const onlyHiddenResources =
    !showUnmanaged &&
    !pluginResources.length &&
    resources.length > 0 &&
    resources.every(({ managed }) => managed === false);
  const skillUpdateCount = useMemo(
    () => resources.reduce((count, resource) => count + Number(isSkillUpdateAvailable(resource)), 0),
    [resources],
  );

  async function updateSkills() {
    setUpdates({ step: 'running' });
    try {
      const result = await runSessionMutation<SkillUpdatesResult>(
        '/api/inventory/update-skills',
        token,
        (progress) => setUpdates({ step: 'running', progress }),
        { scope },
      );
      onChanged({ resources: result.resources, errors: result.errors });
      setUpdates({ step: 'result', result });
    } catch (error) {
      setUpdates({
        step: 'error',
        message: error instanceof Error ? error.message : 'The inventory update could not be completed.',
      });
    }
  }
  async function refreshPlugins() {
    setPluginRefreshing(true);
    try {
      setPluginInventory(await readSessionJson<PluginInventory>('/api/plugins', token, AbortSignal.timeout(55_000)));
      setPluginError(undefined);
    } catch (failure) {
      setPluginError(failure instanceof Error ? failure.message : 'Could not refresh native plugins.');
    } finally {
      setPluginRefreshing(false);
    }
  }
  async function refreshInventory() {
    await Promise.all([onRefresh(), refreshPlugins()]);
  }
  return (
    <section aria-label={`${scope === 'project' ? 'Project' : 'User'} inventory`}>
      <p className="target">
        <code>{target}</code>
      </p>
      {issues.length ? (
        <ul className="warnings panel" aria-label="Inventory warnings">
          {issues.map(({ scope, code, message }, index) => (
            <li key={`${scope}:${code}:${index}`}>
              <strong>
                {scope} · {code}
              </strong>
              : {message}
            </li>
          ))}
        </ul>
      ) : null}
      <ResourceFilters filters={filters} set={set} options={options} />
      <div className="inventory-toolbar">
        <label className="inventory-visibility">
          <input
            type="checkbox"
            checked={showUnmanaged}
            onChange={(event) => onShowUnmanagedChange(event.target.checked)}
          />
          Show unmanaged resources
        </label>
        <div className="inventory-bulk-actions">
          <button type="button" disabled={refreshing || pluginRefreshing} onClick={() => void refreshInventory()}>
            Refresh inventory
          </button>
          <button type="button" disabled={!skillUpdateCount || refreshing} onClick={() => void updateSkills()}>
            Update all ({skillUpdateCount})
          </button>
          <small>Updates only eligible managed skills in {scope === 'project' ? 'project' : 'user'} scope.</small>
        </div>
      </div>
      <div className="workspace">
        <section className="panel resource-list" aria-labelledby="installed-heading">
          <h2 id="installed-heading">Installed resources</h2>
          {pluginError ? <p role="alert">Native plugin inventory: {pluginError}</p> : null}
          {pluginInventory?.clients.flatMap((status) =>
            status.issues.map((message) => (
              <p role="alert" key={`${status.client}:${message}`}>
                {pluginClients[status.client]}: {message}
              </p>
            )),
          )}
          {!pluginInventory && !pluginError ? <p role="status">Reading native plugin inventories…</p> : null}
          <p role="status" className="result-count">
            {visibleRowCount} of {totalRowCount} installed resources
          </p>
          {visibleRowCount ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Resource</th>
                    <th scope="col">Kind</th>
                    <th scope="col">Catalog / marketplace</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((resource) => (
                    <tr
                      key={resourceKey(resource)}
                      data-selected={selected === resource}
                      onClick={() => setSelection(resourceKey(resource))}
                    >
                      <th scope="row">
                        <button className="row-button" type="button" aria-pressed={selected === resource}>
                          {resource.id}
                        </button>
                      </th>
                      <td>
                        <span className="resource-kind">{resource.kind}</span>
                      </td>
                      <td>{labels.get(resource) || '—'}</td>
                      <td>{installationStatus(resource)}</td>
                    </tr>
                  ))}
                  {visiblePlugins.map((plugin) => {
                    const scopeLabel = nativePluginScopeLabel(plugin);
                    return (
                      <tr
                        key={pluginKey(plugin)}
                        data-selected={selectedPlugin === plugin}
                        onClick={() => setSelection(pluginKey(plugin))}
                      >
                        <th scope="row">
                          <button className="row-button" type="button" aria-pressed={selectedPlugin === plugin}>
                            {plugin.id} · {pluginClients[plugin.client]}
                            {scopeLabel ? ` · ${scopeLabel}` : ''}
                          </button>
                        </th>
                        <td>
                          <span className="resource-kind">plugin</span>
                        </td>
                        <td>{plugin.marketplace || '—'}</td>
                        <td>{nativePluginActivation(plugin) ?? 'Installed'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : issues.some((issue) => issue.scope === scope) ? (
            <p>Inventory unavailable in this scope.</p>
          ) : (
            <p>
              {onlyHiddenResources
                ? 'Only unmanaged resources are installed in this scope. Select “Show unmanaged resources” to see them.'
                : totalRowCount
                  ? 'No resources match the current filters.'
                  : 'No installed resources in this scope.'}
            </p>
          )}
        </section>
        {selectedPlugin ? (
          <aside className="panel details" aria-labelledby="selection-heading">
            <p className="eyebrow">plugin · {pluginClients[selectedPlugin.client]}</p>
            <h2 id="selection-heading">{selectedPlugin.id}</h2>
            <p>{selectedPlugin.description || 'Native plugin installed by the client.'}</p>
            <div className="resource-actions">
              {selectedPlugin.operations.map((operation) => (
                <button
                  key={operation}
                  type="button"
                  disabled={refreshing || pluginRefreshing}
                  onClick={() =>
                    setPluginAction({
                      client: selectedPlugin.client,
                      operation,
                      target: selectedPlugin.id,
                      scope: pluginScopes(selectedPlugin.client, operation, selectedPlugin).find(
                        (value) => value === selectedPlugin.scope,
                      ),
                    })
                  }
                >
                  {operation}
                </button>
              ))}
            </div>
            <dl className="detail-fields">
              {[
                ['Scope', nativePluginScopeLabel(selectedPlugin) ?? 'Not reported'],
                ['Marketplace', selectedPlugin.marketplace],
                ['Version', selectedPlugin.version],
                ['Activation', nativePluginActivation(selectedPlugin) ?? 'Not reported'],
                ['Status', selectedPlugin.status],
              ]
                .filter(([, value]) => value)
                .map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
            </dl>
          </aside>
        ) : selected ? (
          <InventoryDetails
            resource={selected}
            catalog={labels.get(selected) || '—'}
            onPreview={setPreview}
            onAction={(action) => setMutation({ action, selector: selectorFor(selected, scope) })}
            onContribute={() =>
              setContribution({
                scope,
                kind: selected.kind,
                id: selected.id,
                ...(selected.managed === false ? {} : { installed: true, catalog: selected.catalog }),
              })
            }
          />
        ) : null}
      </div>
      @@
      {pluginAction ? (
        <PluginActionDialog
          request={pluginAction}
          token={token}
          onChanged={() => {
            onPluginsChanged();
            void refreshPlugins();
          }}
          onClose={() => setPluginAction(undefined)}
        />
      ) : null}
      {preview ? (
        <InspectionDialog
          title={preview.id}
          subtitle={`Installed source · ${scope}`}
          endpoint={`/api/inventory/preview?${new URLSearchParams({
            ...selectorFor(preview, scope),
            managed: String(preview.managed !== false),
          })}`}
          token={token}
          onClose={() => setPreview(undefined)}
        />
      ) : null}
      {updates ? (
        <SessionDialog
          title="Update all skills"
          subtitle={`${scope === 'project' ? 'Project' : 'User'} inventory`}
          closeLabel={updates.step === 'running' ? 'Updating' : 'Close update'}
          busy={updates.step === 'running'}
          onClose={() => setUpdates(undefined)}
        >
          <p className="target">
            Only eligible managed skills in {scope === 'project' ? 'project' : 'user'} scope are updated.
          </p>
          {updates.step === 'running' ? (
            <p role="status">{updates.progress || 'Starting skill updates…'}</p>
          ) : updates.step === 'error' ? (
            <p role="alert">{updates.message}</p>
          ) : (
            <>
              <p role={updates.result.failures.length ? 'alert' : 'status'}>
                {updates.result.failures.length
                  ? `Update completed with ${updates.result.failures.length} failure${updates.result.failures.length === 1 ? '' : 's'}.`
                  : 'Update completed.'}
              </p>
              {updates.result.messages.length ? (
                <ul>
                  {updates.result.messages.map((message, index) => (
                    <li key={index}>{message}</li>
                  ))}
                </ul>
              ) : null}
              {updates.result.failures.length ? (
                <ul aria-label="Skill update failures">
                  {updates.result.failures.map(({ scope: failedScope, message }, index) => (
                    <li key={`${failedScope}:${index}`}>
                      {failedScope}: {message}
                    </li>
                  ))}
                </ul>
              ) : null}
              {updates.result.errors.length ? (
                <ul aria-label="Inventory warnings">
                  {updates.result.errors.map(({ scope: errorScope, message }, index) => (
                    <li key={`${errorScope}:${index}`}>
                      {errorScope}: {message}
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          )}
        </SessionDialog>
      ) : null}
      {mutation ? (
        <InventoryActionDialog
          {...mutation}
          target={target}
          token={token}
          onChanged={onChanged}
          onClose={() => setMutation(undefined)}
        />
      ) : null}
      {contribution ? (
        <ContributionDialog selector={contribution} token={token} onClose={() => setContribution(undefined)} />
      ) : null}
    </section>
  );
}
