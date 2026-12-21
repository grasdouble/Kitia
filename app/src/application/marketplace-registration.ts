import { isPluginClient, isPluginRequestTarget, type PluginClient, type PluginScope } from '../core/plugins/model.js';
import { CatalogError } from '../core/resources/model.js';
import type { PluginManager, PreparedPlugin } from './plugins.js';

export type MarketplaceRegistrationReview = {
  source: string;
  clients: MarketplaceRegistrationClient[];
};

type MarketplaceRegistrationClient = { client: PluginClient } & (
  | { ready: true; scope?: PluginScope }
  | { ready: false; message: string }
);

export type MarketplaceRegistrationResult = { client: PluginClient; ok: boolean; message: string };

export type PreparedMarketplaceRegistration = {
  review: MarketplaceRegistrationReview;
  apply: () => Promise<MarketplaceRegistrationResult[]>;
};

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export async function prepareMarketplaceRegistration(
  manager: Pick<PluginManager, 'prepare'>,
  input: unknown,
): Promise<PreparedMarketplaceRegistration> {
  const request = input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  const { source, clients } = request;
  if (
    Object.keys(request).some((key) => key !== 'source' && key !== 'clients') ||
    !Array.isArray(clients) ||
    !clients.length ||
    clients.length > 3 ||
    !clients.every(isPluginClient) ||
    new Set(clients).size !== clients.length
  )
    throw new CatalogError('Choose distinct native clients for this marketplace registration.', 'INVALID_ARGUMENT');
  if (!isPluginRequestTarget(source)) throw new CatalogError('Enter a valid marketplace source.', 'INVALID_ARGUMENT');
  const entries = await Promise.all(
    clients.map(
      async (
        client,
      ): Promise<
        | { review: Extract<MarketplaceRegistrationClient, { ready: true }>; prepared: PreparedPlugin }
        | { review: Extract<MarketplaceRegistrationClient, { ready: false }> }
      > => {
        try {
          const prepared = await manager.prepare({ client, operation: 'marketplace-add', target: source });
          return { review: { client, ready: true, scope: prepared.review.scope }, prepared };
        } catch (error) {
          return { review: { client, ready: false, message: message(error) } };
        }
      },
    ),
  );
  let used = false;
  return {
    review: { source, clients: entries.map(({ review }) => review) },
    async apply() {
      if (used) throw new CatalogError('This marketplace registration was already confirmed.', 'STALE_SOURCE');
      used = true;
      return Promise.all(
        entries.map(async (entry): Promise<MarketplaceRegistrationResult> => {
          const { client } = entry.review;
          if (!('prepared' in entry)) return { client, ok: false, message: entry.review.message };
          try {
            const { result } = await entry.prepared.apply();
            return { client, ok: result.ok, message: result.message };
          } catch (error) {
            return { client, ok: false, message: message(error) };
          }
        }),
      );
    },
  };
}
