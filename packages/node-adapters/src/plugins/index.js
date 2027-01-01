import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { access, constants, lstat, mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join, resolve } from 'node:path';
import { promisify } from 'node:util';

import { githubMarketplaceRepository } from '@grasdouble/kitia-domain/plugins';

const execFileAsync = promisify(execFile);

function nativeExecutionError(error, command, timeout) {
  if (error.killed && error.code === null)
    return new Error(
      `${command} did not finish within ${timeout / 1000} seconds and was stopped. Check its state before trying again.`,
    );
  if (typeof error.code !== 'number') return error;
  const output = [error.stderr, error.stdout].filter(Boolean).join('\n').trim();
  return Object.assign(new Error(output || error.message), {
    code: error.code,
    stdout: error.stdout ?? '',
    stderr: error.stderr ?? '',
  });
}

async function execute(file, args, { cwd, env = process.env, signal, timeout }) {
  const running = execFileAsync(file, args, {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    timeout,
    signal,
    maxBuffer: 8 * 1024 * 1024,
    env: { ...env, NO_COLOR: '1', FORCE_COLOR: '0' },
  });
  // Nobody can answer a question asked on this input.
  running.child.stdin?.end();
  // The timeout only asks the client to stop, which it can ignore.
  const force = setTimeout(() => running.child.kill('SIGKILL'), timeout + Math.min(timeout, 5_000));
  try {
    return await running;
  } catch (error) {
    throw nativeExecutionError(error, basename(file), timeout);
  } finally {
    clearTimeout(force);
  }
}

// The shim of a version manager that has no version of the client: it stopped before running anything.
function isUnresolvedShim({ code, stdout, stderr }, command) {
  if (typeof code !== 'number' || stdout.trim()) return false;
  return stderr.trimStart().startsWith(`No version is set for command ${command}\n`);
}

function noFile(error) {
  if (['ENOENT', 'ENOTDIR', 'EACCES'].includes(error.code)) return false;
  throw error;
}

async function isExecutable(file) {
  const entry = await access(file, constants.X_OK).then(() => stat(file), noFile);
  return Boolean(entry) && entry.isFile();
}

function searchPath(env) {
  const search = (env.PATH ?? '/usr/bin:/bin').split(delimiter);
  if (process.platform === 'darwin') search.push(process.arch === 'arm64' ? '/opt/homebrew/bin' : '/usr/local/bin');
  return search;
}

// The next client on PATH, when what PATH finds first is an asdf shim.
async function clientBehindShim(command, { cwd, env = process.env }) {
  if (process.platform === 'win32') return undefined;
  const shims = resolve(cwd, env.ASDF_DATA_DIR || join(homedir(), '.asdf'), 'shims');
  const found = [];
  for (const entry of searchPath(env)) {
    const directory = resolve(cwd, entry);
    if (await isExecutable(join(directory, command))) found.push({ entry, directory });
  }
  if (found[0]?.directory !== shims) return undefined;
  const next = found.find(({ entry, directory }) => isAbsolute(entry) && directory !== shims);
  return next && join(next.directory, command);
}

async function executeBehindShim(error, command, args, options) {
  const file = isUnresolvedShim(error, command) ? await clientBehindShim(command, options) : undefined;
  if (!file) throw error;
  return execute(file, args, options);
}

// Runs a command once: only a shim that ran nothing yields to the client behind it.
async function runNative(command, args, options) {
  try {
    return await execute(command, args, options);
  } catch (error) {
    return executeBehindShim(error, command, args, options);
  }
}

function outputText(result) {
  return typeof result === 'string' ? result : (result?.stdout ?? '');
}
function safeNativeText(value) {
  return typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').trim() : '';
}

function parseClaudePayload(stdout) {
  const lines = typeof stdout === 'string' ? stdout.trim().split(/\r?\n/) : [];
  try {
    const payload = JSON.parse(lines.at(-1) || '');
    return isRegistrationObject(payload) ? { lines, payload } : undefined;
  } catch {
    return undefined;
  }
}

function claudeApproval(operation, payload, lines) {
  if (!['install', 'update'].includes(operation) || !isRegistrationObject(payload.shownCommand)) return undefined;
  const digest = payload.shownCommand.sha256;
  const command = safeNativeText(payload.shownCommand.command) || safeNativeText(lines.slice(0, -1).join('\n'));
  return /^[a-f0-9]{64}$/i.test(digest ?? '') && command ? { digest, command } : undefined;
}

function claudeMutationResult(operation, stdout, stderr, succeeded) {
  const output = [safeNativeText(stderr), safeNativeText(stdout)].filter(Boolean).join('\n');
  const parsed = parseClaudePayload(stdout);
  if (!parsed) return { ok: false, message: output || 'Claude did not report a structured result.' };
  const { lines, payload } = parsed;
  const message = [safeNativeText(payload.message), safeNativeText(stderr)].filter(Boolean).join('\n') || output;
  const response = { ok: succeeded && payload.outcome === 'ok', message };
  if (!response.ok) {
    const approval = claudeApproval(operation, payload, lines);
    if (approval) response.approval = approval;
  }
  return response;
}

function sourceText(source) {
  if (typeof source === 'string') return source;
  if (source && typeof source === 'object') return source.repo ?? source.url ?? source.path ?? source.source;
  return undefined;
}

// Where a client takes a plugin from: its repository or package, then the directory and the revision in it.
function provenanceText(source) {
  if (!isRegistrationObject(source)) return sourceText(source) || undefined;
  const { url, repo, package: name, path, sha, ref } = source;
  return [url ?? repo ?? name ?? source.source, path, sha ?? ref].filter(Boolean).join(' · ') || undefined;
}

function isRegistrationObject(item) {
  return item !== null && typeof item === 'object' && !Array.isArray(item);
}

function registrationSource(item, client) {
  const value = client === 'claude' ? (item.repo ?? item.url ?? item.path ?? item.source) : item.source;
  return sourceText(value);
}

// Claude can read a manifest from another path, part of a repository or one commit. A contribution to the default
// branch would then not change what this registration installs.
function hasCustomSource(item, client) {
  if (client !== 'claude') return false;
  const customPath =
    item.path !== undefined && item.repo !== undefined && item.path !== '.claude-plugin/marketplace.json';
  return customPath || item.source === 'url' || Boolean(item.sparsePaths?.length) || Boolean(item.sha);
}

function registrationExtras(item, client) {
  const ref = client === 'claude' && typeof item.ref === 'string' ? item.ref : undefined;
  const builtIn = item.builtIn ?? item.isDefault;
  return {
    ...(ref ? { ref } : {}),
    ...(typeof builtIn === 'boolean' ? { builtIn } : {}),
    ...(hasCustomSource(item, client) ? { unsupportedContributionSource: true } : {}),
  };
}

function normalizeRegistration(item, client) {
  if (!isRegistrationObject(item)) throw new Error('Malformed native marketplace registration');
  const name = item.name;
  const source = registrationSource(item, client);
  if (typeof name !== 'string' || !name || typeof source !== 'string' || !source) {
    throw new Error('Malformed native marketplace registration');
  }
  const { ref, ...extras } = registrationExtras(item, client);
  return {
    registrationId: name,
    name,
    source: ref ? `${source} # ${ref}` : source,
    ...extras,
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
  const provenance = provenanceText(item.source) ?? market.source;
  return {
    client,
    id,
    marketplace: market.name,
    provenance,
    ...(isRegistrationObject(item.source) ? { reportsExternal: true } : {}),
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
function requiredPluginScope(value, client) {
  if (typeof value !== 'string' || !value) throw new Error(`Missing ${client} plugin scope`);
  return value;
}

function installedOmpPlugins(value) {
  const { npm, marketplace } = value;
  if (!Array.isArray(npm) || !Array.isArray(marketplace)) throw new Error('Malformed Oh My Pi plugin list');
  const npmPlugins = npm.map((item) => ({
    client: 'omp',
    id: item.name,
    version: item.version,
    enabled: item.enabled,
    provenance: provenanceText(item.source),
    installed: true,
    operations: ['update', 'enable', 'disable', 'uninstall'],
  }));
  const marketplacePlugins = marketplace.map((item) => {
    const id = item.id;
    if (typeof id !== 'string' || !/^[^@\s]+@[^@\s]+$/.test(id)) {
      throw new Error('Unrecognized Oh My Pi marketplace plugin ID');
    }
    const [entry] = Array.isArray(item.entries) ? item.entries : [];
    return {
      client: 'omp',
      id,
      marketplace: id.slice(id.indexOf('@') + 1),
      scope: requiredPluginScope(item.scope, 'Oh My Pi'),
      installed: true,
      version: entry?.version,
      enabled: typeof entry?.enabled === 'boolean' ? entry.enabled : entry ? true : undefined,
      status: item.shadowedBy === 'project' ? 'Shadowed by project' : undefined,
      operations: ['update', 'enable', 'disable', 'uninstall'],
    };
  });
  return [...npmPlugins, ...marketplacePlugins];
}

function installedCopilotPlugin(item) {
  const id = item.name;
  if (typeof id !== 'string' || !id) throw new Error('Malformed Copilot plugin identity');
  const marketplace = item.marketplace;
  return {
    client: 'copilot',
    id: marketplace ? `${id}@${marketplace}` : id,
    installed: true,
    marketplace,
    version: item.version,
    enabled: item.enabled,
    provenance: provenanceText(item.installedFrom) ?? provenanceText(item.source),
    operations: item.source === 'builtin' ? ['enable', 'disable'] : ['update', 'enable', 'disable', 'uninstall'],
  };
}

function claudePluginStatus(marketplace) {
  if (marketplace === 'synced') return 'Synced';
  if (marketplace === 'skills-dir') return 'Skills directory';
  return undefined;
}

function claudePluginOperations(item, marketplace, scope, status) {
  if (status === 'Synced') return item.requiredByOrganization === true ? [] : ['enable', 'disable'];
  if (!marketplace || ['synced', 'skills-dir', 'inline', 'builtin'].includes(marketplace)) return [];
  if (['user', 'project', 'local'].includes(scope)) return ['update', 'enable', 'disable', 'uninstall'];
  return scope === 'managed' ? ['update'] : [];
}

function installedClaudePlugin(item) {
  const id = item.id;
  if (typeof id !== 'string' || !id) throw new Error('Malformed Claude plugin identity');
  const marketplace = id.split('@')[1];
  const scope = requiredPluginScope(item.scope, 'Claude');
  const status = claudePluginStatus(marketplace);
  const errors = Array.isArray(item.errors) ? item.errors.filter((error) => typeof error === 'string') : [];
  return {
    client: 'claude',
    id,
    marketplace,
    scope,
    installed: true,
    enabled: item.enabled,
    version: item.folderVersion ?? item.version,
    provenance: item.readFromFolder,
    status: errors.length ? errors.join(' · ') : status,
    components:
      item.mcpServers && typeof item.mcpServers === 'object'
        ? ['MCP servers (reported by Claude; other components unknown)']
        : undefined,
    operations: claudePluginOperations(item, marketplace, scope, status),
  };
}

function installedPluginRecords(client, value) {
  if (client === 'omp') return installedOmpPlugins(value);
  if (!Array.isArray(value)) throw new Error(`Malformed ${client} plugin list`);
  return value.map((item) => (client === 'claude' ? installedClaudePlugin(item) : installedCopilotPlugin(item)));
}

function parseInstalledPlugins(text, client) {
  return installedPluginRecords(client, JSON.parse(text));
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

function marketplaceRepository(sourceRepository) {
  const repository = githubMarketplaceRepository(sourceRepository);
  if (!repository) throw new Error('Copilot Project activation requires a GitHub catalog repository.');
  return repository;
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
    if (!existing) {
      const declaration = { source: { source: 'github', repo: repository } };
      contents = editJsoncSetting(contents, ['extraKnownMarketplaces', market], declaration);
    }
    return editJsoncSetting(contents, ['enabledPlugins', id], true);
  }
  const enabled = propertyOf(enabledPlugins ?? { properties: [] }, id)?.child;
  if (enabled?.value !== true) throw new Error(`Copilot plugin ${id} is not declared in this project.`);
  return editJsoncSetting(contents, ['enabledPlugins', id], undefined);
}

async function readCopilotProject(id, sourceRepository, cwd) {
  validateCopilotPluginId(id);
  const repository = marketplaceRepository(sourceRepository);
  const market = id.slice(id.indexOf('@') + 1);
  const current = await readCopilotSettings(cwd);
  const root = parseJsonc(current.original);
  const marketplaces = propertyOf(root, 'extraKnownMarketplaces')?.child;
  const enabledPlugins = propertyOf(root, 'enabledPlugins')?.child;
  validateCopilotDeclarations(marketplaces, enabledPlugins);
  const existing = marketplaces ? propertyOf(marketplaces, market)?.child : undefined;
  const enabled = enabledPlugins ? propertyOf(enabledPlugins, id)?.child.value === true : false;
  return { repository, market, current, existing, enabledPlugins, enabled };
}

// What declaring a plugin in the project settings would change. Only reads.
async function reviewCopilotProject(id, sourceRepository, cwd) {
  const { repository, market, current, existing } = await readCopilotProject(id, sourceRepository, cwd);
  validateCopilotInstall(market, existing, repository);
  return { repository, projectSettings: current.path, addedMarketplace: existing ? undefined : market };
}

async function mutateCopilotProject(id, sourceRepository, install, cwd) {
  const project = await readCopilotProject(id, sourceRepository, cwd);
  const { repository, market, current, existing, enabledPlugins, enabled } = project;
  const contents = updateCopilotSettings(current.original, id, market, repository, existing, enabledPlugins, install);
  await writeCopilotSettings(cwd, current, contents);
  if (!install) return undefined;
  const message =
    existing && enabled
      ? 'Plugin is already declared in the Copilot repository settings.'
      : 'Plugin declared in the Copilot repository settings. Start a new Copilot session in this project to apply it.';
  return { ok: true, message };
}

function isOptionalClientWideScope(client, scope, operation) {
  return (
    scope === undefined &&
    ((client === 'copilot' && operation !== 'install') ||
      (client === 'claude' && ['enable', 'disable'].includes(operation)))
  );
}

function supportedPluginScopes(client, operation) {
  const scopes = {
    claude: ['project', 'user', 'local'],
    copilot: ['project', 'user'],
    omp: ['project', 'user'],
  }[client];
  return client === 'claude' && operation === 'update' ? [...scopes, 'managed'] : scopes;
}

function pluginScope(client, scope, operation) {
  if (isOptionalClientWideScope(client, scope, operation)) return;
  if (!supportedPluginScopes(client, operation)?.includes(scope)) {
    throw new Error(`Unsupported ${client} plugin scope: ${scope}`);
  }
}

function createClient({
  client,
  command,
  cwd,
  env,
  run,
  listArgs,
  listPluginArgs,
  browseArgs,
  parseOffers,
  addArgs,
  updateArgs,
  removeArgs,
  parse,
}) {
  async function invoke(args) {
    return run(command, args, { cwd, ...(env ? { env } : {}) });
  }

  async function listMarketplaces() {
    const text = outputText(await invoke(listArgs));
    return parse(text);
  }
  async function listPlugins() {
    return parseInstalledPlugins(outputText(await invoke(listPluginArgs)), client);
  }

  async function listProjectPluginDeclarations() {
    if (client !== 'copilot') return undefined;
    const root = parseJsonc((await readCopilotSettings(cwd)).original);
    const declarations = propertyOf(root, 'enabledPlugins')?.child;
    return declarations?.properties?.flatMap(({ key, child }) => (child?.value === true ? [key] : [])) ?? [];
  }

  async function browseOffers(name) {
    const matches = (await listMarketplaces()).filter((registration) => registration.name === name);
    if (matches.length !== 1) throw new Error('Choose a unique registered marketplace');
    const market = { client, ...matches[0] };
    const text = outputText(await invoke(browseArgs(name)));
    return parseOffers(text, market);
  }

  // Each Claude command is asked once per session which options it has.
  const claudeOptions = new Map();
  function readClaudeOptions(words) {
    const key = words.join(' ');
    if (!claudeOptions.has(key)) {
      const help = invoke([...words, '--help']).then(outputText);
      claudeOptions.set(key, help);
      help.catch(() => claudeOptions.delete(key));
    }
    return claudeOptions.get(key);
  }

  // Without a structured result, a refusal or a needed approval would look like a success.
  async function requireClaudeOptions(args) {
    const help = await readClaudeOptions(args.slice(0, args[0] === 'marketplace' ? 2 : 1));
    if (!help.includes('--json') || (args.includes('--scope') && !help.includes('--scope')))
      throw new Error('This Claude Code version does not expose the required structured result or scope.');
  }

  // The arguments that run an operation on a name in a scope.
  function operationArgs(operation, name, scope) {
    if (operation === 'marketplace-add') return addArgs(name);
    if (operation === 'marketplace-update') return updateArgs(name);
    if (operation === 'marketplace-remove') return removeArgs(name);
    return nativeMutationArgs(operation, name, scope);
  }

  async function mutateMarketplace(args) {
    if (client !== 'claude') return invoke(args);
    const result = await invokeClaudeMutation(args.slice(0, 2).join('-'), args);
    if (!result.ok) throw new Error(result.message || 'Native marketplace operation failed.');
    return result;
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

  function nativeScopeArgs(client, scope) {
    if (client === 'claude') return scope ? ['--scope', scope, '--json'] : ['--json'];
    return client === 'omp' && scope ? ['--scope', scope] : [];
  }

  function nativeApprovalArgs(client, operation, approval) {
    if (approval === undefined) return [];
    const eligible = client === 'claude' && ['install', 'update'].includes(operation);
    if (!eligible || !/^[a-f0-9]{64}$/i.test(approval)) {
      throw new Error('Claude command approval must be an exact native SHA-256 digest.');
    }
    return ['--accept-command', approval];
  }
  function nativeMutationArgs(operation, id, scope, approval) {
    const verb = client === 'omp' && operation === 'update' ? 'upgrade' : operation;
    const args = [verb, id];
    args.push(...nativeScopeArgs(client, scope));
    args.push(...nativeApprovalArgs(client, operation, approval));
    return args;
  }

  function claudeFailureResult(operation, error) {
    if (typeof error.code !== 'number') throw error;
    return claudeMutationResult(operation, error.stdout ?? '', error.stderr ?? '', false);
  }

  async function invokeClaudeMutation(operation, args) {
    await requireClaudeOptions(args);
    try {
      const result = await invoke(args);
      return claudeMutationResult(operation, outputText(result), result?.stderr ?? '', true);
    } catch (error) {
      return claudeFailureResult(operation, error);
    }
  }

  async function mutatePlugin(operation, id, scope, sourceRepository, approval) {
    validatePluginId(id);
    pluginScope(client, scope, operation);
    const projectMutation = copilotProjectMutation(operation, id, scope, sourceRepository);
    if (projectMutation) return projectMutation;
    const args = nativeMutationArgs(operation, id, scope, approval);
    return client === 'claude' ? invokeClaudeMutation(operation, args) : invoke(args);
  }

  async function mutateRegistration(registrationId, argsFor) {
    const registration = resolveRegistration(await listMarketplaces(), registrationId);
    return mutateMarketplace(argsFor(registration.name));
  }

  return {
    // Refuses an operation that this version of the client cannot run safely, before it is confirmed.
    async requireSupport(operation, scope) {
      if (client === 'claude') await requireClaudeOptions(operationArgs(operation, 'name', scope));
    },
    listMarketplaces,
    listPlugins,
    listProjectPluginDeclarations,
    browseOffers,
    reviewProjectPlugin: (id, sourceRepository) => reviewCopilotProject(id, sourceRepository, cwd),
    register(source) {
      const value = sourceText(source);
      if (typeof value !== 'string' || !value) {
        return Promise.reject(new TypeError('Marketplace source must be a non-empty string'));
      }
      return mutateMarketplace(addArgs(value));
    },
    refresh(registrationId) {
      return mutateRegistration(registrationId, updateArgs);
    },
    remove(registrationId) {
      return mutateRegistration(registrationId, removeArgs);
    },
    installPlugin(id, scope, sourceRepository, approval) {
      return mutatePlugin('install', id, scope, sourceRepository, approval);
    },
    updatePlugin(id, scope, sourceRepository, approval) {
      return mutatePlugin('update', id, scope, sourceRepository, approval);
    },
    enablePlugin(id, scope) {
      return mutatePlugin('enable', id, scope);
    },
    disablePlugin(id, scope) {
      return mutatePlugin('disable', id, scope);
    },
    removePlugin(id, scope, sourceRepository, approval) {
      return mutatePlugin('uninstall', id, scope, sourceRepository, approval);
    },
  };
}

export function createNativeMarketplaceClients({
  cwd = process.cwd(),
  env,
  signal,
  timeout = 45_000,
  run = (command, args, options) => runNative(command, args, { ...options, timeout }),
} = {}) {
  // The only way to a client. Outside `plugin`, the same words act on the client itself: `claude install` and
  // `claude update` replace Claude Code. The commands below therefore never name it.
  const invoke = (command, args, options) =>
    run(command, ['plugin', ...args], signal ? { ...options, signal } : options);
  return {
    claude: createClient({
      client: 'claude',
      command: 'claude',
      cwd,
      env,
      run: invoke,
      listArgs: ['marketplace', 'list', '--json'],
      listPluginArgs: ['list', '--json'],
      addArgs: (source) => ['marketplace', 'add', source, '--scope', 'user', '--json'],
      updateArgs: (name) => ['marketplace', 'update', name, '--json'],
      removeArgs: (name) => ['marketplace', 'remove', name, '--scope', 'user', '--json'],
      parse: (text) => parseJsonMarketplaces(text, 'claude'),
      browseArgs: () => ['list', '--available', '--json'],
      parseOffers: parseJsonOffers,
    }),
    copilot: createClient({
      client: 'copilot',
      command: 'copilot',
      cwd,
      env,
      run: invoke,
      listArgs: ['marketplace', 'list', '--json'],
      listPluginArgs: ['list', '--json'],
      addArgs: (source) => ['marketplace', 'add', source],
      updateArgs: (name) => ['marketplace', 'update', name],
      removeArgs: (name) => ['marketplace', 'remove', name],
      parse: (text) => parseJsonMarketplaces(text, 'copilot'),
      browseArgs: (name) => ['marketplace', 'browse', name, '--json'],
      parseOffers: parseJsonOffers,
    }),
    omp: createClient({
      client: 'omp',
      command: 'omp',
      cwd,
      env,
      run: invoke,
      listArgs: ['marketplace', 'list'],
      listPluginArgs: ['list', '--json'],
      addArgs: (source) => ['marketplace', 'add', source],
      updateArgs: (name) => ['marketplace', 'update', name],
      removeArgs: (name) => ['marketplace', 'remove', name],
      parse: parseOmpMarketplaces,
      browseArgs: (name) => ['discover', name],
      parseOffers: parseOmpOffers,
    }),
  };
}
