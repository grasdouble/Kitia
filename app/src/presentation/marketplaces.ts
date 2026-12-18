import type {
  MarketplaceRegistrationResult,
  MarketplaceRegistrationReview,
} from '../application/marketplace-registration.js';
import { pluginClients, type NativeMarketplace, type NativePlugin, type PluginClient } from '../core/plugins/model.js';
import { githubMarketplaceRepository } from '../core/plugins/repository.js';

export type MarketplaceOffer = { market: NativeMarketplace; plugin: NativePlugin };
export type MarketplaceGroup = {
  key: string;
  name: string;
  source: string;
  registrationTarget?: string;
  registrations: NativeMarketplace[];
};

export const marketplaceClients = Object.keys(pluginClients) as PluginClient[];

function marketplaceSource(market: NativeMarketplace) {
  if (market.builtIn) return;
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

export function marketplaceGroupKey(market: NativeMarketplace) {
  const source = marketplaceSource(market);
  return JSON.stringify(
    source ? ['source', source.source, source.ref] : ['registration', market.client, market.name, market.source],
  );
}

export function groupMarketplaces(markets: readonly NativeMarketplace[]) {
  const groups = new Map<string, MarketplaceGroup>();
  for (const market of markets) {
    const key = marketplaceGroupKey(market);
    const group = groups.get(key);
    if (group) group.registrations.push(market);
    else
      groups.set(key, {
        key,
        name: market.name,
        source: market.source,
        registrationTarget: marketplaceSource(market)?.target,
        registrations: [market],
      });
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
