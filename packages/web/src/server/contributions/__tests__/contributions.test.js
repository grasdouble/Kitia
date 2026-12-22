import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

import { createContributionHandlers } from '../index.js';

const run = promisify(execFile);

async function withGitIdentity(callback) {
  const keys = ['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL'];
  const previous = keys.map((key) => process.env[key]);
  Object.assign(process.env, {
    GIT_AUTHOR_NAME: 'Kitia Test',
    GIT_AUTHOR_EMAIL: 'kitia-test@example.invalid',
    GIT_COMMITTER_NAME: 'Kitia Test',
    GIT_COMMITTER_EMAIL: 'kitia-test@example.invalid',
  });
  try {
    return await callback();
  } finally {
    keys.forEach((key, index) => {
      if (previous[index] === undefined) delete process.env[key];
      else process.env[key] = previous[index];
    });
  }
}

test('Web server preview is read-only and confirmed submit uses the GitHub command port', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-web-proposal-'));
  try {
    const source = join(root, 'artifact');
    const working = join(root, 'working');
    const remote = join(root, 'target.git');
    await mkdir(source);
    await mkdir(working);
    await writeFile(join(source, 'SKILL.md'), '# Review\n');
    await run('git', ['init', '-b', 'main', working]);
    await run('git', ['-C', working, 'config', 'user.email', 'test@example.invalid']);
    await run('git', ['-C', working, 'config', 'user.name', 'Test']);
    await writeFile(join(working, 'README.md'), 'base\n');
    await run('git', ['-C', working, 'add', '.']);
    await run('git', ['-C', working, 'commit', '-m', 'base']);
    await run('git', ['clone', '--bare', working, remote]);
    const { stdout } = await run('git', ['-C', working, 'rev-parse', 'HEAD']);
    const handlers = createContributionHandlers({
      runGithubCommand: async (args) => ({
        stdout: args[0] === 'pr' ? 'https://github.com/acme/repo/pull/42' : '',
        stderr: '',
      }),
      resolveRequest: async () => ({
        directory: source,
        repository: remote,
        repositoryName: 'acme/repo',
        baseBranch: 'main',
        base: stdout.trim(),
      }),
    });
    const proposal = await handlers.preview({ kind: 'skill', scope: 'project', mode: 'unmanaged', id: 'review' });
    assert.equal(proposal.review.files[0].path, 'SKILL.md');
    assert.equal((await handlers.submit({ proposal, confirmed: false })).reason, 'confirmation-required');
    const submitted = await withGitIdentity(() => handlers.submit({ proposal, confirmed: true }));
    assert.equal(submitted.pullRequest.url, 'https://github.com/acme/repo/pull/42');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
