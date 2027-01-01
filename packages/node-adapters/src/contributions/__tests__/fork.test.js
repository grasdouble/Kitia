import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { prepareContributionProposal, submitContributionProposal } from '@grasdouble/kitia-application/contributions';

import { createContributionAdapter, createContributionResolver } from '../index.js';

const run = promisify(execFile);
const request = { kind: 'skill', scope: 'project', mode: 'unmanaged', id: 'review' };
const pullRequest = 'https://github.com/acme/tools/pull/42';

function notFound(args) {
  const cmd = `gh ${args.join(' ')}`;
  return Object.assign(new Error(`Command failed: ${cmd}`), { cmd, stderr: 'gh: Not Found (HTTP 404)' });
}

// Bare repositories stand for the ones of GitHub, and `github` for what the API answers.
async function fixture(t, github = {}) {
  const root = await mkdtemp(join(tmpdir(), 'kitia-fork-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const working = join(root, 'working');
  const git = async (...args) => (await run('git', args)).stdout.trim();
  await git('init', '--quiet', '-b', 'main', working);
  await writeFile(join(working, 'README.md'), 'base\n');
  const identity = ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid'];
  const commit = async (message) => {
    await git('-C', working, 'add', '.');
    await git('-C', working, ...identity, 'commit', '--quiet', '-m', message);
  };
  await commit('base');
  const local = (name) => join(root, 'github', `${name}.git`);
  await mkdir(dirname(local('acme/tools')), { recursive: true });
  await git('clone', '--quiet', '--bare', working, local('acme/tools'));

  const state = { push: false, visibility: 'public', forkReady: 0, calls: [], waits: 0, pulls: [], ...github };
  const forkOf = (name) => ({
    full_name: name,
    visibility: state.visibility,
    default_branch: 'main',
    permissions: { push: state.forkPush ?? true },
    parent: { full_name: state.parent ?? 'acme/tools' },
  });
  const createFork = async (name) => {
    await mkdir(dirname(local(name)), { recursive: true });
    await git('clone', '--quiet', '--bare', local('acme/tools'), local(name));
    state.fork = name;
  };
  if (state.fork) await createFork(state.fork);
  const answers = {
    'repos/acme/tools': () => ({
      full_name: 'acme/tools',
      visibility: state.visibility,
      default_branch: 'main',
      permissions: { push: state.push },
      allow_forking: state.allowForking ?? true,
    }),
    user: () => ({ login: 'me', id: 7, name: 'Me Myself' }),
    graphql: () => {
      const nodes = state.fork ? [{ nameWithOwner: state.fork, parent: { nameWithOwner: 'acme/tools' } }] : [];
      return { data: { viewer: { repositories: { nodes, pageInfo: { hasNextPage: false, endCursor: null } } } } };
    },
    'repos/acme/tools/forks': async () => {
      if (state.refuseFork) throw notFound(['api', 'repos/acme/tools/forks']);
      await createFork('me/tools');
      await state.onFork?.();
      state.pending = state.forkReady;
      return forkOf('me/tools');
    },
  };
  const api = async (args) => {
    const answer = answers[args[1]];
    if (answer) return { stdout: JSON.stringify(await answer()) };
    if (state.fork && args[1] === `repos/${state.fork}` && !state.pending)
      return { stdout: JSON.stringify(forkOf(state.fork)) };
    if (state.pending) state.pending -= 1;
    throw notFound(args);
  };
  const runGithubCommand = async (args) => {
    state.calls.push(args);
    if (args[0] === 'api') return api(args);
    if (args[0] === 'auth') return { stdout: '' };
    assert.deepEqual(args.slice(0, 2), ['pr', args[1]]);
    if (args[1] === 'view') throw notFound(args);
    if (state.refusePull) throw notFound(args);
    state.pulls.push(args);
    return { stdout: pullRequest };
  };

  const url = 'https://github.com/acme/tools.git';
  const settings = {
    GIT_ALLOW_PROTOCOL: 'file',
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: `url.${pathToFileURL(join(root, 'github')).href}/.insteadOf`,
    GIT_CONFIG_VALUE_0: 'https://github.com/',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.invalid',
  };
  const previous = Object.fromEntries(Object.keys(settings).map((key) => [key, process.env[key]]));
  Object.assign(process.env, settings);
  t.after(() => {
    for (const [key, value] of Object.entries(previous))
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
  });

  const index = join(root, 'catalog.json');
  const source_ref = await git('--git-dir', local('acme/tools'), 'rev-parse', 'main');
  await writeFile(
    index,
    JSON.stringify({ catalog_version: 1, catalog_name: 'Team', source_repository: url, source_ref, resources: [] }),
  );
  const skill = join(root, 'project', '.agents/skills/review/SKILL.md');
  await mkdir(dirname(skill), { recursive: true });
  await writeFile(skill, '---\nname: review\ndescription: Review changes\n---\n# Review\n');
  const resolver = createContributionResolver({
    cwd: join(root, 'project'),
    home: join(root, 'home'),
    env: process.env,
    catalogDefinitions: { list: async () => [{ id: 'team', name: 'Team', url, setup: 'basic' }] },
    catalogIndex: { read: async () => ({ resources: [], unavailable: [] }) },
    indexFileFor: () => index,
    runGithubCommand,
  });
  const ports = createContributionAdapter({
    resolveRequest: resolver.resolveRequest,
    runGithubCommand,
    wait: async () => {
      state.waits += 1;
    },
  });
  const branches = async (name) =>
    (await git('--git-dir', local(name), 'branch', '--list', 'kitia/*', '--format=%(refname:short)'))
      .split('\n')
      .filter(Boolean);
  const advance = async () => {
    await writeFile(join(working, 'README.md'), 'moved\n');
    await commit('moved');
    await git('-C', working, 'push', '--quiet', local('acme/tools'), 'main');
  };
  // Someone else changes the branch of a proposal.
  const amend = async (name, branch) => {
    const other = join(root, `other-${name.replace('/', '-')}`);
    await git('clone', '--quiet', '--branch', branch, local(name), other);
    await writeFile(join(other, 'extra.md'), 'Not reviewed\n');
    await git('-C', other, 'add', '.');
    await git('-C', other, ...identity, 'commit', '--quiet', '--amend', '-m', 'other');
    await git('-C', other, 'push', '--quiet', '--force', 'origin', branch);
  };
  const forksCreated = () => state.calls.filter((args) => args[1] === 'repos/acme/tools/forks').length;
  const send = (proposal, options = { confirmed: true }) => submitContributionProposal(proposal, ports, options);
  return {
    state,
    ports,
    skill,
    branches,
    advance,
    amend,
    forksCreated,
    log: (name, branch, format) => git('--git-dir', local(name), 'log', '-1', `--format=${format}`, branch),
    show: (name, spec) => run('git', ['--git-dir', local(name), 'show', spec]).then(({ stdout }) => stdout),
    send,
    review: () => prepareContributionProposal(request, ports),
  };
}

test('a fork is announced by the review, and only created once the pull request is confirmed', async (t) => {
  const { state, ports, branches, forksCreated, review, send } = await fixture(t, { forkReady: 2 });
  const proposal = await review();
  const { plannedFork, pushRepository, pushRepositoryName, headOwner, visibility } = proposal.review;
  assert.deepEqual(
    { plannedFork, pushRepository, pushRepositoryName, headOwner, visibility },
    {
      plannedFork: true,
      pushRepository: 'https://github.com/me/tools.git',
      pushRepositoryName: 'me/tools',
      headOwner: 'me',
      visibility: 'public',
    },
  );
  await ports.describe(proposal);
  assert.equal((await send(proposal, {})).reason, 'confirmation-required');
  assert.equal((await send({ ...proposal, previewOnly: true })).reason, 'preview-only');
  assert.equal(forksCreated(), 0);

  assert.deepEqual(await send(proposal), { submitted: true, pullRequest: { url: pullRequest } });
  assert.equal(forksCreated(), 1);
  assert.equal(state.waits, 2, 'waits until GitHub has made the fork');
  const [branch] = await branches('me/tools');
  assert.match(branch, /^kitia\/contribute-[\da-f]{32}$/);
  assert.deepEqual(await branches('acme/tools'), []);
  const [pull] = state.pulls;
  assert.equal(pull[pull.indexOf('--repo') + 1], 'acme/tools');
  assert.equal(pull[pull.indexOf('--head') + 1], `me:${branch}`);
  assert.ok(pull.includes('--no-maintainer-edit'));
});

test('a retry after a refused pull request reuses the fork and its branch', async (t) => {
  const { state, branches, forksCreated, review, send } = await fixture(t, { refusePull: true });
  await assert.rejects(send(await review()), (error) => {
    assert.match(
      error.message,
      /^Contribution branch me\/tools:kitia\/contribute-[\da-f]{32} is available\. The pull request could not be confirmed; retry the same proposal\. GitHub rejected the contribution request \(HTTP 404, repos\/acme\/tools\/pulls\)\./,
    );
    return true;
  });
  const pushed = await branches('me/tools');
  assert.equal(pushed.length, 1);
  state.refusePull = false;
  const again = await review();
  assert.equal(again.review.plannedFork, false);
  assert.equal((await send(again)).submitted, true);
  assert.deepEqual(await branches('me/tools'), pushed);
  assert.equal(forksCreated(), 1);
});

test('a retry reuses the branch when the catalog moved meanwhile, unless the branch holds something else', async (t) => {
  for (const push of [false, true]) {
    const { state, advance, branches, review, send, amend } = await fixture(t, { push, refusePull: true });
    const target = push ? 'acme/tools' : 'me/tools';
    await assert.rejects(send(await review()), /is available\. The pull request could not be confirmed/);
    const pushed = await branches(target);
    await advance();
    state.refusePull = false;
    assert.equal((await send(await review())).submitted, true);
    assert.deepEqual(await branches(target), pushed);
    const [pull] = state.pulls;
    assert.equal(pull[pull.indexOf('--head') + 1], push ? pushed[0] : `me:${pushed[0]}`);

    await amend(target, pushed[0]);
    await assert.rejects(send(await review()), { code: 'branch-conflict' });
  }
});

test('an existing fork is used, also when it was renamed', async (t) => {
  for (const fork of ['me/tools', 'me/renamed']) {
    const { branches, forksCreated, review, send } = await fixture(t, { fork });
    const proposal = await review();
    assert.deepEqual([proposal.review.pushRepositoryName, proposal.review.plannedFork], [fork, false]);
    assert.equal((await send(proposal)).submitted, true);
    assert.equal((await branches(fork)).length, 1);
    assert.equal(forksCreated(), 0);
  }
});

test('write access needs no fork', async (t) => {
  const { state, branches, forksCreated, review, send } = await fixture(t, { push: true });
  const proposal = await review();
  assert.equal(proposal.review.plannedFork, false);
  assert.equal(proposal.review.pushRepository, proposal.review.repository);
  assert.equal((await send(proposal)).submitted, true);
  assert.equal((await branches('acme/tools')).length, 1);
  assert.equal(forksCreated(), 0);
  assert.ok(!state.pulls[0].includes('--no-maintainer-edit'));
});

test('what cannot be forked or verified is refused by the review', async (t) => {
  for (const [github, message] of [
    [{ allowForking: false }, /^Cannot create a fork with verified visibility for acme\/tools\. Request write access/],
    [{ visibility: 'internal' }, /^Cannot create a fork with verified visibility/],
    [{ visibility: 'unknown' }, /^Cannot verify the GitHub repository visibility\. Nothing was sent\.$/],
    [{ fork: 'me/tools', forkPush: false }, /^Cannot verify write access, ancestry, or visibility of me\/tools\./],
    [{ fork: 'someone/tools' }, /^Cannot verify the account owning the catalog fork\.$/],
  ]) {
    const { forksCreated, review } = await fixture(t, github);
    await assert.rejects(review(), { message });
    assert.equal(forksCreated(), 0);
  }
});

test('nothing is forked for a proposal that changed, and a fork that fails is told', async (t) => {
  const changed = await fixture(t);
  const stale = await changed.review();
  await writeFile(changed.skill, '# Changed\n');
  assert.deepEqual(await changed.send(stale), { submitted: false, reason: 'stale-review' });
  assert.equal(changed.forksCreated(), 0);

  const refused = await fixture(t, { refuseFork: true });
  await assert.rejects(refused.send(await refused.review()), {
    message:
      'GitHub rejected the contribution request (HTTP 404, repos/acme/tools/forks). Verify the active gh account and repository permissions.',
  });

  const slow = await fixture(t, { forkReady: 99 });
  await assert.rejects(slow.send(await slow.review()), {
    message: 'Fork me/tools is not ready. Review the contribution again after GitHub finishes creating it.',
  });
  assert.equal(slow.state.waits, 5);
  assert.deepEqual(await slow.branches('me/tools'), []);
});

test('a catalog that moves while the fork is created stops the proposal, and says so', async (t) => {
  const { state, advance, branches, review, send } = await fixture(t);
  state.onFork = advance;
  assert.deepEqual(await send(await review()), { submitted: false, reason: 'stale-review' });
  assert.deepEqual(await branches('me/tools'), []);
});

test('the commit is of the GitHub account, and the local Git settings do not change what was reviewed', async (t) => {
  const { skill, branches, log, show, review, send } = await fixture(t, { push: true });
  const hooks = await mkdtemp(join(tmpdir(), 'kitia-hooks-'));
  t.after(() => rm(hooks, { recursive: true, force: true }));
  await writeFile(join(hooks, 'pre-commit'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  const local = { 'core.hooksPath': hooks, 'core.autocrlf': 'input', 'commit.gpgSign': 'true' };
  const added = Object.entries(local).flatMap(([key, value], index) => [
    [`GIT_CONFIG_KEY_${index + 1}`, key],
    [`GIT_CONFIG_VALUE_${index + 1}`, value],
  ]);
  Object.assign(process.env, Object.fromEntries(added), { GIT_CONFIG_COUNT: '4' });
  t.after(() => added.forEach(([key]) => delete process.env[key]));

  const text = '---\r\nname: review\r\ndescription: Review changes\r\n---\r\n# Review\r\n';
  await writeFile(skill, text);
  assert.equal((await send(await review())).submitted, true);
  const [branch] = await branches('acme/tools');
  const person = 'Me Myself <7+me@users.noreply.github.com>';
  assert.equal(await log('acme/tools', branch, '%an <%ae>|%cn <%ce>'), `${person}|${person}`);
  assert.equal(await show('acme/tools', `${branch}:skills/review/SKILL.md`), text);
});
