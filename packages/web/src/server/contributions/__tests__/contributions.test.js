import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

import { createContributionHandlers } from '../index.js';

const run = promisify(execFile);

test('Web server preview is read-only and confirmed submit uses the GitHub CLI adapter', async () => {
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
    const gh = join(root, 'gh');
    await writeFile(gh, '#!/bin/sh\nif [ "$1" = "pr" ]; then echo https://github.com/acme/repo/pull/42; fi\n');
    await chmod(gh, 0o755);
    const handlers = createContributionHandlers({
      ghCommand: gh,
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
    const submitted = await handlers.submit({ proposal, confirmed: true });
    assert.equal(submitted.pullRequest.url, 'https://github.com/acme/repo/pull/42');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
