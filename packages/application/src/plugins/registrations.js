const clientNames = { claude: 'Claude Code', copilot: 'GitHub Copilot CLI', omp: 'Oh My Pi' };
const repositoryPattern = /^([a-z\d][a-z\d-]*\/[a-z\d_.-]+?)(?:\.git)?\/?$/i;
const repositoryPrefix =
  /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/|github\/(?=[^/]+\/[^/]+$))/i;

export function readablePluginError(error) {
  const message = error instanceof Error ? error.message : 'Native plugin command failed.';
  return message.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').trim();
}

// The `owner/name` of a GitHub source. Local, pinned and other sources have none, so they match no catalog.
function githubRepository(source) {
  if (typeof source !== 'string' || /\.json$/i.test(source)) return undefined;
  const repository = repositoryPattern.exec(source.trim().replace(repositoryPrefix, ''))?.[1];
  return /\/\.{1,2}$/.test(repository ?? '') ? undefined : repository;
}

function catalogMarketplace(resource, client) {
  const repository = githubRepository(resource.sourceRepository);
  if (!repository) throw new Error(`The marketplace of ${resource.id} has no GitHub source to verify.`);
  return {
    client,
    marketplace: resource.id.slice(resource.id.lastIndexOf('@') + 1),
    source: `https://github.com/${repository}`,
  };
}

function sameRepository(left, right) {
  return githubRepository(left)?.toLowerCase() === githubRepository(right).toLowerCase();
}

async function readRegistrations(adapter, client) {
  try {
    return await adapter.listMarketplaces();
  } catch (error) {
    throw new Error(`Marketplaces of ${clientNames[client]} could not be read: ${readablePluginError(error)}`);
  }
}

// A client installs `plugin@marketplace` from whatever source it has under that name.
async function isRegistered({ client, marketplace, source }, adapter) {
  const registrations = await readRegistrations(adapter, client);
  const matches = registrations.filter(({ name }) => name.toLowerCase() === marketplace.toLowerCase());
  if (!matches.length) return false;
  const [match] = matches;
  if (matches.length === 1 && match.name === marketplace && sameRepository(match.source, source)) return true;
  const found = matches.map((registration) => `${registration.name} (${registration.source})`).join(', ');
  throw new Error(`${clientNames[client]} already has marketplace ${found}, which is not ${marketplace} (${source}).`);
}

// Copilot reads a project declaration, which names its own marketplace, at the start of a session.
function isDeclaredInProject({ client, scope }) {
  return client === 'copilot' && scope === 'project';
}

function registrationPrompt(request, resource) {
  const { client, marketplace, source } = request;
  return {
    ...request,
    operation: 'marketplace-add',
    id: `${marketplace} from ${source}`,
    notice: `Registers marketplace ${marketplace} in ${clientNames[client]}, to install ${resource.id} from it.`,
  };
}

function registrationKey({ client, marketplace, source }) {
  return JSON.stringify([client, marketplace, source.toLowerCase()]);
}

async function register(request, adapter) {
  const { client, marketplace, source } = request;
  try {
    await adapter.register(source);
  } catch (error) {
    throw new Error(
      `Marketplace ${marketplace} could not be registered in ${clientNames[client]}: ${readablePluginError(error)}`,
    );
  }
  if (!(await isRegistered(request, adapter)))
    throw new Error(`${clientNames[client]} registered ${source}, but not as marketplace ${marketplace}.`);
}

// The marketplace registrations one catalog installation needs. `request` only reads and asks for consent; `ensure`
// checks the registration again right before an installation, and adds it when it was approved.
export function createCatalogRegistrations(clientFor, confirm) {
  const decisions = new Map();
  const additions = new Map();
  const registered = new Set();

  async function request(resource, target) {
    const wanted = catalogMarketplace(resource, target.client);
    const key = registrationKey(wanted);
    if ((await isRegistered(wanted, clientFor(target.client))) || isDeclaredInProject(target)) return;
    if (typeof confirm !== 'function')
      throw new Error(
        `Marketplace ${wanted.marketplace} is not registered in ${clientNames[target.client]}; register it first.`,
      );
    if (!decisions.has(key)) decisions.set(key, Boolean(await confirm(registrationPrompt(wanted, resource))));
  }

  async function ensure(resource, target) {
    const wanted = catalogMarketplace(resource, target.client);
    const key = registrationKey(wanted);
    const adapter = clientFor(target.client);
    if ((await isRegistered(wanted, adapter)) || isDeclaredInProject(target)) return true;
    if (!decisions.has(key))
      throw new Error(`Marketplace ${wanted.marketplace} is no longer registered in ${clientNames[target.client]}.`);
    if (!decisions.get(key)) return false;
    if (!additions.has(key)) additions.set(key, register(wanted, adapter));
    await additions.get(key);
    registered.add(key);
    return true;
  }

  // The marketplace this installation added to the client of a target, which stays when the plugin is not installed.
  function added(resource, target) {
    const wanted = catalogMarketplace(resource, target.client);
    return registered.has(registrationKey(wanted)) ? wanted.marketplace : undefined;
  }

  return { request, ensure, added };
}

async function registrationRefusal(registrations, { resource, target }) {
  try {
    await registrations.request(resource, target);
    return undefined;
  } catch (error) {
    return { ...target, error };
  }
}

// What a catalog installation would ask or refuse, without asking or changing anything.
export async function reviewRegistrations(entries, clientFor) {
  const required = [];
  const registrations = createCatalogRegistrations(clientFor, ({ client, marketplace, source, id, notice }) => {
    required.push({ client, marketplace, source, id, notice });
    return false;
  });
  const refused = [];
  for (const entry of entries) refused.push(await registrationRefusal(registrations, entry));
  return { required, refused: refused.filter(Boolean) };
}
