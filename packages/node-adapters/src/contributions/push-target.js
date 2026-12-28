import { setTimeout as delay } from 'node:timers/promises';

import { githubApi, optionalGithubApi } from './github.js';

const repositoryPattern = /^[a-zA-Z\d][\w.-]*\/[a-zA-Z\d_.-]+$/;
const loginPattern = /^[a-zA-Z\d][\w-]*$/;
const visibilities = ['public', 'private', 'internal'];
const forkChecks = 6;
const forksQuery =
  'query($cursor: String) { viewer { repositories(first: 100, after: $cursor, isFork: true, ownerAffiliations: [OWNER]) { nodes { nameWithOwner parent { nameWithOwner } } pageInfo { hasNextPage endCursor } } } }';

const sameName = (left, right) => left?.toLowerCase() === right.toLowerCase();

function verifiedVisibility({ visibility }) {
  if (visibilities.includes(visibility)) return visibility;
  throw new Error('Cannot verify the GitHub repository visibility. Nothing was sent.');
}

function assertUsable(repository, name) {
  const { full_name: fullName = '' } = repository;
  if (!repositoryPattern.test(fullName) || !sameName(fullName, name))
    throw new Error(
      'The configured GitHub repository has moved. Update the catalog configuration before contributing.',
    );
  if (repository.archived || repository.disabled)
    throw new Error('This GitHub repository does not accept contributions.');
}

function isWritableFork(fork, parent, visibility) {
  return (
    sameName(fork.parent?.full_name, parent) &&
    fork.permissions?.push === true &&
    verifiedVisibility(fork) === visibility
  );
}

function assertUsableFork(fork, { name, parent, visibility }) {
  assertUsable(fork, name);
  if (!isWritableFork(fork, parent, visibility))
    throw new Error(`Cannot verify write access, ancestry, or visibility of ${name}. Nothing was sent to it.`);
}

function verifiedBranch(branch) {
  const valid = typeof branch === 'string' && branch && !/\s/.test(branch) && !/\p{Cc}/u.test(branch);
  if (!valid) throw new Error('Cannot verify the catalog default branch.');
  return branch;
}

// The repository of a catalog, as GitHub knows it.
export async function readCatalogRepository(runGithub, name) {
  const upstream = await githubApi(runGithub, `repos/${name}`);
  assertUsable(upstream, name);
  return { upstream, visibility: verifiedVisibility(upstream), baseBranch: verifiedBranch(upstream.default_branch) };
}

async function forkPage(runGithub, cursor) {
  const options = ['-f', `query=${forksQuery}`, '-F', `cursor=${cursor ?? 'null'}`];
  const { nodes, pageInfo } = (await githubApi(runGithub, 'graphql', options)).data.viewer.repositories;
  if (pageInfo.hasNextPage && (!pageInfo.endCursor || pageInfo.endCursor === cursor))
    throw new Error('Cannot read GitHub forks.');
  return { nodes, next: pageInfo.hasNextPage ? pageInfo.endCursor : undefined };
}

// A fork can be renamed. This finds it without asking about repositories of other accounts.
async function findRenamedFork(runGithub, account, repository) {
  let cursor;
  do {
    const { nodes, next } = await forkPage(runGithub, cursor);
    const fork = nodes.find(({ parent }) => sameName(parent?.nameWithOwner, repository));
    if (fork) return verifiedForkName(fork.nameWithOwner, account);
    cursor = next;
  } while (cursor);
  return undefined;
}

function verifiedForkName(name, account) {
  if (repositoryPattern.test(name) && sameName(name.split('/')[0], account)) return name;
  throw new Error('Cannot verify the account owning the catalog fork.');
}

async function findFork(runGithub, account, repository) {
  const standard = await optionalGithubApi(runGithub, `repos/${account}/${repository.split('/')[1]}`);
  if (sameName(standard?.parent?.full_name, repository)) return standard;
  const renamed = await findRenamedFork(runGithub, account, repository);
  if (renamed) return githubApi(runGithub, `repos/${renamed}`);
  if (standard) throw new Error(`The name ${standard.full_name} is already in use by a different repository.`);
  return undefined;
}

function forkTarget(account, name, visibility, plannedFork) {
  return {
    account,
    pushRepository: `https://github.com/${name}.git`,
    pushRepositoryName: name,
    headOwner: name.split('/')[0],
    visibility,
    plannedFork,
  };
}

// The identity GitHub gives to the changes an account makes on its site, without its private address.
function authorOf({ login, id, name }) {
  return { name: name || login, email: `${id ? `${id}+` : ''}${login}@users.noreply.github.com` };
}

// Where a proposal is pushed: the catalog itself with write access, else the personal fork of the account. This only
// reads: a fork that does not exist yet is planned.
export async function findPushTarget(runGithub, upstream) {
  const user = await githubApi(runGithub, 'user');
  const account = user.login;
  if (typeof account !== 'string' || !loginPattern.test(account))
    throw new Error('Cannot verify the active GitHub account.');
  return { ...(await pushTargetOf(runGithub, upstream, account)), author: authorOf(user) };
}

async function pushTargetOf(runGithub, upstream, account) {
  if (upstream.permissions?.push === true) return { account, plannedFork: false };
  const repository = upstream.full_name;
  const fork = await findFork(runGithub, account, repository);
  if (fork) {
    const visibility = verifiedVisibility(fork);
    assertUsableFork(fork, { name: fork.full_name, parent: repository, visibility });
    return forkTarget(account, fork.full_name, visibility, false);
  }
  if (upstream.allow_forking === false || upstream.visibility === 'internal')
    throw new Error(
      `Cannot create a fork with verified visibility for ${repository}. Request write access or arrange a writable personal fork allowed by the catalog owner.`,
    );
  return forkTarget(account, `${account}/${repository.split('/')[1]}`, upstream.visibility, true);
}

async function createFork(runGithub, repository, name) {
  const fork = await githubApi(runGithub, `repos/${repository}/forks`, ['--method', 'POST']);
  if (!sameName(fork.full_name, name))
    throw new Error(
      'GitHub created a fork at a different destination. Review the contribution again before sending any files.',
    );
}

// Creates the fork that a confirmed proposal planned, and checks the one it is pushed to. GitHub makes a fork in the
// background, so a new one is awaited.
export async function prepareFork(runGithub, review, wait = () => delay(1000)) {
  const { repositoryName: parent, pushRepositoryName: name, visibility, plannedFork } = review;
  if (plannedFork) await createFork(runGithub, parent, name);
  for (let left = plannedFork ? forkChecks : 1; left > 0; left -= 1) {
    const fork = await optionalGithubApi(runGithub, `repos/${name}`);
    if (fork) return assertUsableFork(fork, { name, parent, visibility });
    if (left > 1) await wait();
  }
  throw new Error(`Fork ${name} is not ready. Review the contribution again after GitHub finishes creating it.`);
}
