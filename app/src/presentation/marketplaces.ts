import type {
  MarketplaceRegistrationResult,
  MarketplaceRegistrationReview,
} from '../application/marketplace-registration.js';
import {
  pluginClients,
  type CatalogMarketplace,
  type NativeMarketplace,
  isInstalledMarketplacePlugin,
  type NativePlugin,
  type PluginClient,
} from '../core/plugins/model.js';
import { githubMarketplaceRepository } from '../core/plugins/repository.js';

export type MarketplaceOffer = { market: NativeMarketplace; plugin: NativePlugin };
export type MarketplaceGroup = {
  key: string;
  name: string;
  source: string;
  registrationTarget?: string;
  registrations: NativeMarketplace[];
  catalogs: string[];
};

export const marketplaceClients = Object.keys(pluginClients) as PluginClient[];

function marketplaceSource(market: NativeMarketplace, includeBuiltIn = false) {
  if (market.builtIn && !includeBuiltIn) return;
  const [raw, ref, ...extra] = market.source.split(' # ');
  if (extra.length) return;
  const source = raw.replace(/^Local:\s+/i, '');
  if (/^(?:\/|[a-z]:[/\\])/i.test(source)) return { source, target: ref === undefined ? source : undefined, ref };
  if (market.unsupportedContributionSource || source !== raw) return;
  const repo = githubMarketplaceRepository(source);
  if (!repo) return;
  const repository = `https://github.com/${repo.toLowerCase()}`;
  return { source: repository, target: ref === undefined ? repository : undefined, ref };
}

const sourceKey = (source: string, ref?: string) => JSON.stringify(['source', source, ref]);

export function marketplaceGroupKey(market: NativeMarketplace) {
  const source = marketplaceSource(market);
  return source
    ? sourceKey(source.source, source.ref)
    : JSON.stringify(['registration', market.client, market.name, market.source]);
}

export function groupMarketplaces(markets: readonly NativeMarketplace[], detected: readonly CatalogMarketplace[] = []) {
  const sources = new Map<string, { name: string; source: string; catalogs: string[] }>();
  for (const { name, catalog, repository } of detected) {
    const repo = githubMarketplaceRepository(repository);
    if (!repo) continue;
    const source = `https://github.com/${repo.toLowerCase()}`;
    const key = sourceKey(source);
    const existing = sources.get(key);
    if (!existing) sources.set(key, { name, source, catalogs: [catalog] });
    else if (!existing.catalogs.includes(catalog)) existing.catalogs.push(catalog);
  }
  const groups = new Map<string, MarketplaceGroup>();
  for (const market of markets) {
    const builtIn = market.builtIn && marketplaceSource(market, true);
    const builtInKey = builtIn && sourceKey(builtIn.source, builtIn.ref);
    const key = builtInKey && sources.has(builtInKey) ? builtInKey : marketplaceGroupKey(market);
    const group = groups.get(key);
    if (group) group.registrations.push(market);
    else
      groups.set(key, {
        key,
        name: market.name,
        source: market.source,
        registrationTarget: marketplaceSource(market)?.target,
        registrations: [market],
        catalogs: [],
      });
  }
  for (const [key, detected] of sources) {
    const group = groups.get(key);
    if (group) {
      group.catalogs = detected.catalogs;
      group.registrationTarget = detected.source;
    } else {
      groups.set(key, { key, ...detected, registrationTarget: detected.source, registrations: [] });
    }
  }
  return Array.from(groups.values());
}

export function missingMarketplaceClients(group: MarketplaceGroup) {
  return group.registrationTarget
    ? marketplaceClients.filter((client) => !group.registrations.some((market) => market.client === client))
    : [];
}

export function offerName({ plugin: { id } }: MarketplaceOffer) {
  const separator = id.indexOf('@');
  return separator === -1 ? id : id.slice(0, separator);
}

export function includeInstalledMarketplaceOffers(
  markets: readonly NativeMarketplace[],
  offers: readonly MarketplaceOffer[],
  installed: readonly NativePlugin[],
): MarketplaceOffer[] {
  const result = [...offers];
  const included = new Set(offers.map(({ market, plugin }) => JSON.stringify([market.client, plugin.id])));
  for (const plugin of installed) {
    const key = JSON.stringify([plugin.client, plugin.id]);
    if (included.has(key) || !isInstalledMarketplacePlugin(plugin)) continue;
    const market = markets.find(
      (candidate) => candidate.client === plugin.client && candidate.name === plugin.marketplace,
    );
    if (!market) continue;
    included.add(key);
    result.push({ market, plugin });
  }
  return result;
}

export function groupMarketplaceOffers(offers: Iterable<MarketplaceOffer>) {
  const groups = new Map<string, { key: string; name: string; offers: MarketplaceOffer[] }>();
  for (const offer of offers) {
    const name = offerName(offer);
    const key = JSON.stringify([marketplaceGroupKey(offer.market), name]);
    const group = groups.get(key);
    if (group) group.offers.push(offer);
    else groups.set(key, { key, name, offers: [offer] });
  }
  return groups.values();
}
export function groupOffersByMarketplaceName(offers: Iterable<MarketplaceOffer>) {
  const groups = new Map<string, MarketplaceOffer[]>();
  for (const offer of offers) {
    const group = groups.get(offer.market.name);
    if (group) group.push(offer);
    else groups.set(offer.market.name, [offer]);
  }
  return groups;
}

export function marketplaceOfferMarketplaceNames(offers: Iterable<MarketplaceOffer>) {
  return [...groupOffersByMarketplaceName(offers).keys()];
}

export function marketplaceRegistrationReviewLines({ source, clients }: MarketplaceRegistrationReview) {
  return [
    `Source: ${source}`,
    ...clients.map((entry) =>
      entry.ready
        ? `${pluginClients[entry.client]}${entry.scope ? ` (${entry.scope} scope)` : ''}`
        : `${pluginClients[entry.client]} — unavailable: ${entry.message}`,
    ),
    'Registers the marketplace only. No plugin is installed or enabled.',
  ];
}

export function marketplaceRegistrationResultLine({ client, ok, message }: MarketplaceRegistrationResult) {
  return `${pluginClients[client]} — ${ok ? 'Registered' : 'Failed'}${message ? `: ${message}` : ''}`;
}
