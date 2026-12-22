function clientFor(marketplaceClients, client) {
  return marketplaceClients instanceof Map ? marketplaceClients.get(client) : marketplaceClients[client];
}

async function readClient(client, marketplaceClients) {
  try {
    return { client, inventory: await clientFor(marketplaceClients, client).listMarketplaces() };
  } catch (error) {
    return { client, error };
  }
}

function collectInventory(result, registrations, unavailable, empty) {
  if (result.error) {
    unavailable.push({ client: result.client, error: result.error });
    return;
  }
  if (result.inventory.length === 0) empty.push(result.client);
  for (const registration of result.inventory) registrations.push({ client: result.client, ...registration });
}

export async function discoverNativeMarketplaces(clients, { marketplaceClients }) {
  const registrations = [];
  const unavailable = [];
  const empty = [];
  for (const client of clients) {
    const result = await readClient(client, marketplaceClients);
    collectInventory(result, registrations, unavailable, empty);
  }
  return { registrations, unavailable, empty };
}

async function registerForClient(source, client, marketplaceClients) {
  try {
    const registration = await clientFor(marketplaceClients, client).register(source);
    return { client, ok: true, registration };
  } catch (error) {
    return { client, ok: false, error };
  }
}

export function browseNativeMarketplaceOffers(client, name, { marketplaceClients }) {
  return clientFor(marketplaceClients, client).browseOffers(name);
}
async function browseRegistration(registration, marketplaceClients) {
  try {
    const offers = await browseNativeMarketplaceOffers(registration.client, registration.name, { marketplaceClients });
    return offers.length ? { offers } : { empty: registration };
  } catch (error) {
    return { unavailable: { ...registration, error } };
  }
}

export async function browseRegisteredMarketplaceOffers(registrations, { marketplaceClients }) {
  const results = await Promise.all(
    registrations.map((registration) => browseRegistration(registration, marketplaceClients)),
  );
  return {
    offers: results.flatMap(({ offers = [] }) => offers),
    empty: results.flatMap(({ empty = [] }) => empty),
    unavailable: results.flatMap(({ unavailable = [] }) => unavailable),
  };
}

export async function registerNativeMarketplace(source, clients, { marketplaceClients }) {
  const outcomes = [];
  for (const client of clients) outcomes.push(await registerForClient(source, client, marketplaceClients));
  return outcomes;
}

export function refreshNativeMarketplace(client, registrationId, { marketplaceClients }) {
  return clientFor(marketplaceClients, client).refresh(registrationId);
}

export function removeNativeMarketplace(client, registrationId, { marketplaceClients }) {
  return clientFor(marketplaceClients, client).remove(registrationId);
}
