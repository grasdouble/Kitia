const repositoryPattern = /^([a-z\d][a-z\d-]*\/[a-z\d_.-]+?)(?:\.git)?\/?$/i;
// `github/owner/name` names its host; in `github/name`, GitHub is the owner.
const repositoryPrefix =
  /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/|github\/(?=[^/]+\/[^/]+$))/i;

// The `owner/name` of a GitHub source in any form that a client or a catalog reports, such as `GitHub: owner/name`.
// Local, pinned and other sources have none.
export function githubMarketplaceRepository(source) {
  if (typeof source !== 'string' || /\.json$/i.test(source)) return undefined;
  const value = source.trim().replace(/^(?:GitHub|URL):\s+/i, '');
  const repository = repositoryPattern.exec(value.replace(repositoryPrefix, ''))?.[1];
  return /\/\.{1,2}$/.test(repository ?? '') ? undefined : repository;
}

// The same for every form of one source, so that its registrations and offers can be grouped across clients.
export function marketplaceSourceId(source) {
  if (typeof source !== 'string') return undefined;
  const [reported, ref, ...extra] = source.split(' # ');
  if (extra.length) return undefined;
  const pin = ref === undefined ? '' : ` # ${ref}`;
  const path = reported.replace(/^Local:\s+/i, '');
  if (/^(?:\/|[a-z]:[/\\])/i.test(path)) return `local:${path}${pin}`;
  const repository = githubMarketplaceRepository(reported);
  return repository && `github:${repository.toLowerCase()}${pin}`;
}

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
  const declared = new Set(discovered.map(({ recognizedId }) => recognizedId));
  for (const registration of registrations) {
    // A client manages its built-in marketplaces itself: only a catalog that declares the source gives it a shared row.
    const separate = registration.builtIn && !declared.has(registration.recognizedId);
    addSource(
      separate ? { ...registration, recognizedId: undefined } : registration,
      { client: registration.client, registrationId: registration.registrationId },
      groups,
      recognized,
    );
  }
  for (const declaration of discovered) addSource(declaration, null, groups, recognized);
  return groups;
}
