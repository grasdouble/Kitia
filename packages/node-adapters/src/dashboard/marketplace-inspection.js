import { execFile, execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { createSourceInspection } from '../source-inspection/index.js';

const run = promisify(execFile);
const manifestByteLimit = 2 * 1024 * 1024;
const manifests = {
  claude: ['.claude-plugin/marketplace.json'],
  copilot: [
    'marketplace.json',
    '.plugin/marketplace.json',
    '.github/plugin/marketplace.json',
    '.claude-plugin/marketplace.json',
  ],
  omp: ['.omp-plugin/marketplace.json', '.claude-plugin/marketplace.json'],
};
const clients = new Set(Object.keys(manifests));
const identifier = /^[a-z\d][a-z\d._-]{0,63}$/i;
const packagePathPattern = /^[^\\\x00-\x1f\x7f-\x9f:]+(?:\/[^\\\x00-\x1f\x7f-\x9f:]+)*$/;
const commitPattern = /^[a-f\d]{40}$/i;

function record(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : undefined;
}

function safeText(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function safePackagePath(value) {
  if (typeof value !== 'string' || value.length > 4096) return false;
  if (value === '.') return true;
  return (
    packagePathPattern.test(value) &&
    value
      .split('/')
      .every((part) => part && part !== '.' && part !== '..' && !/[. ]$/.test(part) && !/^(?:\.git|git~1)$/i.test(part))
  );
}

function unavailable(offer, reason, ref) {
  return {
    offer,
    ...(ref ? { ref } : {}),
    files: [],
    audit: { complete: false, findings: [{ code: 'unverifiable-source', reason }] },
    issues: [{ market: offer.market, message: reason }],
  };
}

function gitOptions(cwd, env, maxBuffer = 1024 * 1024) {
  return { cwd, env, maxBuffer, timeout: 15_000, encoding: 'utf8' };
}

function parseManifest(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function snapshotManifest(git, options, ref, prefix, file) {
  const output = git(['--literal-pathspecs', 'ls-tree', '--full-tree', '-l', '-z', ref, '--', `${prefix}${file}`]);
  if (!output) return undefined;
  const match = /^100(?:644|755) blob ([a-f\d]{40}) +(\d+)\t/.exec(output);
  if (!match || Number(match[2]) > manifestByteLimit) return null;
  const text = execFileSync('git', ['cat-file', 'blob', match[1]], { ...options, maxBuffer: manifestByteLimit });
  return parseManifest(text);
}

// The identifier of the directory in Git, which is the same for the same files.
function snapshotTree(git, ref, prefix, file) {
  const directory = file === '.' ? prefix.slice(0, -1) : `${prefix}${file}`;
  const object = directory ? `${ref}:${directory}` : `${ref}^{tree}`;
  try {
    if (git(['cat-file', '-t', object]).trim() !== 'tree') return undefined;
    return git(['rev-parse', '--verify', '--end-of-options', object]).trim();
  } catch {
    return undefined;
  }
}

function snapshot(directory, env, source, revision, prefix = '') {
  const options = gitOptions(directory, env);
  const git = (args) => execFileSync('git', args, options);
  const ref = git(['rev-parse', '--verify', `${revision}^{commit}`]).trim();
  const manifestCache = new Map();
  const treeCache = new Map();
  const manifest = (file) => {
    if (!manifestCache.has(file)) manifestCache.set(file, snapshotManifest(git, options, ref, prefix, file));
    return manifestCache.get(file);
  };
  const tree = (file) => {
    if (!treeCache.has(file)) treeCache.set(file, snapshotTree(git, ref, prefix, file));
    return treeCache.get(file);
  };
  return { directory, env, source, ref, prefix, manifest, tree };
}

async function inspectionEnvironment(env, temporary) {
  const globalConfig = path.join(temporary, 'empty.gitconfig');
  await writeFile(globalConfig, '');
  return {
    ...env,
    GIT_NO_REPLACE_OBJECTS: '1',
    GIT_NO_LAZY_FETCH: '1',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: globalConfig,
    GIT_TERMINAL_PROMPT: '0',
  };
}

async function fetchGitObjects(directory, env, repository, ref) {
  await mkdir(directory, { recursive: true });
  const options = { ...gitOptions(directory, env), timeout: 45_000 };
  await run('git', ['init', '--bare', '--quiet', '--template='], options);
  await run(
    'git',
    [
      '-c',
      'credential.helper=!gh auth git-credential',
      '-c',
      'http.followRedirects=false',
      'fetch',
      '--quiet',
      '--depth=1',
      '--no-tags',
      '--no-recurse-submodules',
      '--',
      `https://github.com/${repository}.git`,
      ref,
    ],
    options,
  );
}

async function fetchRepository(directory, env, repository, ref, exact = false) {
  const isolated = { ...env, GIT_ALLOW_PROTOCOL: 'https' };
  try {
    await fetchGitObjects(directory, isolated, repository, ref);
    const result = snapshot(directory, isolated, `github.com/${repository}`, 'FETCH_HEAD');
    if (exact && result.ref !== ref.toLowerCase()) throw new Error('Fetched package commit did not match its pin');
    return result;
  } catch {
    throw new Error(`Cannot verify the declared package commit ${ref} in github.com/${repository}.`);
  }
}

function isGitHubOrigin(url) {
  return url.origin === 'https://github.com' && !url.username && !url.password && !url.search && !url.hash;
}

function repositoryFromUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  const parts = url.pathname.split('/').filter(Boolean);
  if (isGitHubOrigin(url) && parts.length === 2) return parts.join('/').replace(/\.git$/i, '');
}

function githubRepository(source) {
  const tagged = /^(?:GitHub:\s+|URL:\s+)(.+)$/i.exec(source);
  const value = tagged?.[1] ?? source;
  const repository = /^https:\/\//i.test(value) ? repositoryFromUrl(value) : value.replace(/\.git$/i, '');
  return /^[\w.-]+\/[\w.-]+$/.test(repository ?? '') ? repository : undefined;
}

function registrationParts(source) {
  const [raw, ref, ...extra] = source.split(' # ');
  const local = /^Local:\s+/i.test(raw) || path.isAbsolute(raw);
  const value = raw.replace(/^Local:\s+/i, '');
  return { value, local, repository: local ? undefined : githubRepository(value), ref, extra };
}

function validExternalShape(declaration) {
  return (
    ['url', 'git-subdir'].includes(declaration.source) &&
    typeof declaration.url === 'string' &&
    /^https:\/\/github\.com\//i.test(declaration.url) &&
    commitPattern.test(declaration.sha ?? '')
  );
}

function externalPath(declaration) {
  const { source, path } = declaration;
  if (source === 'url') return path === undefined || path === '.' ? '.' : undefined;
  if (path !== '.' && safePackagePath(path)) return path;
}

function externalPackage(value) {
  const declaration = record(value);
  if (!declaration || !validExternalShape(declaration)) return undefined;
  const repository = githubRepository(declaration.url);
  const path = externalPath(declaration);
  if (repository && path) return { repository, sha: declaration.sha.toLowerCase(), path };
}

function normalizedPluginRoot(value) {
  if (value == null) return '';
  if (typeof value !== 'string') return undefined;
  const root = value.replace(/^\.\//, '').replace(/\/$/, '');
  return root && !safePackagePath(root) ? undefined : root;
}

function sourceRelativePath(source) {
  if (typeof source !== 'string') return undefined;
  if (source === '.' || source === './') return '.';
  const relative = source.replace(/^\.\//, '').replace(/\/$/, '');
  return safePackagePath(relative) && relative !== '.' ? relative : undefined;
}

function relativePackagePath(source, client, pluginRoot) {
  const relative = sourceRelativePath(source);
  if (relative === '.') return '.';
  if (!relative) return undefined;
  const root = normalizedPluginRoot(pluginRoot);
  if (root === undefined) return undefined;
  return pathForClient(client, source, relative, root);
}

function pathForClient(client, source, relative, root) {
  if (source.startsWith('./')) return relative;
  const rooted = root && root !== '.' ? `${root}/${relative}` : undefined;
  if (client === 'copilot') return rooted ? undefined : relative;
  if (!relative.includes('/')) return rooted;
}

function validMarketplaceManifest(value) {
  const declaration = record(value);
  return Boolean(
    identifier.test(declaration?.name ?? '') &&
    safeText(record(declaration.owner)?.name) &&
    Array.isArray(declaration.plugins),
  );
}

function matchingManifestEntry(plugins, plugin) {
  const name = plugin.id.slice(0, plugin.id.lastIndexOf('@'));
  if (!identifier.test(name)) return undefined;
  const matches = plugins.map(record).filter((entry) => safeText(entry?.name)?.toLowerCase() === name.toLowerCase());
  return matches.length === 1 && matches[0].name === name ? matches[0] : undefined;
}

function declarationFromManifest(marketplace, market, plugin, file, value) {
  if (!validMarketplaceManifest(value))
    return { reason: 'The registered marketplace manifest is invalid or unsupported.' };
  if (value.name !== market.name)
    return { reason: 'The registered marketplace manifest identity does not match the live registration.' };
  const entry = matchingManifestEntry(value.plugins, plugin);
  if (!entry) return { reason: 'The registered marketplace does not declare this offer unambiguously.' };
  const externalSource = typeof entry.source === 'string' ? undefined : entry.source;
  const relative = relativePackagePath(entry.source, market.client, record(value.metadata)?.pluginRoot);
  const sourcePath = relative && marketplace.tree(relative) ? relative : undefined;
  return { file, externalSource, sourcePath };
}

function declarationFor(marketplace, market, plugin, manifestFile) {
  for (const file of manifestFile ? [manifestFile] : manifests[market.client]) {
    const value = marketplace.manifest(file);
    if (value === undefined) continue;
    return declarationFromManifest(marketplace, market, plugin, file, value);
  }
  return { reason: 'The registered marketplace has no supported manifest for this client.' };
}

function withinProject(project, requested, resolved) {
  const relative = path.relative(project, resolved);
  return (
    resolved === requested && !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`)
  );
}

function localManifestFile(source, client) {
  const portable = source.split(path.sep).join('/');
  return manifests[client].find((file) => portable.endsWith(`/${file}`));
}

async function localSourceRoot(cwd, source, client) {
  const project = await realpath(cwd);
  const requested = path.resolve(project, source);
  const resolved = await realpath(requested);
  if (!withinProject(project, requested, resolved))
    throw new Error('Preview requires a committed local marketplace inside the current project.');
  const kind = await stat(resolved);
  if (kind.isDirectory()) return { root: resolved };
  if (!kind.isFile()) throw new Error('Preview requires a committed local marketplace directory.');
  const manifestFile = localManifestFile(resolved, client);
  if (!manifestFile) throw new Error('The local marketplace source is not a supported manifest.');
  return { root: resolved.slice(0, -manifestFile.length), manifestFile };
}

async function localMarketplace(cwd, source, client, env) {
  const { root, manifestFile } = await localSourceRoot(cwd, source, client);
  const options = { ...env, GIT_ALLOW_PROTOCOL: '' };
  const result = await run('git', ['rev-parse', '--show-toplevel', '--show-prefix'], gitOptions(root, options));
  const [repositoryRoot, prefix] = result.stdout.split(/\r?\n/, 2);
  if (path.resolve(repositoryRoot, prefix) !== path.resolve(root)) {
    throw new Error('Preview requires a committed local marketplace inside the current project.');
  }
  return { snapshot: snapshot(repositoryRoot, options, root, 'HEAD', prefix), manifestFile };
}

function validMarket(market) {
  return (
    clients.has(market.client) &&
    typeof market.name === 'string' &&
    typeof market.registrationId === 'string' &&
    typeof market.source === 'string'
  );
}

function validOfferShape(market, plugin) {
  if (!validMarket(market) || typeof plugin.id !== 'string') return false;
  const separator = plugin.id.lastIndexOf('@');
  const name = plugin.id.slice(0, separator);
  return (
    plugin.client === market.client &&
    plugin.marketplace === market.name &&
    plugin.installed !== true &&
    separator > 0 &&
    plugin.id.slice(separator + 1) === market.name &&
    identifier.test(name)
  );
}

function verifyOfferShape(offer) {
  const market = record(offer?.market);
  const plugin = record(offer?.plugin);
  if (!market || !plugin || !validOfferShape(market, plugin)) {
    throw new Error('Select an available offer from the exact registered marketplace.');
  }
  return { market, plugin };
}

function clientFor(marketplaceClients, client) {
  return marketplaceClients instanceof Map ? marketplaceClients.get(client) : marketplaceClients[client];
}

function registrationMatches(entry, market) {
  return entry.registrationId === market.registrationId && entry.name === market.name && entry.source === market.source;
}

function matchingLiveOffer(entry, market, plugin) {
  return (
    entry.market.client === market.client &&
    entry.market.registrationId === market.registrationId &&
    entry.market.name === market.name &&
    entry.market.source === market.source &&
    entry.plugin.client === plugin.client &&
    entry.plugin.marketplace === plugin.marketplace &&
    entry.plugin.id === plugin.id &&
    entry.plugin.installed !== true
  );
}

async function verifyLiveOffer(offer, marketplaceClients) {
  const selected = verifyOfferShape(offer);
  const client = clientFor(marketplaceClients, selected.market.client);
  if (!client) throw new Error(`Native marketplace client unavailable: ${selected.market.client}`);
  const registrations = (await client.listMarketplaces()).filter((entry) =>
    registrationMatches(entry, selected.market),
  );
  if (registrations.length !== 1)
    throw new Error('The marketplace registration changed or is ambiguous; browse it again.');
  const current = registrations[0];
  const offers = await client.browseOffers(current.name);
  const matches = offers.filter((entry) => matchingLiveOffer(entry, selected.market, selected.plugin));
  if (matches.length !== 1) throw new Error('The marketplace offer changed or is ambiguous; browse it again.');
  return matches[0];
}

function externalDeclarationPath(declaration) {
  const external = externalPackage(declaration.externalSource);
  return external
    ? { external }
    : {
        reason:
          'External package preview requires a GitHub HTTPS url or git-subdir source with a full commit SHA and a valid package path.',
      };
}

function repositoryDeclarationPath(declaration, live) {
  if (live.plugin.reportsExternal) {
    return {
      reason: 'The native client reports an external package source, but the verified marketplace manifest does not.',
    };
  }
  return declaration.sourcePath
    ? { sourcePath: declaration.sourcePath }
    : { reason: 'The registered marketplace does not declare this offer as a verified repository-relative package.' };
}

function sourcePathFromDeclaration(declaration, live) {
  return declaration.externalSource !== undefined
    ? externalDeclarationPath(declaration)
    : repositoryDeclarationPath(declaration, live);
}

async function inspectResolvedPackage(repository, packagePath, live) {
  const pathInRepository = path.posix.join(repository.prefix ?? '.', packagePath);
  const inspection = await createSourceInspection({ repositoryRoot: repository.directory }).inspect(
    { kind: 'plugin', packagePath: pathInRepository },
    repository.ref,
  );
  return {
    offer: live,
    ref: inspection.ref ?? repository.ref,
    files: inspection.files,
    audit: inspection.audit,
    root: `${repository.source}/${packagePath}@${repository.ref}`,
    packagePath: pathInRepository,
    issues: [],
  };
}

function supportedRegistration(registration) {
  return (
    registration.extra.length === 0 &&
    (registration.ref === undefined || /^[a-z\d][a-z\d._/-]*$/i.test(registration.ref)) &&
    (registration.local || Boolean(registration.repository))
  );
}

async function openMarketplace(registration, market, cwd, env, temporary, fetchRemote) {
  if (!registration.local) {
    return fetchRemote(
      path.join(temporary, 'marketplace.git'),
      env,
      registration.repository,
      registration.ref || 'HEAD',
    );
  }
  if (registration.ref) throw new Error('Local marketplace registrations with a moving ref cannot be verified.');
  const local = await localMarketplace(cwd, registration.value, market.client, env);
  return local;
}

// The committed package that the marketplace declares for an offer: `{ repository, packagePath, manifest }`, or the
// `reason` why there is none.
async function resolvePackage(marketplace, manifestFile, live, packages) {
  const declaration = declarationFor(marketplace, live.market, live.plugin, manifestFile);
  if (declaration.reason) return { reason: declaration.reason, ref: marketplace.ref };
  const source = sourcePathFromDeclaration(declaration, live);
  if (source.reason) return { reason: source.reason, ref: marketplace.ref };
  const manifest = declaration.file;
  if (!source.external) return { repository: marketplace, packagePath: source.sourcePath, manifest };
  return { ...(await externalPackageOf(source.external, marketplace, packages)), manifest };
}

async function externalPackageOf(external, marketplace, { temporary, fetched, fetchRemote }) {
  const key = `${external.repository.toLowerCase()}@${external.sha}`;
  let pending = fetched.get(key);
  if (!pending) {
    const directory = path.join(temporary, `package-${fetched.size}`);
    pending = fetchRemote(directory, marketplace.env, external.repository, external.sha, true);
    fetched.set(key, pending);
  }
  let repository;
  try {
    repository = await pending;
  } catch (error) {
    return { reason: error.message, ref: marketplace.ref };
  }
  if (!repository.tree(external.path)) {
    return {
      reason: `The declared package path ${external.path} is not a committed directory in ${repository.source}@${repository.ref}.`,
      ref: repository.ref,
    };
  }
  return { repository, packagePath: external.path, external: repository.source };
}

const unsupportedMarketplace =
  'Preview requires a supported GitHub marketplace or a committed local marketplace inside the current project.';

// Opens the marketplace of a registration for `use`, and removes what was fetched afterwards.
async function withMarketplace(registration, market, { cwd, env, fetchRemote }, use) {
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'kitia-marketplace-preview-'));
  const packages = { temporary, fetched: new Map(), fetchRemote };
  try {
    const isolated = await inspectionEnvironment(env, temporary);
    const opened = await openMarketplace(registration, market, cwd, isolated, temporary, fetchRemote);
    return await use(opened.snapshot ?? opened, opened.manifestFile, packages);
  } finally {
    await Promise.allSettled(packages.fetched.values());
    await rm(temporary, { recursive: true, force: true });
  }
}

export async function inspectNativeMarketplaceOffer(
  offer,
  { cwd, env = process.env, marketplaceClients, fetchRepository: fetchRemote = fetchRepository },
) {
  const live = await verifyLiveOffer(offer, marketplaceClients);
  const registration = registrationParts(live.market.source);
  if (!supportedRegistration(registration)) return unavailable(live, unsupportedMarketplace);
  const inspect = async (marketplace, manifestFile, packages) => {
    const { reason, ref, repository, packagePath } = await resolvePackage(marketplace, manifestFile, live, packages);
    return reason ? unavailable(live, reason, ref) : inspectResolvedPackage(repository, packagePath, live);
  };
  return withMarketplace(registration, live.market, { cwd, env, fetchRemote }, inspect);
}

async function verifyLiveOffers(offers, marketplaceClients) {
  const results = await Promise.allSettled(offers.map((offer) => verifyLiveOffer(offer, marketplaceClients)));
  return {
    verified: results.flatMap(({ status, value }) => (status === 'fulfilled' ? [value] : [])),
    issues: results.flatMap(({ status, reason }, index) =>
      status === 'rejected' ? [{ market: offers[index].market, message: reason.message }] : [],
    ),
  };
}

// The offers of one plugin come from one marketplace, which every client can name in its own way.
function sharedRegistration(offers) {
  const [first, ...others] = offers.map(({ market }) => registrationParts(market.source));
  const place = ({ value, repository, ref }) => JSON.stringify([repository?.toLowerCase() ?? value, ref]);
  const shared = others.every((registration) => place(registration) === place(first));
  const customized = first.repository && offers.some(({ market }) => market.unsupportedContributionSource);
  if (!shared || customized || !supportedRegistration(first)) throw new Error(unsupportedMarketplace);
  return first;
}

// The marketplace itself has no pinned commit to name when it cannot be fetched.
function namingMarketplace(fetchRemote) {
  return (directory, env, repository, ref, exact) =>
    fetchRemote(directory, env, repository, ref, exact).catch((error) => {
      throw exact ? error : new Error('Cannot fetch the registered GitHub marketplace source for static inspection.');
    });
}

async function resolvePackages(marketplace, manifestFile, offers, packages) {
  const resolved = await Promise.all(
    offers.map(async (live) => ({ live, ...(await resolvePackage(marketplace, manifestFile, live, packages)) })),
  );
  const variants = new Map();
  for (const { live, reason, repository, packagePath, manifest, external } of resolved) {
    if (reason) continue;
    // Two repositories stay apart, also when their files are the same.
    const key = `${repository.source}@${repository.ref}:${repository.tree(packagePath)}`;
    const variant = variants.get(key) ?? { repository, packagePath, offers: [] };
    variant.offers.push({ ...live, path: packagePath, manifest, repository: external });
    variants.set(key, variant);
  }
  return {
    variants: [...variants.values()],
    issues: resolved.flatMap(({ live, reason }) => (reason ? [{ market: live.market, message: reason }] : [])),
  };
}

const pinOf = (marketplace, [{ path, manifest }]) => ({ ref: marketplace.ref, path, manifest });

function requirePin(expected, marketplace, variants) {
  const pin = variants.length ? pinOf(marketplace, variants[0].offers) : { ref: marketplace.ref };
  if (expected && ['ref', 'path', 'manifest'].some((part) => pin[part] !== expected[part]))
    throw new Error('The verified package source changed. Reopen Preview / audit to choose again.');
}

// Inspects the package of the same plugin offered to several clients. One package gives its `inspection`; several give
// the `variants` to choose from, each with the `pin` that inspects it alone. The offers that cannot be verified are in
// `issues`.
export async function inspectNativeMarketplaceOffers(
  offers,
  { cwd, env = process.env, marketplaceClients, pin, fetchRepository: fetchRemote = fetchRepository },
) {
  const { verified, issues } = await verifyLiveOffers(offers, marketplaceClients);
  if (!verified.length) return { variants: [], issues };
  const registration = sharedRegistration(verified);
  const inspect = async (marketplace, manifestFile, packages) => {
    const resolved = await resolvePackages(marketplace, manifestFile, verified, packages);
    const { variants } = resolved;
    requirePin(pin, marketplace, variants);
    const found = { issues: [...issues, ...resolved.issues] };
    if (variants.length !== 1)
      return {
        ...found,
        variants: variants.map((variant) => ({ offers: variant.offers, pin: pinOf(marketplace, variant.offers) })),
      };
    const [{ repository, packagePath, offers: offered }] = variants;
    const [offer] = offered;
    return { ...found, offer, inspection: await inspectResolvedPackage(repository, packagePath, offer) };
  };
  const fetching = { cwd, env, fetchRemote: namingMarketplace(fetchRemote) };
  return withMarketplace(registration, verified[0].market, fetching, inspect);
}
