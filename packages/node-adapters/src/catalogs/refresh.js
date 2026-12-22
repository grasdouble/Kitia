import { execFile } from 'node:child_process';
import { access, lstat, mkdir, realpath, rename, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';

import { discoverConfiguredRepository } from './discovery.js';

const run = promisify(execFile);

async function git(directory, args) {
  return run('git', ['-C', directory, ...args], { encoding: 'utf8', timeout: 30000, maxBuffer: 8 * 1024 * 1024 });
}

function repositoryIdentity(repository) {
  try {
    const url = new URL(repository);
    const path = url.pathname
      .replace(/\/+$/, '')
      .replace(/\.git$/i, '')
      .slice(1);
    return path || basename(url.hostname);
  } catch {
    return basename(repository.replace(/\/+$/, '')) || 'repository';
  }
}

function safeId(id) {
  if (typeof id !== 'string' || id === '.' || id === '..' || !/^[a-zA-Z0-9._-]+$/.test(id))
    throw new Error('Invalid catalog id');
  return id;
}

async function cloneRepository(repository, checkout) {
  await run('git', ['clone', '--quiet', repository, checkout], {
    encoding: 'utf8',
    timeout: 120000,
    maxBuffer: 8 * 1024 * 1024,
  });
}

async function resetToFetchedHead(checkout) {
  await git(checkout, ['reset', '--quiet', '--hard', 'origin/HEAD']).catch(async () => {
    await git(checkout, ['reset', '--quiet', '--hard', 'FETCH_HEAD']);
  });
}

async function verifyOwnedCheckout(checkout, repository) {
  const metadata = await lstat(checkout);
  if (!metadata.isDirectory() || metadata.isSymbolicLink()) throw new Error('Catalog checkout must be a directory');
  const actualRoot = (await git(checkout, ['rev-parse', '--show-toplevel'])).stdout.trim();
  if ((await realpath(actualRoot)) !== (await realpath(checkout)))
    throw new Error('Catalog checkout is not the Git root');
  const actualOrigin = (await git(checkout, ['remote', 'get-url', 'origin'])).stdout.trim();
  if (actualOrigin !== repository) throw new Error('Catalog checkout origin does not match its configured repository');
}

async function synchronizeExisting(checkout, repository) {
  await verifyOwnedCheckout(checkout, repository);
  await git(checkout, ['fetch', '--quiet', '--all', '--prune']);
  await resetToFetchedHead(checkout);
}

async function cloneAfterMissingCheckout(repository, checkout, error) {
  if (error.code !== 'ENOENT') throw error;
  await cloneRepository(repository, checkout);
}

async function synchronizeExistingOrClone(repository, checkout) {
  try {
    await access(checkout);
    await synchronizeExisting(checkout, repository);
  } catch (error) {
    await cloneAfterMissingCheckout(repository, checkout, error);
  }
}

async function synchronize(repository, checkout) {
  await synchronizeExistingOrClone(repository, checkout);
  return (await git(checkout, ['rev-parse', 'HEAD'])).stdout.trim();
}

export function createCatalogIndexRefresher({
  indexDirectory,
  repositoryDirectory = join(indexDirectory, 'repositories'),
  indexFileFor,
}) {
  if (typeof indexDirectory !== 'string' || !indexDirectory) throw new Error('indexDirectory is required');
  return async function refreshCatalogIndex(definition) {
    const id = safeId(definition.id);
    const repository = definition.repository || definition.url;
    if (typeof repository !== 'string' || !repository) throw new Error(`Catalog ${id} has no repository URL`);
    const checkout = join(repositoryDirectory, id);
    const sourceRef = await synchronize(repository, checkout);
    const index = discoverConfiguredRepository(checkout, definition, sourceRef, repositoryIdentity(repository));
    const file = indexFileFor ? indexFileFor(definition) : join(indexDirectory, `${id}.json`);
    await mkdir(dirname(file), { recursive: true });
    const temporary = `${file}.${process.pid}.tmp`;
    await writeFile(temporary, `${JSON.stringify(index, null, 2)}\n`, 'utf8');
    await rename(temporary, file);
    return {
      catalog: definition.name,
      sourceRef,
      resources: index.resources.length + (index.plugins?.length || 0),
      empty: index.resources.length === 0 && !index.plugins?.length,
    };
  };
}
