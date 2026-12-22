import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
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

const copilotSettingsRelative = ['.github', 'copilot', 'settings.json'];

function isGitHubRepositoryUrl(url, parts) {
  return (
    url.protocol === 'https:' &&
    url.hostname === 'github.com' &&
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash &&
    parts.length === 2
  );
}

function marketplaceRepository(sourceRepository) {
  let url;
  try {
    url = new URL(sourceRepository);
  } catch {
    throw new Error('Copilot Project activation requires a GitHub catalog repository.');
  }
  const parts = url.pathname.split('/').filter(Boolean);
  if (!isGitHubRepositoryUrl(url, parts)) {
    throw new Error('Copilot Project activation requires a GitHub catalog repository.');
  }
  return parts.join('/');
}

function missingPath(error) {
  if (error.code !== 'ENOENT') throw error;
  return undefined;
}

async function statIfExists(path) {
  try {
    return await lstat(path);
  } catch (error) {
    return missingPath(error);
  }
}

function isSettingsPathSafe(info, isFile) {
  return !info.isSymbolicLink() && (isFile ? info.isFile() : info.isDirectory());
}

async function ensureSettingsSegment(current, segment, isFile, create) {
  const path = join(current, segment);
  const info = await statIfExists(path);
  if (info && !isSettingsPathSafe(info, isFile)) throw new Error('Unsafe Copilot project settings path.');
  if (info) return { path };
  if (isFile || !create) return { path: isFile && create ? path : undefined };
  await mkdir(path, { mode: 0o700 });
  return { path };
}

async function ensureCopilotSettingsPath(cwd, create) {
  let current = resolve(cwd);
  for (const [index, segment] of copilotSettingsRelative.entries()) {
    const result = await ensureSettingsSegment(current, segment, index === copilotSettingsRelative.length - 1, create);
    if (!result.path) return undefined;
    current = result.path;
  }
  return current;
}

async function readCopilotSettings(cwd) {
  const path = await ensureCopilotSettingsPath(cwd, false);
  if (!path) return { path: join(resolve(cwd), ...copilotSettingsRelative), original: '{}\n' };
  const info = await lstat(path);
  if (info.size > 1024 * 1024) throw new Error('Copilot project settings exceed the safe size limit.');
  return { path, original: await readFile(path, 'utf8'), mode: info.mode };
}

async function writeCopilotSettings(cwd, current, contents) {
  const path = await ensureCopilotSettingsPath(cwd, true);
  const temporary = join(dirname(path), `.settings-${randomUUID()}.tmp`);
  await writeFile(temporary, contents, {
    mode: current.mode ?? 0o600,
    flag: 'wx',
  });
  await rename(temporary, path);
}

class JsoncParser {
  constructor(text) {
    this.text = text;
    this.position = 0;
  }

  trivia() {
    while (this.position < this.text.length && this.skipTriviaUnit()) {}
  }

  skipTriviaUnit() {
    if (/\s/.test(this.text[this.position])) {
      this.position += 1;
      return true;
    }
    if (this.text.startsWith('//', this.position)) {
      this.lineComment();
      return true;
    }
    if (this.text.startsWith('/*', this.position)) {
      this.blockComment();
      return true;
    }
    return false;
  }

  lineComment() {
    this.position = this.text.indexOf('\n', this.position);
    if (this.position < 0) this.position = this.text.length;
  }

  blockComment() {
    const end = this.text.indexOf('*/', this.position + 2);
    if (end < 0) throw new Error('Unterminated comment in Copilot project settings.');
    this.position = end + 2;
  }

  string() {
    const start = this.position++;
    while (this.position < this.text.length) {
      if (this.consumeStringCharacter()) {
        return { start, end: this.position, value: JSON.parse(this.text.slice(start, this.position)) };
      }
    }
    throw new Error('Malformed string in Copilot project settings.');
  }

  consumeStringCharacter() {
    if (this.text[this.position] === '\\') {
      this.position += 2;
      return false;
    }
    return this.text[this.position++] === '"';
  }

  objectValue(start) {
    this.position += 1;
    const properties = [];
    this.trivia();
    while (this.text[this.position] !== '}') {
      properties.push(this.objectProperty(properties));
      this.trivia();
      if (properties.at(-1).comma === undefined) break;
    }
    if (this.text[this.position++] !== '}') throw new Error('Malformed Copilot project settings object.');
    return { type: 'object', start, end: this.position, properties };
  }

  objectProperty(properties) {
    const key = this.string();
    this.trivia();
    if (this.text[this.position++] !== ':') throw new Error('Malformed Copilot project settings object.');
    const child = this.value();
    this.trivia();
    const comma = this.text[this.position] === ',' ? this.position++ : undefined;
    if (comma === undefined && this.text[this.position] !== '}') {
      throw new Error('Malformed Copilot project settings object.');
    }
    if (properties.some((property) => property.key === key.value)) {
      throw new Error(`Duplicate Copilot project setting: ${key.value}`);
    }
    return { key: key.value, keyStart: key.start, child, comma };
  }

  arrayValue(start) {
    this.position += 1;
    this.trivia();
    while (this.text[this.position] !== ']') this.arrayItem();
    if (this.text[this.position++] !== ']') throw new Error('Malformed Copilot project settings array.');
    return { type: 'array', start, end: this.position };
  }

  arrayItem() {
    this.value();
    this.trivia();
    if (this.text[this.position] === ',') {
      this.position += 1;
      this.trivia();
      return;
    }
    if (this.text[this.position] !== ']') throw new Error('Malformed Copilot project settings array.');
  }

  primitiveValue(start) {
    while (this.position < this.text.length && !/[\s,}\]]/.test(this.text[this.position])) this.position += 1;
    const raw = this.text.slice(start, this.position);
    const valid = ['true', 'false', 'null'].includes(raw) || /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(raw);
    if (!valid) throw new Error('Malformed Copilot project settings value.');
    return { type: 'primitive', start, end: this.position, value: JSON.parse(raw) };
  }

  value() {
    this.trivia();
    const start = this.position;
    if (this.text[this.position] === '"') return { type: 'string', ...this.string() };
    if (this.text[this.position] === '{') return this.objectValue(start);
    if (this.text[this.position] === '[') return this.arrayValue(start);
    return this.primitiveValue(start);
  }

  parse() {
    const root = this.value();
    this.trivia();
    if (root.type !== 'object' || this.position !== this.text.length) {
      throw new Error('Copilot project settings must be a JSON object.');
    }
    return root;
  }
}

function parseJsonc(text) {
  return new JsoncParser(text).parse();
}

function propertyOf(object, key) {
  return object.properties.find((property) => property.key === key);
}

function parentIndent(text, position) {
  const start = text.lastIndexOf('\n', position - 1) + 1;
  return text.slice(start, position).match(/^[ \t]*/)?.[0] ?? '';
}

function projectMarketplaceMatches(marketplace, repository) {
  if (marketplace?.type !== 'object' || marketplace.properties.length !== 1) return false;
  const source = propertyOf(marketplace, 'source')?.child;
  return isGitHubMarketplaceSource(source, repository);
}

function isGitHubMarketplaceSource(source, repository) {
  return (
    source?.type === 'object' &&
    source.properties.length === 2 &&
    propertyOf(source, 'source')?.child.value === 'github' &&
    propertyOf(source, 'repo')?.child.value === repository
  );
}

function addJsoncProperty(text, object, key, value) {
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const baseIndent = parentIndent(text, object.start);
  const childIndent = object.properties.length ? parentIndent(text, object.properties[0].keyStart) : `${baseIndent}  `;
  const keyText = `${JSON.stringify(key)}: ${JSON.stringify(value)}`;
  if (!object.properties.length) {
    return `${text.slice(0, object.end - 1)}${newline}${childIndent}${keyText}${newline}${baseIndent}${text.slice(object.end - 1)}`;
  }
  const last = object.properties.at(-1);
  const at = last.comma === undefined ? last.child.end : last.comma + 1;
  const separator = last.comma === undefined ? ',' : '';
  return `${text.slice(0, at)}${separator}${newline}${childIndent}${keyText}${text.slice(at)}`;
}

function jsoncChild(text, object, root, keys, key) {
  const property = propertyOf(object, key);
  if (property) {
    if (property.child.type !== 'object') throw new Error(`Conflicting Copilot project setting: ${key}`);
    return { text, object: property.child, root };
  }
  text = addJsoncProperty(text, object, key, {});
  root = parseJsonc(text);
  return { text, object: findJsoncParent(root, keys, key), root };
}

function jsoncParent(text, keys) {
  let root = parseJsonc(text);
  let object = root;
  for (const key of keys.slice(0, -1)) {
    const next = jsoncChild(text, object, root, keys, key);
    text = next.text;
    object = next.object;
    root = next.root;
  }
  return { text, object };
}

function findJsoncParent(root, keys, target) {
  let object = root;
  for (const key of keys.slice(0, keys.indexOf(target) + 1)) {
    object = propertyOf(object, key).child;
  }
  return object;
}

function removeJsoncProperty(text, object, property) {
  const index = object.properties.indexOf(property);
  const previous = object.properties[index - 1];
  const start = previous && property.comma === undefined ? previous.comma : property.keyStart;
  const end = property.comma === undefined ? property.child.end : property.comma + 1;
  return `${text.slice(0, start)}${text.slice(end)}`;
}

function editJsoncSetting(text, keys, value) {
  const parent = jsoncParent(text, keys);
  text = parent.text;
  const object = parent.object;
  const key = keys.at(-1);
  const property = propertyOf(object, key);
  if (value === undefined) return property ? removeJsoncProperty(text, object, property) : text;
  if (!property) return addJsoncProperty(text, object, key, value);
  return `${text.slice(0, property.child.start)}${JSON.stringify(value)}${text.slice(property.child.end)}`;
}

function validateCopilotPluginId(id) {
  if (typeof id !== 'string' || !/^[^@\s]+@[^@\s]+$/.test(id)) {
    throw new TypeError('Copilot Project activation requires a qualified plugin identity.');
  }
}

function validateCopilotDeclarations(marketplaces, enabledPlugins) {
  if ((marketplaces && marketplaces.type !== 'object') || (enabledPlugins && enabledPlugins.type !== 'object')) {
    throw new Error('Copilot project settings contain conflicting plugin declarations.');
  }
}

function validateCopilotInstall(market, existing, repository) {
  if (existing && !projectMarketplaceMatches(existing, repository)) {
    throw new Error(`Copilot marketplace ${market} conflicts with the catalog source.`);
  }
}

function updateCopilotSettings(contents, id, market, repository, existing, enabledPlugins, install) {
  if (install) {
    validateCopilotInstall(market, existing, repository);
    contents = editJsoncSetting(contents, ['extraKnownMarketplaces', market], { source: 'github', repo: repository });
    return editJsoncSetting(contents, ['enabledPlugins', id], true);
  }
  const enabled = propertyOf(enabledPlugins ?? { properties: [] }, id)?.child;
  if (enabled?.value !== true) throw new Error(`Copilot plugin ${id} is not declared in this project.`);
  return editJsoncSetting(contents, ['enabledPlugins', id], undefined);
}

async function mutateCopilotProject(id, sourceRepository, install, cwd) {
  validateCopilotPluginId(id);
  const repository = marketplaceRepository(sourceRepository);
  const market = id.slice(id.indexOf('@') + 1);
  const current = await readCopilotSettings(cwd);
  const root = parseJsonc(current.original);
  const marketplaces = propertyOf(root, 'extraKnownMarketplaces')?.child;
  const enabledPlugins = propertyOf(root, 'enabledPlugins')?.child;
  validateCopilotDeclarations(marketplaces, enabledPlugins);
  const existing = marketplaces ? propertyOf(marketplaces, market)?.child : undefined;
  const contents = updateCopilotSettings(current.original, id, market, repository, existing, enabledPlugins, install);
  await writeCopilotSettings(cwd, current, contents);
}

function isOptionalCopilotUpdateScope(client, scope, operation) {
  return client === 'copilot' && operation === 'update' && scope === undefined;
}

function supportedPluginScopes(client) {
  return {
    claude: ['project', 'user', 'local'],
    copilot: ['project', 'user'],
    omp: ['project', 'user'],
  }[client];
}

function pluginScope(client, scope, operation) {
  if (isOptionalCopilotUpdateScope(client, scope, operation)) return;
  if (!supportedPluginScopes(client)?.includes(scope)) {
    throw new Error(`Unsupported ${client} plugin scope: ${scope}`);
  }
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

  function validatePluginId(id) {
    if (typeof id !== 'string' || !id || id.trim() !== id || id.startsWith('-')) {
      throw new TypeError('Plugin id must be a non-empty native plugin identity');
    }
  }

  function copilotProjectMutation(operation, id, scope, sourceRepository) {
    if (client !== 'copilot' || scope !== 'project') return undefined;
    if (operation === 'install') return mutateCopilotProject(id, sourceRepository, true, cwd);
    if (operation === 'uninstall') return mutateCopilotProject(id, sourceRepository, false, cwd);
    return undefined;
  }

  function nativeMutationArgs(operation, id, scope) {
    const verb = client === 'omp' && operation === 'update' ? 'upgrade' : operation;
    const args = [verb, id];
    if (client === 'claude') args.push('--scope', scope, '--json');
    else if (client === 'omp') args.push('--scope', scope);
    return args;
  }

  async function mutatePlugin(operation, id, scope, sourceRepository) {
    validatePluginId(id);
    pluginScope(client, scope, operation);
    const projectMutation = copilotProjectMutation(operation, id, scope, sourceRepository);
    if (projectMutation) return projectMutation;
    return invoke(nativeMutationArgs(operation, id, scope));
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
    installPlugin(id, scope, sourceRepository) {
      return mutatePlugin('install', id, scope, sourceRepository);
    },
    updatePlugin(id, scope) {
      return mutatePlugin('update', id, scope);
    },
    removePlugin(id, scope, sourceRepository) {
      return mutatePlugin('uninstall', id, scope, sourceRepository);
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
