import { useEffect, useState } from 'react';

import type { CatalogSnapshot } from '../../application/snapshot.js';
import type { checkCatalogFreshness } from '../../core/catalogs/manage.js';
import type { UserCatalog } from '../../core/catalogs/model.js';
import type { CatalogCommand, CatalogCommandResult } from '../catalog-contract.js';
import { CatalogEditor } from './catalog-editor.js';
import { CatalogExport, CatalogImport } from './catalog-transfer.js';
import { PageLoader } from './page-loader.js';
import { postSessionJson, readSessionJson } from './session-api.js';
import { SessionDialog } from './session-dialog.js';

type Dialog =
  | { kind: 'add' | 'import' | 'export' }
  | { kind: 'edit' | 'remove'; catalog: UserCatalog }
  | { kind: 'result'; operation: CatalogCommand['action'] };
type Freshness = Awaited<ReturnType<typeof checkCatalogFreshness>>;

export function CatalogManagement({ token, onChanged }: { token: string; onChanged: () => Promise<void> }) {
  const [snapshot, setSnapshot] = useState<CatalogSnapshot>();
  const [loadError, setLoadError] = useState<string>();
  const [freshness, setFreshness] = useState<{ snapshot: CatalogSnapshot; statuses: Freshness }>();
  const [dialog, setDialog] = useState<Dialog>();
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'default' | 'name' | 'status' | 'resources' | 'installed'>('default');
  const [selectedName, setSelectedName] = useState<string>();
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<Pick<CatalogCommandResult, 'messages' | 'warnings'>>();

  useEffect(() => {
    const controller = new AbortController();
    void readSessionJson<CatalogSnapshot>('/api/catalog', token, controller.signal).then(
      setSnapshot,
      (failure: unknown) => {
        if (!controller.signal.aborted)
          setLoadError(failure instanceof Error ? failure.message : 'Could not load the catalog configuration.');
      },
    );
    return () => controller.abort();
  }, [token]);

  useEffect(() => {
    if (!snapshot?.catalogs.length) return;
    const controller = new AbortController();
    void readSessionJson<Freshness>('/api/catalog/freshness', token, controller.signal).then(
      (statuses) => {
        if (!controller.signal.aborted) setFreshness({ snapshot, statuses });
      },
      () => {
        if (!controller.signal.aborted) setFreshness({ snapshot, statuses: [] });
      },
    );
    return () => controller.abort();
  }, [snapshot, token]);

  function open(next?: Dialog) {
    setError(undefined);
    setDialog(next);
    if (next) setResult(undefined);
  }

  async function submit(command: CatalogCommand) {
    setBusy(true);
    setError(undefined);
    setResult(undefined);
    try {
      const { snapshot, messages, warnings } = await postSessionJson<CatalogCommandResult>(
        '/api/catalog/manage',
        token,
        command,
      );
      setSnapshot(snapshot);
      try {
        await onChanged();
      } catch (failure) {
        warnings.push(
          `The catalog operation finished, but Inventory could not be reloaded: ${failure instanceof Error ? failure.message : 'unknown error'}`,
        );
      }
      setResult({ messages, warnings });
      setDialog({ kind: 'result', operation: command.action });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Catalog operation failed.');
    } finally {
      setBusy(false);
    }
  }

  if (!snapshot) return loadError ? <p role="alert">{loadError}</p> : <PageLoader label="Loading catalogs…" />;
  const counts = new Map<string | undefined, number>();
  const installedCounts = new Map<string, number>();
  for (const resource of snapshot.resources) {
    counts.set(resource.catalog, (counts.get(resource.catalog) ?? 0) + 1);
    if (resource.catalog && resource.managed !== false)
      installedCounts.set(resource.catalog, (installedCounts.get(resource.catalog) ?? 0) + 1);
  }
  const statuses = new Map(
    freshness?.snapshot === snapshot ? freshness.statuses.map(({ name, status }) => [name, status]) : [],
  );
  const checkingFreshness =
    freshness?.snapshot !== snapshot && snapshot.catalogs.some(({ name }) => !snapshot.unavailable.includes(name));
  const progress = (name: string) =>
    snapshot.unavailable.includes(name)
      ? 'Unavailable'
      : checkingFreshness
        ? 'Checking…'
        : { current: 'Current', outdated: 'Update available', unknown: 'Unknown' }[statuses.get(name) ?? 'unknown'];
  const needle = query.trim().toLocaleLowerCase();
  const visibleCatalogs = snapshot.catalogs
    .filter(({ name, repository }) => `${name} ${repository}`.toLocaleLowerCase().includes(needle))
    .sort((left, right) => {
      if (sort === 'default') return 0;
      const leftResources = snapshot.unavailable.includes(left.name) ? -1 : (counts.get(left.name) ?? 0);
      const rightResources = snapshot.unavailable.includes(right.name) ? -1 : (counts.get(right.name) ?? 0);
      const leftInstalled = installedCounts.get(left.name) ?? 0;
      const rightInstalled = installedCounts.get(right.name) ?? 0;
      const order =
        sort === 'name'
          ? left.name.localeCompare(right.name)
          : sort === 'status'
            ? progress(left.name).localeCompare(progress(right.name))
            : sort === 'resources'
              ? rightResources - leftResources
              : rightInstalled - leftInstalled;
      return order || left.name.localeCompare(right.name);
    });
  const selected = visibleCatalogs.find(({ name }) => name === selectedName) ?? visibleCatalogs[0];
  const catalogToolbar = (
    <div className="catalog-toolbar">
      <p>Catalog definitions and indexes apply to both the project and user scopes.</p>
      <div className="resource-actions">
        <button className="primary-action" type="button" disabled={busy} onClick={() => open({ kind: 'add' })}>
          Add catalog
        </button>
        <button
          type="button"
          disabled={busy || !snapshot.catalogs.length}
          onClick={() => void submit({ action: 'refresh' })}
        >
          Refresh all
        </button>
        <button type="button" disabled={busy} onClick={() => open({ kind: 'import' })}>
          Import JSON
        </button>
        <button type="button" disabled={busy} onClick={() => open({ kind: 'export' })}>
          Export JSON
        </button>
      </div>
    </div>
  );

  return (
    <section className="panel" aria-label="Manage catalogs">
      {busy && !dialog ? <PageLoader label="Refreshing catalog indexes…" variant="inline" /> : null}
      {error && !dialog ? <p role="alert">{error}</p> : null}
      {snapshot.warnings.length ? (
        <ul className="warnings" aria-label="Catalog warnings">
          {snapshot.warnings.map(({ catalog, message }) => (
            <li key={catalog}>{message}</li>
          ))}
        </ul>
      ) : null}
      {snapshot.catalogs.length ? (
        <>
          <div className="catalog-browser-toolbar" role="search" aria-label="Filter catalogs">
            <label>
              Search catalogs
              <input
                type="search"
                placeholder="Name or repository"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <label>
              Sort by
              <select value={sort} onChange={(event) => setSort(event.target.value as typeof sort)}>
                <option value="default">Default</option>
                <option value="name">Name</option>
                <option value="status">Status</option>
                <option value="resources">Resources</option>
                <option value="installed">Installed</option>
              </select>
            </label>
            {query ? (
              <button type="button" onClick={() => setQuery('')}>
                Clear search
              </button>
            ) : null}
          </div>
          {catalogToolbar}
          <div className="workspace">
            <section className="panel resource-list" aria-labelledby="connected-catalogs-heading">
              <h2 id="connected-catalogs-heading">Connected catalogs</h2>
              <p role="status" className="result-count">
                {visibleCatalogs.length} of {snapshot.catalogs.length} catalogs
              </p>
              {visibleCatalogs.length ? (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Catalog</th>
                        <th scope="col">Resources</th>
                        <th scope="col">Installed</th>
                        <th scope="col">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleCatalogs.map((catalog) => {
                        const installed = installedCounts.get(catalog.name) ?? 0;
                        const isSelected = selected?.name === catalog.name;
                        return (
                          <tr
                            key={catalog.name}
                            data-selected={isSelected}
                            onClick={() => setSelectedName(catalog.name)}
                          >
                            <th scope="row">
                              <button type="button" className="row-button" aria-pressed={isSelected}>
                                {catalog.name}
                              </button>
                            </th>
                            <td>
                              {snapshot.unavailable.includes(catalog.name) ? '—' : (counts.get(catalog.name) ?? 0)}
                            </td>
                            <td>{installed}</td>
                            <td>{progress(catalog.name)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p>No catalogs match the current search.</p>
              )}
            </section>
            {selected ? (
              <aside className="panel details" aria-labelledby="catalog-detail-heading">
                <p className="details-title">Details</p>
                <p className="eyebrow">{selected.mode === 'custom' ? 'Custom catalog' : 'Basic catalog'}</p>
                <h2 id="catalog-detail-heading">{selected.name}</h2>
                <dl className="detail-fields">
                  <div>
                    <dt>Repository</dt>
                    <dd>
                      <code>{selected.repository}</code>
                    </dd>
                  </div>
                  <div>
                    <dt>Freshness</dt>
                    <dd>{progress(selected.name)}</dd>
                  </div>
                  <div>
                    <dt>Resources</dt>
                    <dd>
                      {snapshot.unavailable.includes(selected.name) ? 'Unavailable' : (counts.get(selected.name) ?? 0)}
                    </dd>
                  </div>
                  <div>
                    <dt>Installed</dt>
                    <dd>{installedCounts.get(selected.name) ?? 0}</dd>
                  </div>
                  {selected.mode === 'custom' && selected.entries?.length ? (
                    <div>
                      <dt>Mappings</dt>
                      <dd>
                        <ul>
                          {selected.entries.map(({ kind, id, path }) => (
                            <li key={`${kind}:${id ?? ''}:${path}`}>
                              {kind} · {path}
                              {id ? ` → ${id}` : ''}
                            </li>
                          ))}
                        </ul>
                      </dd>
                    </div>
                  ) : null}
                </dl>
                <div className="resource-actions">
                  <button type="button" disabled={busy} onClick={() => open({ kind: 'edit', catalog: selected })}>
                    Edit
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void submit({ action: 'refresh', name: selected.name })}
                  >
                    Refresh
                  </button>
                  <button type="button" disabled={busy} onClick={() => open({ kind: 'remove', catalog: selected })}>
                    Remove
                  </button>
                </div>
              </aside>
            ) : null}
          </div>
        </>
      ) : (
        <>
          {catalogToolbar}
          <p>No catalogs configured.</p>
        </>
      )}
      {dialog ? (
        <SessionDialog
          title={
            dialog.kind === 'result'
              ? {
                  add: 'Catalog added',
                  edit: 'Catalog updated',
                  refresh: 'Catalog refresh complete',
                  remove: 'Catalog removed',
                  import: 'Catalog import complete',
                }[dialog.operation]
              : dialog.kind === 'edit' || dialog.kind === 'remove'
                ? dialog.catalog.name
                : 'Catalog configuration'
          }
          subtitle={
            dialog.kind === 'result'
              ? 'Operation result'
              : {
                  add: 'Add catalog',
                  edit: 'Edit catalog',
                  remove: 'Remove catalog',
                  import: 'Import catalogs',
                  export: 'Export catalogs',
                }[dialog.kind]
          }
          closeLabel={dialog.kind === 'result' ? 'Close result' : 'Close catalog dialog'}
          busy={busy}
          onClose={() => open()}
        >
          {dialog.kind === 'add' || dialog.kind === 'edit' ? (
            <CatalogEditor
              catalog={dialog.kind === 'edit' ? dialog.catalog : undefined}
              busy={busy}
              onSubmit={submit}
              onCancel={() => open()}
            />
          ) : dialog.kind === 'import' ? (
            <CatalogImport busy={busy} existingCatalogs={snapshot.catalogs} onSubmit={submit} />
          ) : dialog.kind === 'export' ? (
            <CatalogExport token={token} />
          ) : dialog.kind === 'remove' ? (
            <>
              <p>
                Remove <strong>{dialog.catalog.name}</strong> and its local index?
              </p>
              <dl className="detail-fields">
                <div>
                  <dt>Repository</dt>
                  <dd>
                    <code>{dialog.catalog.repository}</code>
                  </dd>
                </div>
                <div>
                  <dt>Installed artifacts</dt>
                  <dd>Kept on disk; this does not uninstall them.</dd>
                </div>
              </dl>
              <div className="resource-actions">
                <button type="button" disabled={busy} onClick={() => open()}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="danger-action"
                  disabled={busy}
                  onClick={() => void submit({ action: 'remove', name: dialog.catalog.name })}
                >
                  Remove catalog
                </button>
              </div>
            </>
          ) : dialog.kind === 'result' ? (
            <>
              {result?.messages.length ? (
                <ul role="status">
                  {result.messages.map((message, index) => (
                    <li key={index}>{message}</li>
                  ))}
                </ul>
              ) : null}
              {result?.warnings.length ? (
                <ul role="alert">
                  {result.warnings.map((message, index) => (
                    <li key={index}>{message}</li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : null}
          {busy && dialog.kind !== 'result' ? (
            <PageLoader
              label={
                {
                  add: 'Adding catalog…',
                  edit: 'Saving catalog changes…',
                  remove: 'Removing catalog…',
                  import: 'Importing catalogs…',
                  export: 'Exporting catalogs…',
                }[dialog.kind]
              }
              variant="dialog"
            />
          ) : null}
          {error ? <p role="alert">{error}</p> : null}
        </SessionDialog>
      ) : null}
    </section>
  );
}
