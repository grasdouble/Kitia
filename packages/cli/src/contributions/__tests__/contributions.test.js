import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

import { createContributionCommands, previewContributionCommand, submitContributionCommand } from '../index.js';

const run = promisify(execFile);

test('CLI preview-only reviews an unmanaged artifact without publishing', async () => {
  let published = false;
  const ports = {
    inspect: async () => ({
      files: [{ path: 'SKILL.md', change: 'add' }],
      findings: [],
      repository: 'owner/repo',
      base: 'a'.repeat(40),
    }),
    publish: async () => {
      published = true;
    },
  };
  const proposal = await previewContributionCommand(
    { kind: 'skill', scope: 'project', mode: 'unmanaged', id: 'review' },
    ports,
  );
  assert.deepEqual(await submitContributionCommand(proposal, ports, { confirmed: true }), {
    submitted: false,
    reason: 'preview-only',
  });
  assert.equal(published, false);
});

test('CLI command factory uses filesystem/GitHub adapters for a no-remote-effects preview', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-cli-proposal-'));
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
    await writeFile(gh, '#!/bin/sh\nexit 0\n');
    await chmod(gh, 0o755);
    const commands = createContributionCommands({
      ghCommand: gh,
      resolveRequest: async () => ({
        directory: source,
        repository: remote,
        repositoryName: 'acme/repo',
        baseBranch: 'main',
        base: stdout.trim(),
      }),
    });
    const proposal = await commands.preview({ kind: 'skill', scope: 'project', mode: 'unmanaged', id: 'review' });
    assert.equal(proposal.review.files[0].text, '# Review\n');
    assert.equal((await commands.submit(proposal, { confirmed: true })).reason, 'preview-only');
    assert.equal((await run('git', ['ls-remote', '--heads', remote])).stdout.includes('kitia/contribute-'), false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
