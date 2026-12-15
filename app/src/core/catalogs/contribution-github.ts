import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

import { CatalogError } from '../resources/model.js';

const exec = promisify(execFile);
const OBJECT_ID = /^[a-f0-9]{40}$/;
const REPOSITORY = /^[a-zA-Z\d][\w.-]*\/[a-zA-Z\d_.-]+$/;
const LOGIN = /^[a-zA-Z\d][\w-]*$/;
const sameRepository = (left: string | undefined, right: string) => left?.toLowerCase() === right.toLowerCase();

export type ContributionVisibility = 'public' | 'private' | 'internal';

type GitHubRepository = {
  full_name: string;
  visibility: ContributionVisibility;
  default_branch: string;
  permissions?: { push?: boolean };
  parent?: { full_name: string };
  archived?: boolean;
  disabled?: boolean;
  allow_forking?: boolean;
};

type ContributionBase = { upstream: GitHubRepository; baseBranch: string; baseCommit: string };

type PushTarget = {
  account: string;
  repository: string;
  baseBranch: string;
  baseCommit: string;
  pushRepository: string;
  visibility: ContributionVisibility;
  createFork: boolean;
};

type GitApiFile = {
  path: string;
  content: Buffer;
  executable: boolean;
  deleted?: boolean;
  previous?: { sha: string; mode: '100644' | '100755' };
};
export type ContributionCommit = { baseTree: string; tree: string; branch: string; files: GitApiFile[] };

export class GitHubContributionError extends CatalogError {
  constructor(
    readonly status: number | undefined,
    endpoint: string,
  ) {
    super(
      `GitHub rejected the contribution request (${status ? `HTTP ${status}, ` : ''}${endpoint}). Verify the active gh account and repository permissions.`,
    );
  }
}

function gitHubEnvironment(): NodeJS.ProcessEnv {
  return { ...process.env, GH_HOST: 'github.com', GH_PROMPT_DISABLED: '1', GH_DEBUG: '', GH_NO_UPDATE_NOTIFIER: '1' };
}

export async function contributionGitHubApi<T>(endpoint: string, method = 'GET', body?: unknown): Promise<T> {
  const directory = body === undefined ? undefined : await fs.mkdtemp(path.join(os.tmpdir(), 'kitia-gh-'));
  try {
    const args = ['api', '--hostname', 'github.com', '--method', method, endpoint];
    if (directory) {
      const input = path.join(directory, 'request.json');
      await fs.writeFile(input, JSON.stringify(body), { mode: 0o600 });
      args.push('--input', input);
    }
    const { stdout } = await exec('gh', args, {
      encoding: 'utf8',
      env: gitHubEnvironment(),
      timeout: 45_000,
      maxBuffer: 8 * 1024 * 1024,
    });
    return JSON.parse(stdout) as T;
  } catch (error) {
    const failure = error as { code?: unknown; stderr?: string };
    if (failure.code === 'ENOENT')
      throw new CatalogError('GitHub CLI is required to contribute. Install gh and run gh auth login.');
    const status = failure.stderr?.match(/\bHTTP (\d{3})\b/)?.[1];
    throw new GitHubContributionError(status ? Number(status) : undefined, endpoint.split('?')[0]);
  } finally {
    if (directory) await fs.rm(directory, { recursive: true, force: true });
  }
}

export type ContributionGitHubApi = <T>(endpoint: string, method?: string, body?: unknown) => Promise<T>;
type Api = ContributionGitHubApi;

async function optional<T>(api: Api, endpoint: string): Promise<T | undefined> {
  try {
    return await api<T>(endpoint);
  } catch (error) {
    if (error instanceof GitHubContributionError && error.status === 404) return undefined;
    throw error;
  }
}

function repositoryVisibility(repository: GitHubRepository): ContributionVisibility {
  if (!['public', 'private', 'internal'].includes(repository.visibility)) {
    throw new CatalogError('Cannot verify the GitHub repository visibility. Nothing was sent.');
  }
  return repository.visibility;
}

function usableRepository(repository: GitHubRepository, name: string): void {
  if (!REPOSITORY.test(repository.full_name) || !sameRepository(repository.full_name, name)) {
    throw new CatalogError(
      'The configured GitHub repository has moved. Update the catalog configuration before contributing.',
    );
  }
  if (repository.archived || repository.disabled)
    throw new CatalogError('This GitHub repository does not accept contributions.');
}

function usableFork(fork: GitHubRepository, target: Pick<PushTarget, 'repository' | 'pushRepository' | 'visibility'>) {
  usableRepository(fork, target.pushRepository);
  if (
    !sameRepository(fork.parent?.full_name, target.repository) ||
    fork.permissions?.push !== true ||
    repositoryVisibility(fork) !== target.visibility
  ) {
    throw new CatalogError(
      `Cannot verify write access, ancestry, or visibility of ${target.pushRepository}. Nothing was sent to it.`,
    );
  }
}

async function findFork(api: Api, account: string, repository: string): Promise<GitHubRepository | undefined> {
  const standard = await optional<GitHubRepository>(api, `repos/${account}/${repository.split('/')[1]}`);
  if (sameRepository(standard?.parent?.full_name, repository)) return standard;
  // A previously created fork can be renamed. Find it without probing repositories owned by other accounts.
  type ForkPage = {
    data: {
      viewer: {
        repositories: {
          nodes: { nameWithOwner: string; parent: { nameWithOwner: string } | null }[];
          pageInfo: { hasNextPage: boolean; endCursor: string };
        };
      };
    };
  };
  const query =
    'query($cursor: String) { viewer { repositories(first: 100, after: $cursor, isFork: true, ownerAffiliations: [OWNER]) { nodes { nameWithOwner parent { nameWithOwner } } pageInfo { hasNextPage endCursor } } } }';
  let cursor: string | null = null;
  for (;;) {
    const page: ForkPage = await api<ForkPage>('graphql', 'POST', { query, variables: { cursor } });
    const { nodes, pageInfo } = page.data.viewer.repositories;
    const fork = nodes.find(({ parent }) => sameRepository(parent?.nameWithOwner, repository));
    if (fork) {
      if (!REPOSITORY.test(fork.nameWithOwner) || !sameRepository(fork.nameWithOwner.split('/')[0], account)) {
        throw new CatalogError('Cannot verify the account owning the catalog fork.');
      }
      return api<GitHubRepository>(`repos/${fork.nameWithOwner}`);
    }
    if (!pageInfo.hasNextPage) break;
    if (!pageInfo.endCursor || cursor === pageInfo.endCursor) throw new CatalogError('Cannot read GitHub forks.');
    cursor = pageInfo.endCursor;
  }
  if (standard) throw new CatalogError(`The name ${standard.full_name} is already in use by a different repository.`);
  return undefined;
}

export async function contributionBase(
  repository: string,
  api: Api = contributionGitHubApi,
): Promise<ContributionBase> {
  const upstream = await api<GitHubRepository>(`repos/${repository}`);
  usableRepository(upstream, repository);
  repositoryVisibility(upstream);
  const baseBranch = upstream.default_branch;
  if (typeof baseBranch !== 'string' || !baseBranch || /[\x00-\x20\x7f]/.test(baseBranch)) {
    throw new CatalogError('Cannot verify the catalog default branch.');
  }
  const { commit } = await api<{ commit: { sha: string } }>(
    `repos/${upstream.full_name}/branches/${encodeURIComponent(baseBranch)}`,
  );
  if (!OBJECT_ID.test(commit.sha)) throw new CatalogError('Cannot verify the catalog default-branch commit.');
  return { upstream, baseBranch, baseCommit: commit.sha };
}

export async function contributionPushTarget(
  base: ContributionBase,
  api: Api = contributionGitHubApi,
): Promise<PushTarget> {
  const { upstream, baseBranch, baseCommit } = base;
  const { login: account } = await api<{ login: string }>('user');
  if (typeof account !== 'string' || !LOGIN.test(account))
    throw new CatalogError('Cannot verify the active GitHub account.');
  const repository = upstream.full_name;
  const common = { account, repository, baseBranch, baseCommit };
  if (upstream.permissions?.push === true) {
    return { ...common, pushRepository: repository, visibility: repositoryVisibility(upstream), createFork: false };
  }
  const fork = await findFork(api, account, repository);
  if (fork) {
    const target = {
      ...common,
      pushRepository: fork.full_name,
      visibility: repositoryVisibility(fork),
      createFork: false,
    };
    usableFork(fork, target);
    return target;
  }
  if (upstream.allow_forking === false || upstream.visibility === 'internal') {
    throw new CatalogError(
      `Cannot create a fork with verified visibility for ${repository}. Request write access or arrange a writable personal fork allowed by the catalog owner.`,
    );
  }
  return {
    ...common,
    pushRepository: `${account}/${repository.split('/')[1]}`,
    visibility: upstream.visibility,
    createFork: true,
  };
}

async function preparePushRepository(target: PushTarget, api: Api) {
  const { repository, pushRepository, createFork, visibility } = target;
  if (sameRepository(pushRepository, repository)) {
    const upstream = await api<GitHubRepository>(`repos/${repository}`);
    usableRepository(upstream, repository);
    if (upstream.permissions?.push !== true || repositoryVisibility(upstream) !== visibility) {
      throw new CatalogError('GitHub write access or visibility changed. Review the contribution again.');
    }
    return;
  }
  if (createFork) {
    const fork = await api<GitHubRepository>(`repos/${repository}/forks`, 'POST', {});
    if (!sameRepository(fork.full_name, pushRepository)) {
      throw new CatalogError(
        'GitHub created a fork at a different destination. Review the contribution again before sending any files.',
      );
    }
  }
  for (let attempt = 0; attempt < (createFork ? 6 : 1); attempt++) {
    const fork = await optional<GitHubRepository>(api, `repos/${pushRepository}`);
    if (fork) {
      usableFork(fork, target);
      return;
    }
    if (createFork && attempt < 5) await delay(1000);
  }
  throw new CatalogError(
    `Fork ${pushRepository} is not ready. Review the contribution again after GitHub finishes creating it.`,
  );
}

export function contributionGitEnvironment(privateDirectory: string): NodeJS.ProcessEnv {
  const inherited = Object.fromEntries(
    Object.entries(gitHubEnvironment()).filter(([key]) => !key.toUpperCase().startsWith('GIT_')),
  );
  // An absent config in a private directory avoids Windows device paths and bypasses user configuration.
  return {
    ...inherited,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: path.join(privateDirectory, 'kitia-global.gitconfig'),
    GIT_TERMINAL_PROMPT: '0',
  };
}

export async function withContributionCheckout<T>(
  target: { repository: string; baseBranch: string; baseCommit: string },
  callback: (checkout: string) => T | Promise<T>,
): Promise<T> {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'kitia-contribution-'));
  try {
    const checkout = path.join(directory, 'catalog');
    const options = { encoding: 'utf8' as const, env: contributionGitEnvironment(directory), timeout: 90_000 };
    try {
      await exec(
        'git',
        [
          '-c',
          'credential.helper=',
          '-c',
          'credential.helper=!gh auth git-credential',
          '-c',
          'core.symlinks=true',
          '-c',
          'core.autocrlf=false',
          'clone',
          '--quiet',
          '--template=',
          '--depth=1',
          '--no-tags',
          `--branch=${target.baseBranch}`,
          '--',
          `https://github.com/${target.repository}.git`,
          checkout,
        ],
        options,
      );
    } catch {
      throw new CatalogError(
        `Cannot read the default branch of ${target.repository}. Verify gh authentication and repository access.`,
      );
    }
    const { stdout } = await exec('git', ['-C', checkout, 'rev-parse', 'HEAD'], options);
    if (stdout.trim() !== target.baseCommit)
      throw new CatalogError('The catalog base changed. Review the contribution again.', 'STALE_SOURCE');
    return await callback(checkout);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}

type GitTreeEntry = { path: string; type: string; mode: string; sha: string };
type GitCommit = { tree: { sha: string }; parents: { sha: string }[] };

async function matchesContributionPatch(
  api: Api,
  gitRepo: string,
  parentTree: string,
  branchTree: string,
  files: GitApiFile[],
) {
  const ancestors = new Set<string>();
  const changes = new Map(
    files.map(({ path: file, content, executable, previous, deleted }) => {
      const parts = file.split('/');
      for (let count = 1; count < parts.length; count++) ancestors.add(parts.slice(0, count).join('/'));
      return [
        file,
        {
          mode: executable ? '100755' : '100644',
          sha: createHash('sha1').update(`blob ${content.length}\0`).update(content).digest('hex'),
          previous,
          deleted,
        },
      ] as const;
    }),
  );
  async function entries(tree: string) {
    if (!OBJECT_ID.test(tree)) throw new CatalogError('Cannot verify the existing contribution tree.');
    const result = await api<{ tree: GitTreeEntry[]; truncated?: boolean }>(`${gitRepo}/trees/${tree}`);
    if (result.truncated) throw new CatalogError('GitHub truncated the existing contribution tree.');
    return result.tree;
  }
  async function compare(oldTree: string | undefined, newTree: string | undefined, prefix = ''): Promise<boolean> {
    const [left, right] = await Promise.all([oldTree ? entries(oldTree) : [], newTree ? entries(newTree) : []]);
    const previous = new Map(left.map((entry) => [entry.path, entry]));
    for (const entry of right) {
      const before = previous.get(entry.path);
      previous.delete(entry.path);
      if (before?.sha === entry.sha && before.mode === entry.mode && before.type === entry.type) continue;
      const file = `${prefix}${entry.path}`;
      if (entry.type === 'tree' && (!before || before.type === 'tree') && ancestors.has(file)) {
        if (!(await compare(before?.sha, entry.sha, `${file}/`))) return false;
      } else {
        const expected = changes.get(file);
        if (
          expected?.deleted ||
          entry.type !== 'blob' ||
          expected?.sha !== entry.sha ||
          expected.mode !== entry.mode ||
          before?.sha !== expected.previous?.sha ||
          before?.mode !== expected.previous?.mode
        )
          return false;
        changes.delete(file);
      }
    }
    for (const [name, before] of previous) {
      const file = `${prefix}${name}`;
      if (before.type === 'tree' && ancestors.has(file)) {
        if (!(await compare(before.sha, undefined, `${file}/`))) return false;
        continue;
      }
      const expected = changes.get(file);
      if (!expected?.deleted || expected.previous?.sha !== before.sha || expected.previous?.mode !== before.mode)
        return false;
      changes.delete(file);
    }
    return true;
  }
  return (await compare(parentTree, branchTree)) && changes.size === 0;
}

export async function publishContribution(
  target: PushTarget,
  commit: ContributionCommit,
  title: string,
  body: string,
  confirmLocal: () => void,
  api: Api = contributionGitHubApi,
): Promise<string> {
  const { repository, pushRepository, baseBranch, baseCommit } = target;
  const fork = !sameRepository(repository, pushRepository);
  const head = fork ? `${pushRepository.split('/')[0]}:${commit.branch}` : commit.branch;
  const gitRepo = `repos/${pushRepository}/git`;
  const ref = `refs/heads/${commit.branch}`;
  const refLookup = `${gitRepo}/ref/heads/${commit.branch}`;
  if (commit.branch === baseBranch) throw new CatalogError('The contribution branch cannot be the default branch.');
  type PullRequest = {
    html_url: string;
    head: { ref: string; sha: string; repo: { full_name: string } | null };
    base: { ref: string };
  };
  type Ref = { object: { sha: string } };
  async function verifyBranch(existing: Ref) {
    if (!OBJECT_ID.test(existing.object.sha)) throw new CatalogError('Cannot verify the existing contribution branch.');
    const uploaded = await api<GitCommit>(`${gitRepo}/commits/${existing.object.sha}`);
    const parent = uploaded.parents.length === 1 ? uploaded.parents[0].sha : '';
    if (parent === baseCommit && uploaded.tree.sha === commit.tree) return;
    if (parent !== baseCommit && OBJECT_ID.test(parent)) {
      const previous = await api<GitCommit>(`${gitRepo}/commits/${parent}`);
      if (await matchesContributionPatch(api, gitRepo, previous.tree.sha, uploaded.tree.sha, commit.files)) return;
    }
    throw new CatalogError(
      `The existing branch ${pushRepository}:${commit.branch} does not match this contribution. It was not changed.`,
    );
  }
  function pullUrl(value: string) {
    if (!value.startsWith(`https://github.com/${repository}/pull/`) || !/^\d+$/.test(value.split('/').at(-1) ?? '')) {
      throw new CatalogError('GitHub did not return a verifiable pull request URL.');
    }
    return value;
  }
  async function findPullRequest() {
    const params = new URLSearchParams({
      head: `${pushRepository.split('/')[0]}:${commit.branch}`,
      base: baseBranch,
      state: 'all',
      per_page: '100',
    });
    const requests = await api<PullRequest[]>(`repos/${repository}/pulls?${params}`);
    return requests.find(
      (pr) =>
        sameRepository(pr.head.repo?.full_name, pushRepository) &&
        pr.head.ref === commit.branch &&
        pr.base.ref === baseBranch,
    );
  }
  let branchAvailable = false;
  try {
    confirmLocal();
    await preparePushRepository(target, api);
    const current = await contributionBase(repository, api);
    if (current.baseBranch !== baseBranch || current.baseCommit !== baseCommit) {
      throw new CatalogError('The catalog base changed. Review the contribution again.', 'STALE_SOURCE');
    }
    const existing = await optional<Ref>(api, refLookup);
    const prior = await findPullRequest();
    if (prior) {
      await verifyBranch({ object: { sha: prior.head.sha } });
      return pullUrl(prior.html_url);
    }
    if (existing) {
      await verifyBranch(existing);
      branchAvailable = true;
    } else {
      confirmLocal();
      // The Git data API can reference the upstream base in its fork network and create a ref atomically.
      // Use the same tree Git computed locally, and never update a ref that already exists.
      const entries: { path: string; mode: string; type: string; sha: string | null }[] = [];
      for (const file of commit.files) {
        if (file.deleted) {
          entries.push({ path: file.path, mode: file.previous!.mode, type: 'blob', sha: null });
          continue;
        }
        const { sha } = await api<{ sha: string }>(`${gitRepo}/blobs`, 'POST', {
          encoding: 'base64',
          content: file.content.toString('base64'),
        });
        entries.push({ path: file.path, mode: file.executable ? '100755' : '100644', type: 'blob', sha });
      }
      const { sha: tree } = await api<{ sha: string }>(`${gitRepo}/trees`, 'POST', {
        base_tree: commit.baseTree,
        tree: entries,
      });
      if (tree !== commit.tree)
        throw new CatalogError('GitHub did not create the reviewed file tree. No branch was created.');
      const { sha } = await api<{ sha: string }>(`${gitRepo}/commits`, 'POST', {
        message: title,
        tree,
        parents: [baseCommit],
      });
      if (!OBJECT_ID.test(sha)) throw new CatalogError('GitHub did not return a verifiable commit.');
      const latest = await contributionBase(repository, api);
      if (latest.baseBranch !== baseBranch || latest.baseCommit !== baseCommit) {
        throw new CatalogError(
          'The catalog base changed while sending files. No contribution branch was created. Review again.',
          'STALE_SOURCE',
        );
      }
      try {
        await api(`${gitRepo}/refs`, 'POST', { ref, sha });
      } catch (error) {
        const raced = await optional<Ref>(api, refLookup);
        if (!raced) throw error;
        await verifyBranch(raced);
      }
      branchAvailable = true;
    }
    try {
      const pr = await api<PullRequest>(`repos/${repository}/pulls`, 'POST', {
        title,
        body,
        head,
        base: baseBranch,
        draft: false,
        ...(fork ? { maintainer_can_modify: false } : {}),
      });
      return pullUrl(pr.html_url);
    } catch (error) {
      const raced = await findPullRequest();
      if (!raced) throw error;
      await verifyBranch({ object: { sha: raced.head.sha } });
      return pullUrl(raced.html_url);
    }
  } catch (error) {
    if (!branchAvailable) throw error;
    throw new CatalogError(
      `Contribution branch ${pushRepository}:${commit.branch} is available. The pull request could not be confirmed; retry the same proposal. ${error instanceof Error ? error.message : ''}`,
    );
  }
}
