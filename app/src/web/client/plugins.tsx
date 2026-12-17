import { useEffect, useState } from 'react';

import {
  pluginClients,
  pluginReviewLines,
  pluginScopes,
  type NativeMarketplace,
  type NativePlugin,
  type PluginClient,
  type PluginInventory,
  type PluginOperation,
  type PluginRequest,
  type PluginResult,
  type PluginReview,
  type PluginScope,
} from '../../core/plugins/model.js';
import { PageLoader } from './page-loader.js';
import { PluginContributionDialog } from './plugin-contribution.js';
import { postSessionJson, readSessionJson } from './session-api.js';
import { SessionDialog } from './session-dialog.js';

const labels: Record<PluginOperation, string> = {
  install: 'Install',
  update: 'Update',
  enable: 'Enable',
  disable: 'Disable',
  uninstall: 'Uninstall',
  'marketplace-add': 'Register marketplace',
  'marketplace-update': 'Refresh marketplace',
  'marketplace-remove': 'Remove marketplace',
};

type Selection = { request: PluginRequest; scopes: readonly PluginScope[] };
type Review = { ticket: string; review: PluginReview };
type Result = PluginResult & { ticket?: string };

export function PluginManagement({ token }: { token: string }) {
  const [inventory, setInventory] = useState<PluginInventory>();
  const [contribution, setContribution] = useState<NativeMarketplace>();
  const [market, setMarket] = useState<NativeMarketplace>();
  const [available, setAvailable] = useState<NativePlugin[]>([]);
  const [source, setSource] = useState('');
  const [client, setClient] = useState<PluginClient>('claude');
  const [filter, setFilter] = useState('');
  const [selection, setSelection] = useState<Selection>();
  const [review, setReview] = useState<Review>();
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void readSessionJson<PluginInventory>('/api/plugins', token, controller.signal).then(
      setInventory,
      (error: Error) => {
        if (!controller.signal.aborted) setError(error.message);
      },
    );
    return () => controller.abort();
  }, [token]);

  async function handle(action: () => Promise<void>) {
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }
  async function load() {
    const next = await readSessionJson<PluginInventory>('/api/plugins', token, AbortSignal.timeout(55_000));
    setInventory(next);
    if (!market) return;
    if (next.marketplaces.some(({ client, name }) => client === market.client && name === market.name))
      await browse(market);
    else {
      setMarket(undefined);
      setAvailable([]);
    }
  }
  async function browse(nativeMarket: NativeMarketplace) {
    setMarket(nativeMarket);
    setAvailable([]);
    const query = new URLSearchParams({ client: nativeMarket.client, marketplace: nativeMarket.name });
    setAvailable(
      await readSessionJson<NativePlugin[]>(`/api/plugins/browse?${query}`, token, AbortSignal.timeout(95_000)),
    );
  }
  function pick(request: PluginRequest, plugin?: NativePlugin) {
    const scopes = pluginScopes(request.client, request.operation, plugin);
    setReview(undefined);
    setResult(undefined);
    setError(undefined);
    setSelection({
      scopes,
      request: { ...request, scope: request.scope ?? (scopes.length === 1 ? scopes[0] : undefined) },
    });
  }
  function close() {
    setSelection(undefined);
    setReview(undefined);
    if (result?.ticket) setResult(undefined);
  }
  function apply(ticket: string) {
    void handle(async () => {
      const outcome = await postSessionJson<Result>('/api/plugins/apply', token, { ticket });
      setResult(outcome);
      if (!outcome.ticket) {
        setSelection(undefined);
        setReview(undefined);
        await load();
      }
    });
  }
  const filtered = (entries: NativePlugin[]) =>
    entries.filter(({ id }) => id.toLowerCase().includes(filter.toLowerCase()));
  function renderPlugins(entries: NativePlugin[]) {
    return entries.length ? (
      <ul>
        {entries.map((plugin) => (
          <li key={`${plugin.client}:${plugin.id}:${plugin.scope ?? ''}`}>
            <p>
              <strong>{plugin.id}</strong> · {pluginClients[plugin.client]}
              {plugin.scope
                ? ` · ${
                    plugin.client === 'copilot' && plugin.scope === 'project' ? 'Project activation' : plugin.scope
                  }`
                : ''}
              {plugin.version ? ` · ${plugin.version}` : ''}
              {plugin.installed
                ? ` · ${plugin.enabled === undefined ? 'Enabled state unknown' : plugin.enabled ? 'Enabled' : 'Disabled'}`
                : ''}
              {plugin.status ? ` · ${plugin.status}` : ''}
            </p>
            {plugin.description ? <p>{plugin.description}</p> : null}
            {plugin.operations.map((operation) => (
              <button
                key={operation}
                type="button"
                disabled={busy}
                onClick={() =>
                  pick(
                    {
                      client: plugin.client,
                      operation,
                      target: plugin.id,
                      scope:
                        plugin.installed &&
                        pluginScopes(plugin.client, operation, plugin).includes(plugin.scope as PluginScope)
                          ? (plugin.scope as PluginScope)
                          : undefined,
                    },
                    plugin,
                  )
                }
              >
                {labels[operation]}
              </button>
            ))}
          </li>
        ))}
      </ul>
    ) : (
      <p>No matching entries reported.</p>
    );
  }

  return (
    <>
      {!inventory && !error ? <PageLoader label="Reading native plugin inventories…" /> : null}
      {busy ? <PageLoader label="Waiting for native plugin operation…" variant="inline" /> : null}
      {error && !selection ? <p role="alert">{error}</p> : null}
      {result && !result.ticket ? <p role={result.ok ? 'status' : 'alert'}>{result.message}</p> : null}
      {inventory ? (
        <>
          <button type="button" disabled={busy} onClick={() => void handle(load)}>
            Refresh plugin inventory
          </button>
          {inventory.clients.flatMap((status) =>
            status.issues.map((message) => (
              <p role="alert" key={`${status.client}:${message}`}>
                {pluginClients[status.client]}: {message}
              </p>
            )),
          )}
          <section className="panel" aria-label="Installed plugins">
            <h2>Installed plugins</h2>
            <label>
              Filter plugins <input value={filter} onChange={(event) => setFilter(event.target.value)} />
            </label>
            {renderPlugins(filtered(inventory.plugins))}
          </section>
          <section className="panel" aria-label="Plugin marketplaces">
            <h2>Plugin marketplaces</h2>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                pick({ client, operation: 'marketplace-add', target: source.trim() });
              }}
            >
              <label>
                Client{' '}
                <select value={client} onChange={(event) => setClient(event.target.value as PluginClient)}>
                  {Object.entries(pluginClients).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Marketplace source{' '}
                <input
                  required
                  value={source}
                  maxLength={4096}
                  placeholder="./.agents or owner/repository"
                  onChange={(event) => setSource(event.target.value)}
                />
              </label>
              <button type="submit" disabled={busy || !source.trim()}>
                Register marketplace
              </button>
            </form>
            <ul>
              {inventory.marketplaces.map((entry) => (
                <li key={`${entry.client}:${entry.name}`}>
                  <p>
                    <strong>{entry.name}</strong> · {pluginClients[entry.client]} · {entry.source}
                  </p>
                  <button type="button" disabled={busy} onClick={() => void handle(() => browse(entry))}>
                    Browse
                  </button>
                  <button type="button" disabled={busy} onClick={() => setContribution(entry)}>
                    Contribute plugin
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => pick({ client: entry.client, operation: 'marketplace-update', target: entry.name })}
                  >
                    Refresh marketplace
                  </button>
                  {!entry.builtIn ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        pick({ client: entry.client, operation: 'marketplace-remove', target: entry.name })
                      }
                    >
                      Remove marketplace
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
            {market ? (
              <>
                <h3>
                  Available: {market.name} · {pluginClients[market.client]}
                </h3>
                {renderPlugins(filtered(available))}
              </>
            ) : null}
          </section>
        </>
      ) : null}
      {contribution ? (
        <PluginContributionDialog token={token} marketplace={contribution} onClose={() => setContribution(undefined)} />
      ) : null}
      {selection ? (
        <SessionDialog
          title={
            selection.request.client === 'copilot' &&
            selection.request.operation === 'install' &&
            selection.request.scope === 'project'
              ? 'Activate for this project'
              : labels[selection.request.operation]
          }
          subtitle="Native plugin management"
          closeLabel="Cancel"
          onClose={close}
          busy={busy}
        >
          {error ? <p role="alert">{error}</p> : null}
          {result?.ticket && result.approval ? (
            <>
              <p role="alert">{result.message}</p>
              <p>Claude requested a separate approval for this exact command.</p>
              <pre className="plugin-native-command">{result.approval.command}</pre>
              <button type="button" disabled={busy} onClick={() => apply(result.ticket!)}>
                Accept exact native command
              </button>
            </>
          ) : review ? (
            <>
              {pluginReviewLines(review.review).map((line, i) => (
                <p key={i}>{line}</p>
              ))}
              <button type="button" disabled={busy} onClick={() => apply(review.ticket)}>
                Confirm{' '}
                {review.review.client === 'copilot' &&
                review.review.operation === 'install' &&
                review.review.scope === 'project'
                  ? 'project activation'
                  : labels[selection.request.operation].toLowerCase()}
              </button>
            </>
          ) : (
            <>
              <p>
                {selection.request.target} · {pluginClients[selection.request.client]}
              </p>
              {selection.scopes.length ? (
                <label>
                  {selection.request.client === 'copilot' && selection.request.operation === 'install'
                    ? 'Activation scope '
                    : 'Native scope '}
                  <select
                    value={selection.request.scope ?? ''}
                    disabled={busy}
                    onChange={(event) =>
                      setSelection({
                        ...selection,
                        request: {
                          ...selection.request,
                          scope: (event.target.value || undefined) as PluginScope | undefined,
                        },
                      })
                    }
                  >
                    <option value="">Choose a scope</option>
                    {selection.scopes.map((value) => (
                      <option key={value} value={value}>
                        {selection.request.client === 'copilot' && value === 'project'
                          ? 'Project (repository activation)'
                          : value}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <button
                type="button"
                disabled={busy || Boolean(selection.scopes.length && !selection.request.scope)}
                onClick={() =>
                  void handle(async () =>
                    setReview(await postSessionJson<Review>('/api/plugins/review', token, selection.request)),
                  )
                }
              >
                Review action
              </button>
            </>
          )}
        </SessionDialog>
      ) : null}
    </>
  );
}
