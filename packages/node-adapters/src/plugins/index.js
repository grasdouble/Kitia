import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

async function runNative(command, args, { cwd }) {
  return execFileAsync(command, args, { cwd, encoding: 'utf8' });
}

function outputText(result) {
  return typeof result === 'string' ? result : (result?.stdout ?? '');
}

function sourceText(source) {
  if (typeof source === 'string') return source;
  if (source && typeof source === 'object') return source.repo ?? source.url ?? source.path ?? source.source;
  return undefined;
}

function isRegistrationObject(item) {
  return item !== null && typeof item === 'object' && !Array.isArray(item);
}

function registrationSource(item, client) {
  const value = client === 'claude' ? (item.repo ?? item.url ?? item.path ?? item.source) : item.source;
  return sourceText(value);
}

function registrationExtras(item, client) {
  const ref = client === 'claude' && typeof item.ref === 'string' ? item.ref : undefined;
  const builtIn = item.builtIn ?? item.isDefault;
  return {
    ...(ref ? { ref } : {}),
    ...(typeof builtIn === 'boolean' ? { builtIn } : {}),
  };
}

function normalizeRegistration(item, client) {
  if (!isRegistrationObject(item)) throw new Error('Malformed native marketplace registration');
  const name = item.name;
  const source = registrationSource(item, client);
  if (typeof name !== 'string' || !name || typeof source !== 'string' || !source) {
    throw new Error('Malformed native marketplace registration');
  }
  const extras = registrationExtras(item, client);
  return {
    registrationId: name,
    name,
    source: extras.ref ? `${source} # ${extras.ref}` : source,
    ...(extras.builtIn !== undefined ? { builtIn: extras.builtIn } : {}),
  };
}

function parseJsonMarketplaces(text, client) {
  const data = JSON.parse(text);
  if (!Array.isArray(data)) throw new Error('Malformed native marketplace list');
  return data.map((item) => normalizeRegistration(item, client));
}

function parseOmpMarketplaces(text) {
  if (/^\s*no marketplaces configured\.?\s*$/im.test(text)) return [];
  const lines = text.split(/\r?\n/);
  const heading = lines.findIndex((line) => /^\s*Configured Marketplaces:\s*$/.test(line));
  if (heading < 0) throw new Error('Malformed Oh My Pi marketplace list');
  const entries = lines.slice(heading + 1).filter((line) => line.trim());
  return entries.map((line) => {
    const match = line.match(/^ {2}([\w.-]+) {2,}(.+?)\s*$/);
    if (!match) throw new Error('Malformed Oh My Pi marketplace registration');
    return normalizeRegistration({ name: match[1].trim(), source: match[2].trim() }, 'omp');
  });
}

function resolveRegistration(registrations, registrationId) {
  const matches = registrations.filter((registration) => registration.registrationId === registrationId);
  if (matches.length !== 1)
    throw new Error(
      matches.length
        ? `Ambiguous marketplace registration: ${registrationId}`
        : `Marketplace registration not found: ${registrationId}`,
    );
  return matches[0];
}

function pluginFromOffer(item, market, client) {
  const id = client === 'claude' ? item.pluginId : `${item.name}@${market.name}`;
  if (typeof id !== 'string' || !id) throw new Error('Malformed native marketplace offer');
  const provenance = sourceText(item.source) ?? market.source;
  return {
    client,
    id,
    marketplace: market.name,
    provenance,
    ...(typeof item.description === 'string' ? { description: item.description } : {}),
    ...(typeof item.version === 'string' ? { version: item.version } : {}),
    installed: false,
    operations: ['install'],
  };
}

function parseJsonOffers(text, market) {
  const data = JSON.parse(text);
  if (!Array.isArray(data.available) && market.client === 'claude') throw new Error('Malformed Claude offer list');
  if (!Array.isArray(data) && market.client !== 'claude') throw new Error('Malformed native offer list');
  const items =
    market.client === 'claude' ? data.available.filter((item) => item.marketplaceName === market.name) : data;
  return items.map((item) => ({
    market,
    plugin: pluginFromOffer(item, market, market.client),
  }));
}

function parseOmpOffers(text, market) {
  const [heading, ...lines] = text.trimEnd().split(/\r?\n/);
  if (heading === `No plugins found in ${market.name}`) return [];
  if (heading !== `Available Plugins (${market.name}):`) throw new Error('Malformed Oh My Pi offer list');
  return lines.flatMap((line) => {
    if (!line || line.startsWith('    ')) return [];
    const match = /^  ([a-z\d][a-z\d._-]*)(?:@([^\s]+))?$/i.exec(line);
    if (!match) throw new Error('Malformed Oh My Pi offer');
    return [
      {
        market,
        plugin: pluginFromOffer({ name: match[1], version: match[2] }, market, 'omp'),
      },
    ];
  });
}

function createClient({
  client,
  command,
  cwd,
  run,
  listArgs,
  browseArgs,
  parseOffers,
  addArgs,
  updateArgs,
  removeArgs,
  parse,
}) {
  async function invoke(args) {
    return run(command, args, { cwd });
  }

  async function listMarketplaces() {
    const text = outputText(await invoke(listArgs));
    return parse(text);
  }

  async function browseOffers(name) {
    const matches = (await listMarketplaces()).filter((registration) => registration.name === name);
    if (matches.length !== 1) throw new Error('Choose a unique registered marketplace');
    const market = { client, ...matches[0] };
    const text = outputText(await invoke(browseArgs(name)));
    return parseOffers(text, market);
  }

  async function mutate(args) {
    return invoke(args);
  }

  async function mutateRegistration(registrationId, argsFor) {
    const registration = resolveRegistration(await listMarketplaces(), registrationId);
    return mutate(argsFor(registration.name));
  }

  return {
    listMarketplaces,
    browseOffers,
    register(source) {
      const value = sourceText(source);
      if (typeof value !== 'string' || !value) {
        return Promise.reject(new TypeError('Marketplace source must be a non-empty string'));
      }
      return mutate(addArgs(value));
    },
    refresh(registrationId) {
      return mutateRegistration(registrationId, updateArgs);
    },
    remove(registrationId) {
      return mutateRegistration(registrationId, removeArgs);
    },
  };
}

export function createNativeMarketplaceClients({ cwd = process.cwd(), run = runNative } = {}) {
  return {
    claude: createClient({
      client: 'claude',
      command: 'claude',
      cwd,
      run,
      listArgs: ['plugin', 'marketplace', 'list', '--json'],
      addArgs: (source) => ['plugin', 'marketplace', 'add', source, '--scope', 'user'],
      updateArgs: (name) => ['plugin', 'marketplace', 'update', name],
      removeArgs: (name) => ['plugin', 'marketplace', 'remove', name, '--scope', 'user'],
      parse: (text) => parseJsonMarketplaces(text, 'claude'),
      browseArgs: () => ['plugin', 'list', '--available', '--json'],
      parseOffers: parseJsonOffers,
    }),
    copilot: createClient({
      client: 'copilot',
      command: 'copilot',
      cwd,
      run,
      listArgs: ['plugin', 'marketplace', 'list', '--json'],
      addArgs: (source) => ['plugin', 'marketplace', 'add', source],
      updateArgs: (name) => ['plugin', 'marketplace', 'update', name],
      removeArgs: (name) => ['plugin', 'marketplace', 'remove', name],
      parse: (text) => parseJsonMarketplaces(text, 'copilot'),
      browseArgs: (name) => ['plugin', 'marketplace', 'browse', name, '--json'],
      parseOffers: parseJsonOffers,
    }),
    omp: createClient({
      client: 'omp',
      command: 'omp',
      cwd,
      run,
      listArgs: ['plugin', 'marketplace', 'list'],
      addArgs: (source) => ['plugin', 'marketplace', 'add', source],
      updateArgs: (name) => ['plugin', 'marketplace', 'update', name],
      removeArgs: (name) => ['plugin', 'marketplace', 'remove', name],
      parse: parseOmpMarketplaces,
      browseArgs: (name) => ['plugin', 'discover', name],
      parseOffers: parseOmpOffers,
    }),
  };
}
