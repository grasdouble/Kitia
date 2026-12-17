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
import { pluginClients, pluginScopes, type PluginInventory, type PluginRequest } from '../../core/plugins/model.js';
import type { CatalogResource } from '../../core/resources/model.js';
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
  onRefresh: () => Promise<void>;
  refreshing: boolean;
}) {
  const { filters, set } = useResourceFilters();
  const [selection, setSelection] = useState<string>();
  const [preview, setPreview] = useState<CatalogResource>();
  const [contribution, setContribution] = useState<ContributionSelector>();
  const [pluginInventory, setPluginInventory] = useState<PluginInventory>();
  const [pluginError, setPluginError] = useState<string>();
  const [pluginAction, setPluginAction] = useState<PluginRequest>();
  const [mutation, setMutation] = useState<{ action: InventoryMutation; selector: InstalledResourceSelector }>();
  const [updates, setUpdates] = useState<
    | { step: 'running'; progress?: string }
    | { step: 'result'; result: SkillUpdatesResult }
    | { step: 'error'; message: string }
  >();
  const { inventory, catalogs } = data;
  const labels = useMemo(() => inventoryCatalogLabels(inventory.resources, catalogs), [inventory.resources, catalogs]);
  const nativeScope = (value: string | undefined) => {
    if (value === 'project' || value === 'local') return 'project';
    return 'user';
  };
  const pluginResources = (pluginInventory?.plugins ?? []).filter((plugin) => nativeScope(plugin.scope) === scope);
  const visiblePlugins = pluginResources.filter((plugin) => {
    const query = filters.query.trim().toLowerCase();
    return (
      (filters.kind === 'all' || filters.kind === 'plugin') &&
      filters.catalog === 'all' &&
      filters.license === 'all' &&
      (!query ||
        [plugin.id, plugin.description, plugin.marketplace, plugin.version, plugin.scope]
          .filter(Boolean)
          .some((value) => value!.toLowerCase().includes(query)))
    );
  });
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
  const selected = visible.find((resource) => resourceKey(resource) === selection) ?? visible[0];
  const onlyHiddenResources =
    !showUnmanaged && resources.length > 0 && resources.every(({ managed }) => managed === false);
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
    try {
      setPluginInventory(await readSessionJson<PluginInventory>('/api/plugins', token, AbortSignal.timeout(55_000)));
      setPluginError(undefined);
    } catch (failure) {
      setPluginError(failure instanceof Error ? failure.message : 'Could not refresh native plugins.');
    }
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
          <button type="button" disabled={refreshing} onClick={() => void onRefresh()}>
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
          <p role="status" className="result-count">
            {visible.length} of {resources.length} resources
          </p>
          {visible.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Resource</th>
                    <th scope="col">Kind</th>
                    <th scope="col">Catalog</th>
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
                </tbody>
              </table>
            </div>
          ) : issues.some((issue) => issue.scope === scope) ? (
            <p>Inventory unavailable in this scope.</p>
          ) : (
            <p>
              {onlyHiddenResources
                ? 'Only unmanaged resources are installed in this scope. Select “Show unmanaged resources” to see them.'
                : resources.length
                  ? 'No resources match the current filters.'
                  : 'No installed resources in this scope.'}
            </p>
          )}
        </section>
        {selected ? (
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
      <section className="panel resource-list" aria-labelledby="native-installed-heading">
        <h2 id="native-installed-heading">Installed native plugins</h2>
        <button type="button" disabled={refreshing} onClick={() => void refreshPlugins()}>
          Refresh plugin inventory
        </button>
        {pluginError ? <p role="alert">{pluginError}</p> : null}
        {!pluginInventory && !pluginError ? <p role="status">Reading native plugin inventories…</p> : null}
        {pluginInventory?.clients.flatMap((status) =>
          status.issues.map((message) => (
            <p role="alert" key={`${status.client}:${message}`}>
              {pluginClients[status.client]}: {message}
            </p>
          )),
        )}
        <p role="status" className="result-count">
          {visiblePlugins.length} of {pluginResources.length} plugins
        </p>
        {visiblePlugins.length ? (
          <ul>
            {visiblePlugins.map((plugin) => (
              <li key={`${plugin.client}:${plugin.id}:${plugin.scope ?? ''}`}>
                <p>
                  <strong>{plugin.id}</strong> · {pluginClients[plugin.client]}
                  {plugin.scope ? ` · ${plugin.scope}` : ' · native scope not reported'}
                  {plugin.version ? ` · ${plugin.version}` : ''}
                  {plugin.enabled === undefined ? '' : plugin.enabled ? ' · Enabled' : ' · Disabled'}
                </p>
                {plugin.description ? <p>{plugin.description}</p> : null}
                {plugin.operations.map((operation) => (
                  <button
                    key={operation}
                    type="button"
                    disabled={refreshing}
                    onClick={() =>
                      setPluginAction({
                        client: plugin.client,
                        operation,
                        target: plugin.id,
                        scope: pluginScopes(plugin.client, operation, plugin).find((scope) => scope === plugin.scope),
                      })
                    }
                  >
                    {operation}
                  </button>
                ))}
              </li>
            ))}
          </ul>
        ) : pluginInventory ? (
          <p>
            {pluginResources.length
              ? 'No plugins match the current filters.'
              : 'No installed native plugins in this scope.'}
          </p>
        ) : null}
      </section>
      {pluginAction ? (
        <PluginActionDialog
          request={pluginAction}
          token={token}
          onChanged={() => void refreshPlugins()}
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
