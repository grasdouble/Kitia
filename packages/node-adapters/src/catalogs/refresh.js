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
  await run('git', ['clone', '--quiet', '--', repository, checkout], {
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
  // Every stored URL, as written: git fetches the first configured one, whichever file holds it, and `remote get-url`
  // would show it as the user's `insteadOf` rules rewrite it.
  const actualOrigin = (await git(checkout, ['config', '--get-all', 'remote.origin.url'])).stdout.trim();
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

async function openOwnedCheckout(checkout, repository) {
  try {
    await verifyOwnedCheckout(checkout, repository);
  } catch (error) {
    await cloneAfterMissingCheckout(repository, checkout, error);
  }
}

async function fetchIfPinMissing(checkout, ref) {
  if (!ref) return;
  if (!/^[\da-f]{40,64}$/i.test(ref)) throw new Error('Invalid catalog revision pin');
  try {
    await git(checkout, ['cat-file', '-e', `${ref}^{commit}`]);
  } catch {
    await git(checkout, ['fetch', '--quiet', 'origin', ref]);
    await git(checkout, ['cat-file', '-e', `${ref}^{commit}`]);
  }
}

async function readRemoteHead(repository, checkout) {
  const args = ['ls-remote', '--exit-code', '--', repository, 'HEAD'];
  const { stdout } = checkout
    ? await git(checkout, args)
    : await run('git', args, { encoding: 'utf8', timeout: 30000 });
  const ref = stdout.split(/\s/u, 1)[0];
  if (!/^[\da-f]{40,64}$/i.test(ref)) throw new Error('Configured repository has no usable HEAD');
  return ref.toLowerCase();
}

export function createCatalogRepositoryReader(repositoryDirectory) {
  async function open({ id, url }, ref) {
    const checkout = join(repositoryDirectory, safeId(id));
    await openOwnedCheckout(checkout, url);
    await fetchIfPinMissing(checkout, ref);
    return checkout;
  }
  return {
    open,
    head: ({ url }) => readRemoteHead(url),
    async latest(definition) {
      const checkout = await open(definition);
      const ref = await readRemoteHead('origin', checkout);
      await fetchIfPinMissing(checkout, ref);
      return { ref };
    },
  };
}

function collectSkillTrees(trees, stdout) {
  for (const entry of stdout.split('\0')) {
    const match = /^040000 tree ([a-f0-9]+)\t([\s\S]+)$/.exec(entry);
    if (match) trees.set(match[2], match[1]);
  }
}

async function recordSkillTrees(checkout, sourceRef, resources) {
  const skills = resources.filter(({ kind }) => kind === 'skill');
  const trees = new Map();
  for (let offset = 0; offset < skills.length; offset += 64) {
    const paths = skills.slice(offset, offset + 64).map(({ source_path }) => source_path);
    const { stdout } = await git(checkout, ['--literal-pathspecs', 'ls-tree', '-t', '-z', sourceRef, '--', ...paths]);
    collectSkillTrees(trees, stdout);
  }
  for (const skill of skills) {
    const tree = trees.get(skill.source_path);
    if (tree) skill.source_tree = tree;
  }
}

export function createCatalogIndexRefresher({
  indexDirectory,
  repositoryDirectory = join(indexDirectory, 'repositories'),
  indexFileFor,
  countResources = (index) => index.resources.length + (index.plugins?.length ?? 0),
}) {
  if (typeof indexDirectory !== 'string' || !indexDirectory) throw new Error('indexDirectory is required');
  return async function refreshCatalogIndex(definition) {
    const id = safeId(definition.id);
    const repository = definition.repository || definition.url;
    if (typeof repository !== 'string' || !repository) throw new Error(`Catalog ${id} has no repository URL`);
    const checkout = join(repositoryDirectory, id);
    const sourceRef = await synchronize(repository, checkout);
    const index = discoverConfiguredRepository(checkout, definition, sourceRef, repositoryIdentity(repository));
    await recordSkillTrees(checkout, sourceRef, index.resources);
    const file = indexFileFor ? indexFileFor(definition) : join(indexDirectory, `${id}.json`);
    await mkdir(dirname(file), { recursive: true });
    const temporary = `${file}.${process.pid}.tmp`;
    await writeFile(temporary, `${JSON.stringify(index, null, 2)}\n`, 'utf8');
    await rename(temporary, file);
    return {
      catalog: definition.name,
      sourceRef,
      resources: countResources(index),
      empty: index.resources.length === 0 && !index.plugins?.length,
    };
  };
}
