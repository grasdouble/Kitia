import { execFile } from 'node:child_process';
import { access, lstat, mkdir, mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';

import { destinationDigests, discoverConfiguredRepository } from './discovery.js';

const run = promisify(execFile);

const LOCAL_TIMEOUT = 30_000;
const TRANSFER_TIMEOUT = 120_000;

// Git never asks for credentials: a prompt would wait for an answer behind a dashboard or in a script.
const gitOptions = (timeout, env = process.env, options = {}) => ({
  timeout,
  encoding: 'utf8',
  maxBuffer: 8 * 1024 * 1024,
  env: { ...env, GIT_TERMINAL_PROMPT: '0' },
  ...options,
});

async function git(directory, args, { timeout = LOCAL_TIMEOUT, env } = {}) {
  return run('git', ['-C', directory, ...args], gitOptions(timeout, env));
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

async function cloneRepository(repository, checkout, env) {
  await run('git', ['clone', '--quiet', '--', repository, checkout], gitOptions(TRANSFER_TIMEOUT, env));
}

async function resetToFetchedHead(checkout) {
  await git(checkout, ['reset', '--quiet', '--hard', 'origin/HEAD']).catch(async () => {
    await git(checkout, ['reset', '--quiet', '--hard', 'FETCH_HEAD']);
  });
}

async function verifyOwnedCheckout(checkout, repository, env) {
  const metadata = await lstat(checkout);
  if (!metadata.isDirectory() || metadata.isSymbolicLink()) throw new Error('Catalog checkout must be a directory');
  const actualRoot = (await git(checkout, ['rev-parse', '--show-toplevel'], { env })).stdout.trim();
  if ((await realpath(actualRoot)) !== (await realpath(checkout)))
    throw new Error('Catalog checkout is not the Git root');
  // Every stored URL, as written: git fetches the first configured one, whichever file holds it, and `remote get-url`
  // would show it as the user's `insteadOf` rules rewrite it.
  const actualOrigin = (await git(checkout, ['config', '--get-all', 'remote.origin.url'], { env })).stdout.trim();
  if (actualOrigin !== repository) {
    const message = 'Catalog checkout origin does not match its configured repository';
    throw Object.assign(new Error(message), { otherOrigin: true });
  }
}

async function updateCheckout(checkout, repository) {
  await verifyOwnedCheckout(checkout, repository);
  await git(checkout, ['fetch', '--quiet', '--all', '--prune'], { timeout: TRANSFER_TIMEOUT });
  // The default branch can have changed since the clone. Without one, the fetched head is used.
  await git(checkout, ['remote', 'set-head', 'origin', '--auto'], { timeout: TRANSFER_TIMEOUT }).catch(() => {});
  await resetToFetchedHead(checkout);
}

// Whether the directory is a clone of the repository, also when Git can no longer use it.
async function isCloneOf(checkout, repository) {
  const metadata = join(checkout, '.git');
  const stats = await Promise.all([checkout, metadata].map((path) => lstat(path).catch(() => null)));
  if (!stats.every((stat) => stat?.isDirectory())) return false;
  const args = ['config', '--file', join(metadata, 'config'), '--get-all', 'remote.origin.url'];
  const origin = await run('git', args, gitOptions(LOCAL_TIMEOUT)).catch(() => null);
  return origin?.stdout.trim() === repository;
}

// The damaged clone is only removed once the new one is complete.
async function cloneAgain(repository, checkout) {
  const scratch = await mkdtemp(join(dirname(checkout), '.clone-'));
  try {
    await cloneRepository(repository, join(scratch, 'new'));
    await rename(checkout, join(scratch, 'damaged'));
    await rename(join(scratch, 'new'), checkout);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

async function repairCheckout(checkout, repository, error) {
  if (error.killed || error.otherOrigin || !(await isCloneOf(checkout, repository))) throw error;
  await cloneAgain(repository, checkout).catch(() => {
    throw error;
  });
}

async function synchronizeExisting(checkout, repository) {
  await updateCheckout(checkout, repository).catch((error) => repairCheckout(checkout, repository, error));
}

async function cloneAfterMissingCheckout(repository, checkout, error, env) {
  if (error.code !== 'ENOENT') throw error;
  await cloneRepository(repository, checkout, env);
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

async function openOwnedCheckout(checkout, repository, env) {
  try {
    await verifyOwnedCheckout(checkout, repository, env);
  } catch (error) {
    await cloneAfterMissingCheckout(repository, checkout, error, env);
  }
}

async function fetchIfPinMissing(checkout, ref, env) {
  if (!ref) return;
  if (!/^[\da-f]{40,64}$/i.test(ref)) throw new Error('Invalid catalog revision pin');
  try {
    await git(checkout, ['cat-file', '-e', `${ref}^{commit}`], { env });
  } catch {
    await git(checkout, ['fetch', '--quiet', 'origin', ref], { timeout: TRANSFER_TIMEOUT, env });
    await git(checkout, ['cat-file', '-e', `${ref}^{commit}`], { env });
  }
}

async function readRemoteHead(repository, checkout, env) {
  const args = ['ls-remote', '--exit-code', '--', repository, 'HEAD'];
  const { stdout } = checkout ? await git(checkout, args, { env }) : await run('git', args, gitOptions(LOCAL_TIMEOUT));
  const ref = stdout.split(/\s/u, 1)[0];
  if (!/^[\da-f]{40,64}$/i.test(ref)) throw new Error('Configured repository has no usable HEAD');
  return ref.toLowerCase();
}

// Each read takes the environment of Git, which is the one of the process by default.
export function createCatalogRepositoryReader(repositoryDirectory) {
  async function open({ id, url }, ref, env) {
    const checkout = join(repositoryDirectory, safeId(id));
    await openOwnedCheckout(checkout, url, env);
    await fetchIfPinMissing(checkout, ref, env);
    return checkout;
  }
  return {
    open,
    head: ({ url }) => readRemoteHead(url),
    async latest(definition, env) {
      const checkout = await open(definition, undefined, env);
      const ref = await readRemoteHead('origin', checkout, env);
      await fetchIfPinMissing(checkout, ref, env);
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

async function readBlobs(checkout, objects) {
  const reading = run(
    'git',
    ['-C', checkout, 'cat-file', '--batch'],
    gitOptions(LOCAL_TIMEOUT, undefined, { encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 }),
  );
  reading.child.stdin.on('error', () => {});
  reading.child.stdin.end(objects.map((object) => `${object}\n`).join(''));
  const { stdout } = await reading;
  let offset = 0;
  return objects.map((object) => {
    const end = stdout.indexOf(10, offset);
    const size = / blob (\d+)$/.exec(stdout.toString('utf8', offset, end))?.[1];
    if (size === undefined) throw new Error(`Cannot read ${object}`);
    offset = end + 1 + Number(size) + 1;
    return stdout.subarray(end + 1, offset - 1);
  });
}

// An installation writes what the commit holds. The files of the checkout can have other line endings.
async function recordCommittedDigests(checkout, sourceRef, resources) {
  const documents = resources.filter(({ kind }) => kind !== 'skill');
  if (!documents.length) return;
  const paths = documents.map(({ source_path }) => `${sourceRef}:${source_path}`);
  const contents = await readBlobs(checkout, paths);
  for (const [index, resource] of documents.entries())
    resource.destination_digests = destinationDigests(resource.kind, contents[index], resource.source_path);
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
    await recordCommittedDigests(checkout, sourceRef, index.resources);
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
