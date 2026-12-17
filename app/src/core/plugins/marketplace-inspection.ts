import { execFile, execFileSync } from 'node:child_process';
import { mkdtemp, realpath, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { contributionGitEnvironment } from '../catalogs/contribution-github.js';
import { CatalogError } from '../resources/model.js';
import { discoverPluginsFromManifests, marketplaceManifestByteLimit, marketplaceManifests } from './catalog.js';
import { inspectPluginTree } from './inspection.js';
import type { NativeMarketplace, NativePlugin } from './model.js';
import { githubMarketplaceRepository } from './repository.js';

const exec = promisify(execFile);

function gitOptions(cwd: string, env: NodeJS.ProcessEnv, maxBuffer = 1024 * 1024) {
  return { cwd, env, maxBuffer, timeout: 15_000, encoding: 'utf8' as const };
}

function inspectRepository(
  directory: string,
  env: NodeJS.ProcessEnv,
  market: NativeMarketplace,
  offer: NativePlugin,
  source: string,
  revision: 'HEAD' | 'FETCH_HEAD',
  prefix = '',
  manifest?: string,
) {
  const options = gitOptions(directory, env);
  const git = (args: string[]) => execFileSync('git', args, options);
  const ref = git(['rev-parse', '--verify', `${revision}^{commit}`]).trim();
  const [entry] = discoverPluginsFromManifests(
    (file) => {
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
    },
    (file) => {
      try {
        return git(['cat-file', '-t', `${ref}:${prefix}${file}`]).trim() === 'tree';
      } catch {
        return false;
      }
    },
    { client: market.client, id: offer.id, manifest },
  );
  if (!entry?.sourcePath || entry.id !== offer.id || entry.marketplace !== market.name)
    throw new CatalogError(
      'The registered marketplace does not declare this offer as a verified, unambiguous repository-relative package.',
      'RESOURCE_NOT_FOUND',
    );
  const sourcePath = entry.sourcePath === '.' ? prefix.slice(0, -1) || '.' : `${prefix}${entry.sourcePath}`;
  return {
    origin: 'source' as const,
    root: `${source}/${entry.sourcePath}@${ref}`,
    ...inspectPluginTree(
      directory,
      { ...entry, sourcePath, kind: 'plugin', catalog: market.name, repository: source, ref },
      env,
      true,
    ),
  };
}

export async function inspectNativeMarketplaceOffer(cwd: string, market: NativeMarketplace, offer: NativePlugin) {
  const [rawSource, ref, ...extra] = market.source.split(' # ');
  const source = rawSource.replace(/^Local:\s+/i, '');
  const remote = source === rawSource ? githubMarketplaceRepository(source.replace(/^github:\s*/i, '')) : undefined;
  const unsupported = () =>
    new CatalogError(
      'Preview requires a supported GitHub marketplace or a committed local marketplace inside the current project.',
      'INVALID_ARGUMENT',
    );
  if (extra.length || (ref !== undefined && !/^[a-z\d][a-z\d._/-]*$/i.test(ref))) throw unsupported();
  const directory = await mkdtemp(path.join(os.tmpdir(), 'kitia-native-plugin-preview-'));
  try {
    const env = { ...contributionGitEnvironment(directory), GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1' };
    if (remote) {
      if (market.unsupportedContributionSource) throw unsupported();
      const options = { ...gitOptions(directory, env), timeout: 45_000 };
      try {
        await exec('git', ['init', '--bare', '--quiet', '--template='], options);
        await exec(
          'git',
          [
            '-c',
            'credential.helper=!gh auth git-credential',
            'fetch',
            '--quiet',
            '--depth=1',
            '--no-tags',
            '--no-recurse-submodules',
            '--',
            `https://github.com/${remote}.git`,
            ref || 'HEAD',
          ],
          options,
        );
      } catch {
        throw new CatalogError(
          'Cannot fetch the registered GitHub marketplace source for static inspection.',
          'CATALOG_UNAVAILABLE',
        );
      }
      return inspectRepository(directory, env, market, offer, `github.com/${remote}`, 'FETCH_HEAD');
    }
    if (ref || !source || /^[a-z][a-z\d+.-]*:\/\//i.test(source)) throw unsupported();
    // Do not fetch missing objects from a local repository's configured remotes.
    const localEnv = { ...env, GIT_ALLOW_PROTOCOL: '' };
    let root: string;
    let prefix: string;
    let repositoryRoot: string;
    let manifest: string | undefined;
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
      const portablePath = resolved.split(path.sep).join('/');
      if (kind.isFile()) {
        manifest = marketplaceManifests[market.client].find((file) => portablePath.endsWith(`/${file}`));
        if (!manifest) throw unsupported();
        root = resolved.slice(0, -manifest.length);
      } else if (kind.isDirectory()) root = resolved;
      else throw unsupported();
      const { stdout } = await exec(
        'git',
        ['rev-parse', '--show-toplevel', '--show-prefix'],
        gitOptions(root, localEnv),
      );
      [repositoryRoot, prefix] = stdout.split(/\r?\n/, 2);
      if (path.resolve(repositoryRoot, prefix) !== path.resolve(root)) throw unsupported();
    } catch (error) {
      if (error instanceof CatalogError) throw error;
      throw unsupported();
    }
    try {
      return inspectRepository(repositoryRoot, localEnv, market, offer, root, 'HEAD', prefix, manifest);
    } catch (error) {
      if (error instanceof CatalogError) throw error;
      throw unsupported();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
