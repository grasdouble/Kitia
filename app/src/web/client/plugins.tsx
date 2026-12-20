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
  groupOffersByMarketplaceName,
  includeInstalledMarketplaceOffers,
  marketplaceOfferMarketplaceNames,
  marketplaceClients,
  marketplaceRegistrationResultLine,
  marketplaceRegistrationReviewLines,
  missingMarketplaceClients,
  type MarketplaceGroup,
  type MarketplaceOffer,
} from '../../presentation/marketplaces.js';
import { createSessionRead } from '../../presentation/session-read.js';
import { InspectionDialog } from './inspection.js';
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
type PreviewOfferReference = { client: PluginClient; marketplace: string; plugin: string; label: string };
type MarketplaceInventory = Pick<PluginInventory, 'marketplaces' | 'clients' | 'plugins'> & {
  detected: CatalogMarketplace[];
};
export type MarketplaceListing = {
  current?: MarketplaceInventory;
  read: () => Promise<MarketplaceInventory>;
  reload: () => Promise<MarketplaceInventory>;
  invalidate: () => void;
};
const marketplacesRoute = '/api/plugins/marketplaces';

export function createMarketplaceRead(token: string): MarketplaceListing {
  return createSessionRead(() =>
    readSessionJson<MarketplaceInventory>(marketplacesRoute, token, AbortSignal.timeout(55_000)),
  );
}

export function PluginManagement({
  token,
  listing,
  initialOffers = false,
  onBack,
}: {
  token: string;
  listing: MarketplaceListing;
  initialOffers?: boolean;
  onBack?: () => void;
}) {
  const [inventory, setInventory] = useState(() => listing.current);
  const [contribution, setContribution] = useState<NativeMarketplace>();
  const [market, setMarket] = useState<MarketplaceGroup>();
  const [showOffers, setShowOffers] = useState(initialOffers);
  const [available, setAvailable] = useState<MarketplaceOffer[]>([]);
  const [browseIssues, setBrowseIssues] = useState<string[]>([]);
  const [loadingOffers, setLoadingOffers] = useState(false);
  const [source, setSource] = useState('');
  const [registrationGroup, setRegistrationGroup] = useState<string>();
  const [registering, setRegistering] = useState(false);
  const [chosen, setChosen] = useState<PluginClient[]>([]);
  const [registration, setRegistration] = useState<Registration>();
  const [registrationResults, setRegistrationResults] = useState<MarketplaceRegistrationResult[]>();
  const [filter, setFilter] = useState('');
  const [offerSelection, setOfferSelection] = useState<string>();
  const [marketplaceSort, setMarketplaceSort] = useState<'name' | 'clients'>('name');
  const [offerSort, setOfferSort] = useState<'default' | 'name' | 'marketplace' | 'clients'>('default');
  const [marketplaceFilter, setMarketplaceFilter] = useState('');
  const [selectedMarketplaceKey, setSelectedMarketplaceKey] = useState<string>();
  const [offerClientFilter, setOfferClientFilter] = useState<PluginClient | 'all'>('all');
  const [offerMarketplaceFilter, setOfferMarketplaceFilter] = useState('all');
  const [selection, setSelection] = useState<Selection>();
  const [review, setReview] = useState<Review>();
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [previewing, setPreviewing] = useState<{ market: NativeMarketplace; plugin: NativePlugin }>();
  const [previewChoices, setPreviewChoices] = useState<{
    plugin: string;
    offers: MarketplaceOffer[];
    variants: { path: string; offers: PreviewOfferReference[] }[];
    issues: string[];
  }>();
  const [inspection, setInspection] = useState<{ title: string; subtitle: string; endpoint: string }>();

  useEffect(() => {
    let active = true;
    void listing.read().then(
      (next) => {
        if (!active) return;
        setInventory(next);
        if (initialOffers) void browseAll(next.marketplaces, next.plugins);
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
    if (showOffers) {
      await browseAll(next.marketplaces, next.plugins);
      return;
    }
    if (!market) return;
    const refreshed = groupMarketplaces(next.marketplaces, next.detected).find(({ key }) => key === market.key);
    if (refreshed?.registrations.length) await browse(refreshed);
    else {
      setMarket(undefined);
      setAvailable([]);
      setBrowseIssues([]);
    }
  }
  async function browseAll(markets: NativeMarketplace[], installed = inventory?.plugins ?? []) {
    setMarket(undefined);
    setShowOffers(true);
    setFilter('');
    setOfferClientFilter('all');
    setOfferMarketplaceFilter('all');
    setOfferSelection(undefined);
    setAvailable([]);
    setBrowseIssues([]);
    setLoadingOffers(true);
    const results = await Promise.allSettled(
      markets.map(async (market) => {
        const query = new URLSearchParams({ client: market.client, marketplace: market.name });
        const entries = await readSessionJson<NativePlugin[]>(
          `/api/plugins/browse?${query}`,
          token,
          AbortSignal.timeout(95_000),
        );
        return entries.map((plugin) => ({ market, plugin }));
      }),
    );
    setAvailable(
      includeInstalledMarketplaceOffers(
        markets,
        results.flatMap((result) => (result.status === 'fulfilled' ? result.value : [])),
        installed,
      ),
    );
    setBrowseIssues(
      results.flatMap((result, index) => {
        const { client, name } = markets[index];
        return result.status === 'rejected' ? [`${pluginClients[client]} · ${name}: ${String(result.reason)}`] : [];
      }),
    );
    setLoadingOffers(false);
  }
  async function browse(group: MarketplaceGroup) {
    setShowOffers(true);
    if (group.key !== market?.key) {
      setFilter('');
      setOfferClientFilter('all');
      setOfferMarketplaceFilter('all');
    }
    setSelectedMarketplaceKey(group.key);
    setOfferSelection(undefined);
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
    setAvailable(
      includeInstalledMarketplaceOffers(
        group.registrations,
        results.flatMap((result) => (result.status === 'fulfilled' ? result.value : [])),
        inventory?.plugins ?? [],
      ),
    );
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
  function previewEndpoint(market: NativeMarketplace, plugin: NativePlugin, path?: string) {
    return `/api/plugins/preview?${new URLSearchParams({
      client: market.client,
      marketplace: market.name,
      plugin: plugin.id,
      ...(path ? { path } : {}),
    })}`;
  }
  async function inspectOffers(offers: MarketplaceOffer[]) {
    const first = offers[0];
    setError(undefined);
    setPreviewing(first);
    try {
      const references = offers.map(({ market, plugin }) => ({
        client: market.client,
        marketplace: market.name,
        plugin: plugin.id,
      }));
      const result = await readSessionJson<
        | { kind: 'preview'; offer: Omit<PreviewOfferReference, 'label'>; issues: string[] }
        | { kind: 'variants'; variants: { path: string; offers: PreviewOfferReference[] }[]; issues: string[] }
      >(
        `/api/plugins/preview?${new URLSearchParams({ offers: JSON.stringify(references) })}`,
        token,
        AbortSignal.timeout(95_000),
      );
      if (result.kind === 'variants') setPreviewChoices({ plugin: first.plugin.id, offers, ...result });
      else {
        const offer = offers.find(
          ({ market, plugin }) =>
            market.client === result.offer.client &&
            market.name === result.offer.marketplace &&
            plugin.id === result.offer.plugin,
        );
        if (!offer) throw new Error('The preview returned an unknown marketplace offer.');
        setInspection({
          title: offer.plugin.id,
          subtitle: `Native marketplace · ${offer.market.name}`,
          endpoint: previewEndpoint(offer.market, offer.plugin),
        });
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not inspect the marketplace plugin.');
    } finally {
      setPreviewing(undefined);
    }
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
      setRegistering(false);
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

  const groups = groupMarketplaces(inventory?.marketplaces ?? [], inventory?.detected).sort((a, b) =>
    marketplaceSort === 'name'
      ? a.name.localeCompare(b.name)
      : b.registrations.length - a.registrations.length || a.name.localeCompare(b.name),
  );
  const marketplaceNeedle = marketplaceFilter.trim().toLowerCase();
  const visibleGroups = groups.filter(
    ({ name, source, catalogs, registrations }) =>
      !marketplaceNeedle ||
      [
        name,
        source,
        ...catalogs,
        ...registrations.flatMap(({ client, name: registration }) => [client, pluginClients[client], registration]),
      ].some((value) => value.toLowerCase().includes(marketplaceNeedle)),
  );
  const needle = filter.trim().toLowerCase();
  const offerMarketplaces = [...new Set(available.map(({ market }) => market.name))].sort((a, b) => a.localeCompare(b));
  const plugins = Array.from(
    groupMarketplaceOffers(
      available.filter(
        ({ market }) =>
          (offerClientFilter === 'all' || market.client === offerClientFilter) &&
          (offerMarketplaceFilter === 'all' || market.name === offerMarketplaceFilter),
      ),
    ),
  )
    .filter(
      ({ name, offers }) =>
        !needle ||
        [
          name,
          ...offers.flatMap(({ market, plugin }) => [plugin.id, plugin.description ?? '', plugin.version ?? '']),
        ].some((value) => value.toLowerCase().includes(needle)),
    )
    .sort((a, b) => {
      if (offerSort === 'default') return 0;
      if (offerSort === 'name') return a.name.localeCompare(b.name);
      if (offerSort === 'marketplace')
        return a.offers[0].market.name.localeCompare(b.offers[0].market.name) || a.name.localeCompare(b.name);
      return (
        new Set(b.offers.map(({ market }) => market.client)).size -
          new Set(a.offers.map(({ market }) => market.client)).size || a.name.localeCompare(b.name)
      );
    });
  const activeOfferGroup = plugins.find(({ key }) => key === offerSelection) ?? plugins[0];
  const activeMarketplace = visibleGroups.find(({ key }) => key === selectedMarketplaceKey) ?? visibleGroups[0];
  const detailMarketplaceGroups = activeOfferGroup
    ? [...groupOffersByMarketplaceName(activeOfferGroup.offers)].map(([name, offers]) => ({
        name,
        offers,
        clients: [...new Set(offers.map(({ market }) => pluginClients[market.client]))],
        sources: [offers[0].plugin.provenance || offers[0].market.source],
        versions: [...new Set(offers.flatMap(({ plugin }) => (plugin.version ? [plugin.version] : [])))],
      }))
    : [];

  return (
    <>
      {!inventory && !error ? <PageLoader label="Reading native plugin inventories…" /> : null}
      {busy ? <PageLoader label="Waiting for native plugin operation…" variant="inline" /> : null}
      {error && !selection && !registration ? <p role="alert">{error}</p> : null}
      {previewing ? <p role="status">Verifying the selected marketplace package…</p> : null}
      {registrationResults ? (
        <SessionDialog
          title="Marketplace registration results"
          subtitle="Native plugin management"
          closeLabel="Close results"
          onClose={() => setRegistrationResults(undefined)}
        >
          <ul>
            {registrationResults.map((outcome) => (
              <li key={outcome.client} role={outcome.ok ? 'status' : 'alert'}>
                {marketplaceRegistrationResultLine(outcome)}
              </li>
            ))}
          </ul>
        </SessionDialog>
      ) : null}
      {inventory ? (
        <>
          {inventory.clients.flatMap((status) =>
            status.issues.map((message) => (
              <p role="alert" key={`${status.client}:${message}`}>
                {pluginClients[status.client]}: {message}
              </p>
            )),
          )}
          {!market && !showOffers ? (
            <section className="panel" aria-label="Plugin marketplaces">
              <h2>Plugin marketplaces</h2>
              <div className="marketplace-browser-toolbar" role="search" aria-label="Filter and sort marketplaces">
                <label>
                  Filter marketplaces
                  <input
                    type="search"
                    value={marketplaceFilter}
                    onChange={(event) => setMarketplaceFilter(event.target.value)}
                    placeholder="Name, source, catalog, or client"
                  />
                </label>
                <label>
                  Sort by
                  <select
                    value={marketplaceSort}
                    onChange={(event) => setMarketplaceSort(event.target.value as typeof marketplaceSort)}
                  >
                    <option value="name">Name</option>
                    <option value="clients">Registered clients</option>
                  </select>
                </label>
                {marketplaceFilter ? (
                  <button type="button" onClick={() => setMarketplaceFilter('')}>
                    Clear search
                  </button>
                ) : null}
              </div>
              <div className="resource-actions marketplace-actions">
                <button type="button" disabled={busy} onClick={() => void handle(load)}>
                  Reload marketplaces
                </button>
                <button type="button" className="primary-action" disabled={busy} onClick={() => setRegistering(true)}>
                  Register marketplace
                </button>
              </div>
              <div className="workspace">
                <section className="panel resource-list" aria-labelledby="marketplace-list-heading">
                  <h3 id="marketplace-list-heading">Registered and discovered marketplaces</h3>
                  <p role="status" className="result-count">
                    {visibleGroups.length} of {groups.length} marketplaces
                  </p>
                  {visibleGroups.length ? (
                    <div className="table-scroll">
                      <table>
                        <thead>
                          <tr>
                            <th scope="col">Marketplace</th>
                            <th scope="col">Clients</th>
                            <th scope="col">Source catalogs</th>
                          </tr>
                        </thead>
                        <tbody>
                          {visibleGroups.map((group) => {
                            const isSelected = activeMarketplace?.key === group.key;
                            return (
                              <tr
                                key={group.key}
                                data-selected={isSelected}
                                onClick={() => setSelectedMarketplaceKey(group.key)}
                              >
                                <th scope="row">
                                  <button type="button" className="row-button" aria-pressed={isSelected}>
                                    {group.name}
                                  </button>
                                </th>
                                <td>
                                  {group.registrations.length
                                    ? group.registrations.map(({ client }) => pluginClients[client]).join(', ')
                                    : 'Not registered'}
                                </td>
                                <td>{group.catalogs.join(', ') || '—'}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p>No marketplaces match the current search.</p>
                  )}
                </section>
                {activeMarketplace ? (
                  <aside className="panel details" aria-labelledby="marketplace-detail-heading">
                    <p className="details-title">Details</p>
                    <p className="eyebrow">
                      {activeMarketplace.registrations.length ? 'Registered marketplace' : 'Discovered marketplace'}
                    </p>
                    <h3 id="marketplace-detail-heading">{activeMarketplace.name}</h3>
                    <dl className="detail-fields">
                      <div>
                        <dt>Source</dt>
                        <dd>
                          <code>{activeMarketplace.source}</code>
                        </dd>
                      </div>
                      <div>
                        <dt>Detected in catalogs</dt>
                        <dd>{activeMarketplace.catalogs.join(', ') || 'Not detected in a catalog'}</dd>
                      </div>
                      <div>
                        <dt>Native registrations</dt>
                        <dd>
                          {activeMarketplace.registrations.length
                            ? activeMarketplace.registrations
                                .map(({ client, name }) => `${pluginClients[client]} · ${name}`)
                                .join(' ; ')
                            : 'None'}
                        </dd>
                      </div>
                    </dl>
                    <div className="resource-actions">
                      {activeMarketplace.registrations.length ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handle(() => browse(activeMarketplace))}
                        >
                          Browse offers
                        </button>
                      ) : null}
                      {missingMarketplaceClients(activeMarketplace).length ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setRegistrationGroup(activeMarketplace.key);
                            setChosen([]);
                          }}
                        >
                          Add to clients…
                        </button>
                      ) : null}
                    </div>
                    {activeMarketplace.registrations.map((entry) => (
                      <section className="marketplace-registration" key={`${entry.client}:${entry.name}`}>
                        <h4>
                          {pluginClients[entry.client]} · {entry.name}
                          {entry.builtIn ? ' · Built-in' : ''}
                        </h4>
                        <div className="resource-actions">
                          <button type="button" disabled={busy} onClick={() => setContribution(entry)}>
                            Contribute plugin
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              pick({ client: entry.client, operation: 'marketplace-update', target: entry.name })
                            }
                          >
                            Refresh
                          </button>
                          {!entry.builtIn ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                pick({ client: entry.client, operation: 'marketplace-remove', target: entry.name })
                              }
                            >
                              Remove
                            </button>
                          ) : null}
                        </div>
                      </section>
                    ))}
                  </aside>
                ) : null}
              </div>
            </section>
          ) : null}
          {market || showOffers ? (
            <>
              <div className="catalog-toolbar">
                <div>
                  <h2>Available plugins</h2>
                  <p>{market?.name ?? 'All registered marketplaces'}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (initialOffers) {
                      onBack?.();
                      return;
                    }
                    setMarket(undefined);
                    setShowOffers(false);
                    setAvailable([]);
                    setBrowseIssues([]);
                    setOfferSelection(undefined);
                  }}
                >
                  {initialOffers ? 'Back to installed plugins' : 'Back to marketplaces'}
                </button>
              </div>
              {browseIssues.map((issue, index) => (
                <p role="alert" key={index}>
                  {issue}
                </p>
              ))}
              <div className="marketplace-offer-toolbar" role="search" aria-label="Filter marketplace offers">
                <label>
                  Search offers
                  <input
                    type="search"
                    placeholder="Name, description, version, or client"
                    value={filter}
                    onChange={(event) => setFilter(event.target.value)}
                  />
                </label>
                <label>
                  Client
                  <select
                    value={offerClientFilter}
                    onChange={(event) => setOfferClientFilter(event.target.value as PluginClient | 'all')}
                  >
                    <option value="all">All clients</option>
                    {marketplaceClients.map((client) => (
                      <option key={client} value={client}>
                        {pluginClients[client]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Marketplace
                  <select
                    value={offerMarketplaceFilter}
                    onChange={(event) => setOfferMarketplaceFilter(event.target.value)}
                  >
                    <option value="all">All marketplaces</option>
                    {offerMarketplaces.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Sort by
                  <select value={offerSort} onChange={(event) => setOfferSort(event.target.value as typeof offerSort)}>
                    <option value="default">Default</option>
                    <option value="name">Name</option>
                    <option value="marketplace">Marketplace</option>
                    <option value="clients">Clients</option>
                  </select>
                </label>
                {filter || offerClientFilter !== 'all' || offerMarketplaceFilter !== 'all' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setFilter('');
                      setOfferClientFilter('all');
                      setOfferMarketplaceFilter('all');
                    }}
                  >
                    Clear filters
                  </button>
                ) : null}
              </div>
              <div className="resource-actions marketplace-actions">
                <button type="button" disabled={busy} onClick={() => void handle(load)}>
                  Reload offers
                </button>
              </div>
              {loadingOffers ? <p role="status">Loading available plugins…</p> : null}
              {plugins.length ? (
                <div className="workspace">
                  <section className="panel resource-list" aria-labelledby="marketplace-offers-heading">
                    <h4 id="marketplace-offers-heading">Available: {market?.name ?? 'All registered marketplaces'}</h4>
                    <p role="status" className="result-count">
                      {plugins.length} plugin groups
                    </p>
                    <div className="table-scroll">
                      <table>
                        <thead>
                          <tr>
                            <th scope="col">Plugin</th>
                            <th scope="col">Clients</th>
                            <th scope="col">Marketplaces</th>
                          </tr>
                        </thead>
                        <tbody>
                          {plugins.map(({ key, name, offers }) => (
                            <tr
                              key={key}
                              data-selected={activeOfferGroup?.key === key}
                              onClick={() => setOfferSelection(key)}
                            >
                              <th scope="row">
                                <button
                                  type="button"
                                  className="row-button"
                                  aria-pressed={activeOfferGroup?.key === key}
                                >
                                  {name}
                                </button>
                              </th>
                              <td>{offers.map(({ market: source }) => pluginClients[source.client]).join(', ')}</td>
                              <td>{marketplaceOfferMarketplaceNames(offers).join(', ')}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                  {activeOfferGroup ? (
                    <aside className="panel details" aria-labelledby="marketplace-offer-details-heading">
                      <p className="details-title">Details</p>
                      <p className="eyebrow">Native marketplace offer</p>
                      <h4 id="marketplace-offer-details-heading">{activeOfferGroup.name}</h4>
                      <p>{activeOfferGroup.offers[0].plugin.description || 'No description available.'}</p>
                      {detailMarketplaceGroups.map(({ name: marketplaceName, offers, clients, sources, versions }) => (
                        <section className="marketplace-registration" key={marketplaceName}>
                          <h4>{marketplaceName}</h4>
                          <p>
                            <strong>Clients:</strong> {clients.join(', ')}
                          </p>
                          <p>
                            <strong>Source:</strong> {sources.join(', ')}
                          </p>
                          {versions.length ? (
                            <p>
                              <strong>Version:</strong> {versions.join(', ')}
                            </p>
                          ) : null}
                          <div className="resource-actions">
                            {offers.map(({ market: source, plugin }) => (
                              <span key={`${source.client}:${plugin.id}`}>
                                {plugin.operations.includes('install') ? (
                                  <button
                                    type="button"
                                    className="primary-action"
                                    disabled={busy}
                                    onClick={() =>
                                      pick({ client: plugin.client, operation: 'install', target: plugin.id }, plugin)
                                    }
                                  >
                                    Install · {pluginClients[source.client]}
                                  </button>
                                ) : null}
                              </span>
                            ))}
                          </div>
                        </section>
                      ))}
                      {activeOfferGroup.offers.some(({ plugin }) => !plugin.installed) ? (
                        <button
                          type="button"
                          disabled={busy || Boolean(previewing)}
                          onClick={() =>
                            void inspectOffers(activeOfferGroup.offers.filter(({ plugin }) => !plugin.installed))
                          }
                        >
                          Preview / audit
                        </button>
                      ) : null}
                    </aside>
                  ) : null}
                </div>
              ) : loadingOffers ? null : (
                <p>No matching entries reported.</p>
              )}
            </>
          ) : null}
        </>
      ) : null}
      {previewChoices ? (
        <SessionDialog
          title="Choose a verified package"
          subtitle={`Preview / audit · ${previewChoices.plugin}`}
          closeLabel="Cancel preview"
          onClose={() => setPreviewChoices(undefined)}
        >
          {previewChoices.issues.map((message, index) => (
            <p role="alert" key={index}>
              {message}
            </p>
          ))}
          {previewChoices.variants.map(({ path, offers }) => (
            <p key={path}>
              <code>{path}</code> · {offers.map(({ label }) => label).join(', ')}{' '}
              <button
                type="button"
                onClick={() => {
                  const ref = offers[0];
                  const selected = previewChoices.offers.find(
                    ({ market, plugin }) =>
                      market.client === ref.client && market.name === ref.marketplace && plugin.id === ref.plugin,
                  );
                  if (!selected) return;
                  setInspection({
                    title: previewChoices.plugin,
                    subtitle: `Native marketplace · ${selected.market.name} · ${path}`,
                    endpoint: previewEndpoint(selected.market, selected.plugin, path),
                  });
                  setPreviewChoices(undefined);
                }}
              >
                Inspect
              </button>
            </p>
          ))}
        </SessionDialog>
      ) : null}
      {inspection ? (
        <InspectionDialog
          title={inspection.title}
          subtitle={inspection.subtitle}
          endpoint={inspection.endpoint}
          token={token}
          auditScope="Static audit of the selected native marketplace package. Dependencies were not fetched and no code was run."
          onClose={() => setInspection(undefined)}
        />
      ) : null}
      {contribution ? (
        <PluginContributionDialog token={token} marketplace={contribution} onClose={() => setContribution(undefined)} />
      ) : null}
      {result && !result.ticket ? (
        <SessionDialog
          title={result.ok ? 'Marketplace action complete' : 'Marketplace action failed'}
          subtitle="Native plugin management"
          closeLabel="Close result"
          onClose={() => setResult(undefined)}
        >
          <p role={result.ok ? 'status' : 'alert'}>{result.message}</p>
        </SessionDialog>
      ) : null}
      {registering || registrationGroup ? (
        <SessionDialog
          title={registrationGroup ? 'Add marketplace to clients' : 'Register marketplace'}
          subtitle={registrationGroup ? activeMarketplace?.name : 'Native plugin management'}
          closeLabel="Cancel registration"
          onClose={() => {
            setRegistrationGroup(undefined);
            setRegistering(false);
            setChosen([]);
          }}
        >
          {registrationGroup ? registrationForm(activeMarketplace) : registrationForm()}
        </SessionDialog>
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
