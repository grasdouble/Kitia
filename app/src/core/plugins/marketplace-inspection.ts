import { execFile, execFileSync } from 'node:child_process';
import { mkdtemp, realpath, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { contributionGitEnvironment } from '../catalogs/contribution-github.js';
import { CatalogError } from '../resources/model.js';
import {
  discoverPluginsFromManifests,
  isPackagePath,
  marketplaceManifestByteLimit,
  marketplaceManifests,
} from './catalog.js';
import { inspectPluginTree } from './inspection.js';
import type { NativeMarketplace, NativePlugin } from './model.js';
import { githubMarketplaceRepository } from './repository.js';

const exec = promisify(execFile);

type Offer = { market: NativeMarketplace; plugin: NativePlugin; reportsExternal: boolean };
type ResolvedOffer = Pick<Offer, 'market' | 'plugin'> & { manifest: string; path: string; repository?: string };
type Variant = { ref: string; offers: ResolvedOffer[] };
type Issue = { market: NativeMarketplace; message: string };
type Pin = { path: string; ref: string; manifest: string };
type GitTree = ReturnType<typeof gitTree>;

function gitOptions(cwd: string, env: NodeJS.ProcessEnv, maxBuffer = 1024 * 1024) {
  return { cwd, env, maxBuffer, timeout: 15_000, encoding: 'utf8' as const };
}

function gitTree(directory: string, env: NodeJS.ProcessEnv, source: string, revision: string, prefix = '') {
  const options = gitOptions(directory, env);
  const git = (args: string[]) => execFileSync('git', args, options);
  const ref = git(['rev-parse', '--verify', `${revision}^{commit}`]).trim();
  let manifests: Map<string, unknown> | undefined;
  const trees = new Map<string, string | undefined>();

  function readManifest(file: string) {
    const row = git(['--literal-pathspecs', 'ls-tree', '--full-tree', '-l', '-z', ref, '--', `${prefix}${file}`]);
    if (!row) return undefined;
    const blob = /^100(?:644|755) blob ([a-f0-9]{40}) +(\d+)\t/.exec(row);
    if (!blob || Number(blob[2]) > marketplaceManifestByteLimit) return null;
    try {
      return JSON.parse(
        execFileSync('git', ['cat-file', 'blob', blob[1]], { ...options, maxBuffer: marketplaceManifestByteLimit }),
      ) as unknown;
    } catch (error) {
      if (error instanceof SyntaxError) return null;
      throw error;
    }
  }
  return {
    directory,
    env,
    source,
    ref,
    prefix,
    manifest(file: string) {
      manifests ??= new Map();
      if (!manifests.has(file)) manifests.set(file, readManifest(file));
      return manifests.get(file);
    },
    tree(file: string) {
      if (!trees.has(file)) {
        const pin = file === '.' ? `${ref}:${prefix.slice(0, -1)}` : `${ref}:${prefix}${file}`;
        const result = execFileSync('git', ['cat-file', '--batch-check=%(objecttype) %(objectname)'], {
          ...options,
          input: `${pin}\n`,
        });
        trees.set(file, /^tree ([a-f0-9]{40})\r?\n$/.exec(result)?.[1]);
      }
      return trees.get(file);
    },
  };
}

async function fetchRepository(
  directory: string,
  env: NodeJS.ProcessEnv,
  repository: string,
  ref: string,
  exact = false,
) {
  const remoteEnv = { ...env, GIT_ALLOW_PROTOCOL: 'https' };
  const options = { ...gitOptions(directory, remoteEnv), timeout: 45_000 };
  try {
    await exec('git', ['init', '--bare', '--quiet', '--template='], options);
    await exec(
      'git',
      [
        '-c',
        'credential.helper=!gh auth git-credential',
        ...(exact ? ['-c', 'http.followRedirects=false'] : []),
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
    const snapshot = gitTree(directory, remoteEnv, `github.com/${repository}`, 'FETCH_HEAD');
    if (exact && snapshot.ref !== ref) throw new Error('Unexpected fetched commit');
    return snapshot;
  } catch {
    throw new CatalogError(
      exact
        ? `Cannot verify the declared package commit ${ref} in github.com/${repository}.`
        : 'Cannot fetch the registered GitHub marketplace source for static inspection.',
      'CATALOG_UNAVAILABLE',
    );
  }
}

function externalPackage(value: unknown) {
  if (!value || typeof value !== 'object') return;
  const { source, url, sha, path } = value as Record<string, unknown>;
  if (
    typeof url !== 'string' ||
    !/^https:\/\/github\.com\//i.test(url) ||
    typeof sha !== 'string' ||
    sha.length !== 40 ||
    !/^[a-f0-9]{40}$/i.test(sha)
  )
    return;
  const repository = githubMarketplaceRepository(url);
  if (!repository) return;
  if (source === 'url' && path === undefined) return { repository, sha: sha.toLowerCase(), path: '.' };
  if (source === 'git-subdir' && isPackagePath(path) && path !== '.')
    return { repository, sha: sha.toLowerCase(), path };
}

async function inspectMarketplace(
  marketplace: GitTree,
  offers: readonly Offer[],
  fetchPackage: (repository: string, sha: string) => Promise<GitTree>,
  expected?: Pin,
  manifestFile?: string,
) {
  const stale = () =>
    new CatalogError('The verified package source changed. Reopen Preview / audit to choose again.', 'STALE_SOURCE');
  if (expected && marketplace.ref !== expected.ref) throw stale();
  const variants = new Map<string, Variant & { snapshot: GitTree }>();
  const issues: Issue[] = [];
  // Resolve all declarations against the same marketplace commit before grouping package trees.
  const resolutions = await Promise.all(
    offers.map(async ({ market, plugin, reportsExternal }) => {
      let manifest = '';
      const explicit =
        manifestFile && marketplaceManifests[market.client].includes(manifestFile) ? manifestFile : undefined;
      const [entry] =
        manifestFile && !explicit
          ? []
          : discoverPluginsFromManifests(
              (file) => {
                const value = marketplace.manifest(file);
                if (value !== undefined) manifest = file;
                return value;
              },
              (file) => marketplace.tree(file) !== undefined,
              { client: market.client, id: plugin.id, manifest: explicit },
            );
      const failed = (message: string) => ({ issue: { market, message } });
      if (entry?.id !== plugin.id || entry.marketplace !== market.name)
        return failed('The registered marketplace does not declare this offer unambiguously.');
      let snapshot = marketplace;
      let packagePath = entry.sourcePath;
      let repository: string | undefined;
      if (entry.externalSource !== undefined) {
        const external = externalPackage(entry.externalSource);
        if (!external)
          return failed(
            'External package preview requires a GitHub HTTPS url or git-subdir source with a full commit SHA and a valid package path.',
          );
        try {
          snapshot = await fetchPackage(external.repository, external.sha);
        } catch (error) {
          if (!(error instanceof CatalogError)) throw error;
          return failed(error.message);
        }
        packagePath = external.path;
        repository = snapshot.source;
      } else if (reportsExternal) {
        return failed(
          'The native client reports an external package source, but the verified marketplace manifest does not.',
        );
      }
      const tree = packagePath && snapshot.tree(packagePath);
      if (!packagePath || !tree)
        return failed(
          repository
            ? `The declared package path ${packagePath} is not a committed directory in ${repository}@${snapshot.ref}.`
            : 'The registered marketplace does not declare this offer as a verified, unambiguous repository-relative package.',
        );
      return { tree, snapshot, offer: { market, plugin, manifest, path: packagePath, repository } };
    }),
  );
  for (const result of resolutions) {
    if ('issue' in result) {
      issues.push(result.issue);
      continue;
    }
    const { tree, snapshot, offer } = result;
    // Keep distinct external origins visible, even when they happen to contain identical files.
    const key = `${snapshot.source}@${snapshot.ref}:${tree}`;
    const variant = variants.get(key);
    if (variant) variant.offers.push(offer);
    else variants.set(key, { ref: marketplace.ref, offers: [offer], snapshot });
  }
  const [variant] = variants.values();
  const offer = variant?.offers[0];
  if (expected && offer && (offer.path !== expected.path || offer.manifest !== expected.manifest)) throw stale();
  if (variants.size !== 1 || !offer) {
    return {
      kind: 'variants' as const,
      variants: [...variants.values()].map(({ ref, offers }) => ({ ref, offers })),
      issues,
    };
  }
  const { market, plugin, path: packagePath } = offer;
  const { prefix, directory, env, source, ref } = variant.snapshot;
  const sourcePath = packagePath === '.' ? prefix.slice(0, -1) || '.' : `${prefix}${packagePath}`;
  return {
    kind: 'preview' as const,
    offer,
    inspection: {
      origin: 'source' as const,
      root: `${source}/${packagePath}@${ref}`,
      ...inspectPluginTree(
        directory,
        {
          client: market.client,
          id: plugin.id,
          marketplace: market.name,
          sourcePath,
          kind: 'plugin',
          catalog: market.name,
          repository: source,
          ref,
        },
        env,
        true,
      ),
    },
    issues,
  };
}

function registrationSource(market: NativeMarketplace) {
  const [raw, ref, ...extra] = market.source.split(' # ');
  const source = raw.replace(/^Local:\s+/i, '');
  const remote = source === raw ? githubMarketplaceRepository(source) : undefined;
  return { source, remote, ref, extra };
}

export async function inspectNativeMarketplaceOffers(cwd: string, offers: readonly Offer[], expected?: Pin) {
  const { source, remote, ref, extra } = registrationSource(offers[0].market);
  const unsupported = () =>
    new CatalogError(
      'Preview requires a supported GitHub marketplace or a committed local marketplace inside the current project.',
      'INVALID_ARGUMENT',
    );
  if (extra.length || (ref !== undefined && !/^[a-z\d][a-z\d._/-]*$/i.test(ref))) throw unsupported();
  for (const { market } of offers) {
    const candidate = registrationSource(market);
    if (
      candidate.extra.length ||
      candidate.ref !== ref ||
      (remote
        ? candidate.remote?.toLowerCase() !== remote.toLowerCase() || market.unsupportedContributionSource
        : candidate.remote || candidate.source !== source)
    )
      throw unsupported();
  }
  const directory = await mkdtemp(path.join(os.tmpdir(), 'kitia-native-plugin-preview-'));
  const fetched = new Map<string, Promise<GitTree>>();
  try {
    const env = { ...contributionGitEnvironment(directory), GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1' };
    function fetchPackage(repository: string, sha: string) {
      const key = `${repository.toLowerCase()}@${sha}`;
      const cached = fetched.get(key);
      if (cached) return cached;
      const snapshot = mkdtemp(path.join(directory, 'package-')).then((checkout) =>
        fetchRepository(checkout, env, repository, sha, true),
      );
      fetched.set(key, snapshot);
      return snapshot;
    }
    if (remote) {
      const marketplace = await fetchRepository(directory, env, remote, ref || 'HEAD');
      fetched.set(`${remote.toLowerCase()}@${marketplace.ref}`, Promise.resolve(marketplace));
      return await inspectMarketplace(marketplace, offers, fetchPackage, expected);
    }
    if (ref || !source || /^[a-z][a-z\d+.-]*:\/\//i.test(source)) throw unsupported();
    // Do not fetch missing objects from a local repository's configured remotes.
    const localEnv = { ...env, GIT_ALLOW_PROTOCOL: '' };
    let marketplace: GitTree;
    let manifestFile: string | undefined;
    try {
      const project = await realpath(cwd);
      const requested = path.resolve(project, source);
      const resolved = await realpath(requested);
      const relative = path.relative(project, resolved);
      if (
        resolved !== requested ||
        path.isAbsolute(relative) ||
        relative === '..' ||
        relative.startsWith(`..${path.sep}`)
      )
        throw unsupported();
      const kind = await stat(resolved);
      let root = resolved;
      if (kind.isFile()) {
        const portable = resolved.split(path.sep).join('/');
        for (const { market } of offers) {
          for (const file of marketplaceManifests[market.client]) {
            if (file.length > (manifestFile?.length ?? 0) && portable.endsWith(`/${file}`)) manifestFile = file;
          }
        }
        if (!manifestFile) throw unsupported();
        root = resolved.slice(0, -manifestFile.length);
      } else if (!kind.isDirectory()) throw unsupported();
      const { stdout } = await exec(
        'git',
        ['rev-parse', '--show-toplevel', '--show-prefix'],
        gitOptions(root, localEnv),
      );
      const [repositoryRoot, prefix] = stdout.split(/\r?\n/, 2);
      if (path.resolve(repositoryRoot, prefix) !== path.resolve(root)) throw unsupported();
      marketplace = gitTree(repositoryRoot, localEnv, root, 'HEAD', prefix);
    } catch (error) {
      if (error instanceof CatalogError) throw error;
      throw unsupported();
    }
    return await inspectMarketplace(marketplace, offers, fetchPackage, expected, manifestFile);
  } finally {
    await Promise.allSettled(fetched.values());
    await rm(directory, { recursive: true, force: true });
  }
}
