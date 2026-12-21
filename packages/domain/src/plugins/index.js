function recognizedKey(source) {
  return source.recognizedId ? `recognized:${source.recognizedId}` : null;
}

function newGroup(source, id) {
  return {
    id,
    recognizedId: source.recognizedId ?? null,
    name: source.name,
    registrations: [],
    catalogOrigins: [],
    registrationStatus: 'unregistered',
  };
}

function groupFor(source, groups, recognized) {
  const key = recognizedKey(source);
  const existing = key ? recognized.get(key) : undefined;
  if (existing) return existing;

  const group = newGroup(source, key ?? `unrecognized:${groups.length}`);
  groups.push(group);
  if (key) recognized.set(key, group);
  return group;
}

function addRegistration(group, registration) {
  if (!registration) return;
  group.registrations.push(registration);
  group.registrationStatus = 'registered';
}

function addCatalogOrigin(group, source) {
  if (source.catalog && !group.catalogOrigins.includes(source.catalog)) group.catalogOrigins.push(source.catalog);
}

function addSource(source, registration, groups, recognized) {
  const group = groupFor(source, groups, recognized);
  addRegistration(group, registration);
  addCatalogOrigin(group, source);
}

export function groupNativeMarketplaces({ registrations = [], discovered = [] } = {}) {
  const groups = [];
  const recognized = new Map();
  for (const registration of registrations) {
    addSource(
      registration,
      { client: registration.client, registrationId: registration.registrationId },
      groups,
      recognized,
    );
  }
  for (const declaration of discovered) addSource(declaration, null, groups, recognized);
  return groups;
}
