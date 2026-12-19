import { useEffect, useState } from 'react';

import type {
  MarketplaceRegistrationResult,
  MarketplaceRegistrationReview,
} from '../../application/marketplace-registration.js';
import {
  pluginClients,
  pluginReviewLines,
  pluginScopes,
  type CatalogMarketplace,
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
import {
  groupMarketplaceOffers,
  groupMarketplaces,
  marketplaceClients,
  marketplaceRegistrationResultLine,
  marketplaceRegistrationReviewLines,
  missingMarketplaceClients,
  type MarketplaceGroup,
  type MarketplaceOffer,
} from '../../presentation/marketplaces.js';
import { createSessionRead } from '../../presentation/session-read.js';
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
type Registration = { ticket?: string; review: MarketplaceRegistrationReview };
type MarketplaceInventory = Pick<PluginInventory, 'marketplaces' | 'clients'> & { detected: CatalogMarketplace[] };
const marketplacesRoute = '/api/plugins/marketplaces';

export function createMarketplaceRead(token: string) {
  return createSessionRead(() =>
    readSessionJson<MarketplaceInventory>(marketplacesRoute, token, AbortSignal.timeout(55_000)),
  );
}

export function PluginManagement({
  token,
  listing,
}: {
  token: string;
  listing: ReturnType<typeof createMarketplaceRead>;
}) {
  const [inventory, setInventory] = useState(() => listing.current);
  const [contribution, setContribution] = useState<NativeMarketplace>();
  const [market, setMarket] = useState<MarketplaceGroup>();
  const [available, setAvailable] = useState<MarketplaceOffer[]>([]);
  const [browseIssues, setBrowseIssues] = useState<string[]>([]);
  const [source, setSource] = useState('');
  const [registrationGroup, setRegistrationGroup] = useState<string>();
  const [chosen, setChosen] = useState<PluginClient[]>([]);
  const [registration, setRegistration] = useState<Registration>();
  const [registrationResults, setRegistrationResults] = useState<MarketplaceRegistrationResult[]>();
  const [filter, setFilter] = useState('');
  const [selection, setSelection] = useState<Selection>();
  const [review, setReview] = useState<Review>();
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void listing.read().then(
      (next) => {
        if (active) setInventory(next);
      },
      (error: Error) => {
        if (active) setError(error.message);
      },
    );
    return () => {
      active = false;
    };
  }, [listing]);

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
    const next = await listing.reload();
    setInventory(next);
    if (!market) return;
    const refreshed = groupMarketplaces(next.marketplaces, next.detected).find(({ key }) => key === market.key);
    if (refreshed?.registrations.length) await browse(refreshed);
    else {
      setMarket(undefined);
      setAvailable([]);
      setBrowseIssues([]);
    }
  }
  async function browse(group: MarketplaceGroup) {
    if (group.key !== market?.key) setFilter('');
    setMarket(group);
    setAvailable([]);
    setBrowseIssues([]);
    const results = await Promise.allSettled(
      group.registrations.map(async (market) => {
        const query = new URLSearchParams({ client: market.client, marketplace: market.name });
        const entries = await readSessionJson<NativePlugin[]>(
          `/api/plugins/browse?${query}`,
          token,
          AbortSignal.timeout(95_000),
        );
        return entries.map((plugin) => ({ market, plugin }));
      }),
    );
    setAvailable(results.flatMap((result) => (result.status === 'fulfilled' ? result.value : [])));
    setBrowseIssues(
      results.flatMap((result, index) => {
        const { client, name } = group.registrations[index];
        return result.status === 'rejected' ? [`${pluginClients[client]} · ${name}: ${String(result.reason)}`] : [];
      }),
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
  function reviewRegistration(target: string, clients: PluginClient[]) {
    void handle(async () => {
      const prepared = await postSessionJson<Registration>('/api/plugins/review', token, {
        operation: 'marketplace-register',
        source: target,
        clients,
      });
      setRegistrationResults(undefined);
      setRegistration(prepared);
      setRegistrationGroup(undefined);
      setChosen([]);
    });
  }
  function applyRegistration(ticket: string) {
    void handle(async () => {
      const outcome = await postSessionJson<{ registrations: MarketplaceRegistrationResult[] }>(
        '/api/plugins/apply',
        token,
        { ticket },
      );
      setRegistrationResults(outcome.registrations);
      setRegistration(undefined);
      await load();
    });
  }

  function registrationForm(group?: MarketplaceGroup) {
    const candidates = group ? missingMarketplaceClients(group) : marketplaceClients;
    const target = group?.registrationTarget ?? source.trim();
    const selected = candidates.filter((client) => chosen.includes(client));
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!target || !selected.length) return;
          reviewRegistration(target, selected);
        }}
      >
        {!group ? (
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
        ) : null}
        <fieldset disabled={busy}>
          <legend>Choose clients</legend>
          {candidates.map((client) => (
            <label key={client}>
              <input
                type="checkbox"
                checked={chosen.includes(client)}
                onChange={(event) =>
                  setChosen(event.target.checked ? [...chosen, client] : chosen.filter((value) => value !== client))
                }
              />{' '}
              {pluginClients[client]}
            </label>
          ))}
        </fieldset>
        <button type="submit" disabled={busy || !target || !selected.length}>
          Review registration
        </button>
        {group ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setRegistrationGroup(undefined);
              setChosen([]);
            }}
          >
            Cancel
          </button>
        ) : null}
      </form>
    );
  }

  const groups = groupMarketplaces(inventory?.marketplaces ?? [], inventory?.detected);
  const needle = filter.trim().toLowerCase();
  const plugins = Array.from(groupMarketplaceOffers(available)).filter(
    ({ name, offers }) =>
      !needle || [name, ...offers.map(({ plugin }) => plugin.id)].some((value) => value.toLowerCase().includes(needle)),
  );

  return (
    <>
      {!inventory && !error ? <PageLoader label="Reading native plugin inventories…" /> : null}
      {busy ? <PageLoader label="Waiting for native plugin operation…" variant="inline" /> : null}
      {error && !selection && !registration ? <p role="alert">{error}</p> : null}
      {result && !result.ticket ? <p role={result.ok ? 'status' : 'alert'}>{result.message}</p> : null}
      {registrationResults ? (
        <section className="panel" aria-label="Marketplace registration results">
          <h2>Marketplace registration results</h2>
          <ul>
            {registrationResults.map((outcome) => (
              <li key={outcome.client} role={outcome.ok ? 'status' : 'alert'}>
                {marketplaceRegistrationResultLine(outcome)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {inventory ? (
        <>
          <button type="button" disabled={busy} onClick={() => void handle(load)}>
            Reload marketplaces
          </button>
          {inventory.clients.flatMap((status) =>
            status.issues.map((message) => (
              <p role="alert" key={`${status.client}:${message}`}>
                {pluginClients[status.client]}: {message}
              </p>
            )),
          )}
          <section className="panel" aria-label="Plugin marketplaces">
            <h2>Plugin marketplaces</h2>
            {!registrationGroup ? (
              <>
                <h3>Register marketplace</h3>
                {registrationForm()}
              </>
            ) : null}
            <ul>
              {groups.map((group) => (
                <li key={group.key}>
                  <p>
                    <strong>{group.name}</strong> · {group.source}
                  </p>
                  {group.catalogs.length ? <p>Detected in: {group.catalogs.join(', ')}</p> : null}
                  {group.registrations.length ? (
                    <button type="button" disabled={busy} onClick={() => void handle(() => browse(group))}>
                      Browse
                    </button>
                  ) : (
                    <p>Not registered</p>
                  )}
                  {registrationGroup === group.key ? (
                    registrationForm(group)
                  ) : missingMarketplaceClients(group).length ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setRegistrationGroup(group.key);
                        setChosen([]);
                      }}
                    >
                      Add to clients…
                    </button>
                  ) : null}
                  {group.registrations.length ? (
                    <ul>
                      {group.registrations.map((entry) => (
                        <li key={`${entry.client}:${entry.name}`}>
                          <span>
                            {pluginClients[entry.client]} · {entry.name}
                          </span>{' '}
                          <button type="button" disabled={busy} onClick={() => setContribution(entry)}>
                            Contribute plugin
                          </button>{' '}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              pick({ client: entry.client, operation: 'marketplace-update', target: entry.name })
                            }
                          >
                            Refresh marketplace
                          </button>{' '}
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
                  ) : null}
                </li>
              ))}
            </ul>
            {market ? (
              <>
                <h3>Available: {market.name}</h3>
                {browseIssues.map((issue, index) => (
                  <p role="alert" key={index}>
                    {issue}
                  </p>
                ))}
                <label>
                  Filter available plugins <input value={filter} onChange={(event) => setFilter(event.target.value)} />
                </label>
                {plugins.length ? (
                  <ul>
                    {plugins.map(({ key, name, offers }) => (
                      <li key={key}>
                        <strong>{name}</strong>
                        <ul>
                          {offers.map(({ market, plugin }) => (
                            <li key={`${market.client}:${plugin.id}`}>
                              <p>
                                {pluginClients[market.client]} · {market.name}
                                {plugin.version ? ` · ${plugin.version}` : ''}
                              </p>
                              {plugin.description ? <p>{plugin.description}</p> : null}
                              {plugin.operations.includes('install') ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    pick({ client: plugin.client, operation: 'install', target: plugin.id }, plugin)
                                  }
                                >
                                  Install for {pluginClients[market.client]}
                                </button>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>No matching entries reported.</p>
                )}
              </>
            ) : null}
          </section>
        </>
      ) : null}
      {contribution ? (
        <PluginContributionDialog token={token} marketplace={contribution} onClose={() => setContribution(undefined)} />
      ) : null}
      {registration ? (
        <SessionDialog
          title={registration.ticket ? 'Confirm marketplace registration' : 'Marketplace registration unavailable'}
          subtitle="Native plugin management"
          closeLabel={registration.ticket ? 'Cancel' : 'Close'}
          onClose={() => {
            setRegistration(undefined);
            setError(undefined);
          }}
          busy={busy}
        >
          {error ? <p role="alert">{error}</p> : null}
          {marketplaceRegistrationReviewLines(registration.review).map((line, index) => (
            <p key={index}>{line}</p>
          ))}
          {registration.ticket ? (
            <button type="button" disabled={busy} onClick={() => applyRegistration(registration.ticket!)}>
              Confirm registration
            </button>
          ) : null}
        </SessionDialog>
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
