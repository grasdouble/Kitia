import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

import { prepareContributionProposal, submitContributionProposal } from '@grasdouble/kitia-application/contributions';

import { createContributionAdapter } from '../index.js';

const run = promisify(execFile);

async function gitFixture(prefix) {
  const root = await mkdtemp(join(tmpdir(), prefix));
  const working = join(root, 'working');
  const remote = join(root, 'target.git');
  await mkdir(working);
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
  return { root, remote, base: stdout.trim(), gh };
}

test('filesystem review and GitHub CLI publisher create a branch and pull request without a live GitHub session', async () => {
  const fixture = await gitFixture('kitia-proposal-');
  try {
    const source = join(fixture.root, 'artifact');
    await mkdir(source);
    await writeFile(join(source, 'SKILL.md'), '# Review\n');
    const adapter = createContributionAdapter({
      ghCommand: fixture.gh,
      resolveRequest: async () => ({
        directory: source,
        repository: fixture.remote,
        repositoryName: 'acme/repo',
        baseBranch: 'main',
        base: fixture.base,
      }),
    });
    const request = { kind: 'skill', scope: 'project', mode: 'unmanaged', id: 'review' };
    const review = await adapter.inspect(request);
    assert.equal(review.files[0].text, '# Review\n');
    const result = await adapter.publish({ request, review, title: 'feat(skill): add review', body: 'Review this' });
    assert.equal(result.url, 'https://github.com/acme/repo/pull/42');
    const { stdout } = await run('git', ['ls-remote', '--heads', fixture.remote]);
    assert.match(stdout, /refs\/heads\/kitia\/contribute-/);
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test('submission refuses a changed local artifact after review without creating remote state', async () => {
  const fixture = await gitFixture('kitia-stale-proposal-');
  try {
    const source = join(fixture.root, 'artifact');
    await mkdir(source);
    await writeFile(join(source, 'SKILL.md'), '# Review\n');
    const ports = createContributionAdapter({
      ghCommand: fixture.gh,
      resolveRequest: async () => ({
        directory: source,
        repository: fixture.remote,
        repositoryName: 'acme/repo',
        baseBranch: 'main',
        base: fixture.base,
      }),
    });
    const request = { kind: 'skill', scope: 'project', mode: 'unmanaged', id: 'review' };
    const proposal = await prepareContributionProposal(request, ports);
    await writeFile(join(source, 'SKILL.md'), '# Changed after review\n');
    assert.deepEqual(await submitContributionProposal(proposal, ports, { confirmed: true }), {
      submitted: false,
      reason: 'stale-review',
    });
    const { stdout } = await run('git', ['ls-remote', '--heads', fixture.remote]);
    assert.equal(stdout.includes('kitia/contribute-'), false);
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test('native plugin package add includes the package tree and an isolated marketplace manifest entry', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-plugin-proposal-'));
  try {
    const packageRoot = join(root, 'editable-plugin');
    await mkdir(join(packageRoot, '.claude-plugin'), { recursive: true });
    await writeFile(join(packageRoot, '.claude-plugin', 'plugin.json'), '{"name":"review","version":"1.0.0"}\n');
    await writeFile(join(packageRoot, 'README.md'), 'Reviewed package\n');
    const adapter = createContributionAdapter({
      ghCommand: '/usr/bin/true',
      resolveRequest: async () => ({
        directory: packageRoot,
        repository: 'https://github.com/acme/tools.git',
        repositoryName: 'acme/tools',
        baseBranch: 'main',
        base: 'a'.repeat(40),
        repositoryPath: 'plugins/review',
        client: 'claude',
        pluginVersion: '1.0.0',
        marketplaceManifest: {
          path: '.claude-plugin/marketplace.json',
          value: { name: 'team-tools', owner: { name: 'Team' }, plugins: [] },
        },
      }),
    });
    const review = await adapter.inspect({
      kind: 'plugin',
      mode: 'add',
      packagePath: 'plugins/review',
      pluginName: 'review',
    });
    assert.deepEqual(review.files.map(({ path }) => path).sort(), [
      '.claude-plugin/marketplace.json',
      'plugins/review/.claude-plugin/plugin.json',
      'plugins/review/README.md',
    ]);
    const marketplace = JSON.parse(review.files.find(({ path }) => path === '.claude-plugin/marketplace.json').text);
    assert.deepEqual(marketplace.plugins, [{ name: 'review', source: './plugins/review' }]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('native plugin update preserves marketplace source and unrelated entry metadata while updating explicit version', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-plugin-update-'));
  try {
    const packageRoot = join(root, 'editable-plugin');
    await mkdir(join(packageRoot, '.claude-plugin'), { recursive: true });
    await writeFile(
      join(packageRoot, '.claude-plugin', 'plugin.json'),
      JSON.stringify({ name: 'review', version: '2.0.0' }),
    );
    const existing = {
      name: 'review',
      source: './plugins/review',
      version: '1.0.0',
      description: 'keep',
      future: true,
    };
    const adapter = createContributionAdapter({
      ghCommand: '/usr/bin/true',
      resolveRequest: async () => ({
        directory: packageRoot,
        repository: 'https://github.com/acme/tools.git',
        repositoryName: 'acme/tools',
        baseBranch: 'main',
        base: 'a'.repeat(40),
        repositoryPath: 'plugins/review',
        client: 'claude',
        pluginVersion: '2.0.0',
        marketplaceManifest: {
          path: '.claude-plugin/marketplace.json',
          value: { name: 'team-tools', owner: { name: 'Team' }, plugins: [existing] },
        },
      }),
    });
    const review = await adapter.inspect({
      kind: 'plugin',
      mode: 'update',
      packagePath: 'plugins/review',
      pluginName: 'review',
    });
    const marketplace = JSON.parse(review.files.find(({ path }) => path === '.claude-plugin/marketplace.json').text);
    assert.deepEqual(marketplace.plugins, [{ ...existing, version: '2.0.0' }]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('installed skill review includes locked ignored files but excludes new ignored companions', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-installed-proposal-'));
  try {
    const source = join(root, 'skill');
    await mkdir(source);
    await run('git', ['init', source]);
    await writeFile(join(source, '.gitignore'), 'scratch.txt\n');
    await writeFile(join(source, 'SKILL.md'), '---\nname: review\n---\n');
    await writeFile(join(source, 'locked.md'), 'locally edited\n');
    await writeFile(join(source, 'scratch.txt'), 'new ignored companion\n');
    const adapter = createContributionAdapter({
      ghCommand: '/usr/bin/true',
      resolveRequest: async () => ({
        directory: source,
        repository: 'https://github.com/acme/skills.git',
        repositoryName: 'acme/skills',
        baseBranch: 'main',
        base: 'a'.repeat(40),
        baseline: { 'SKILL.md': { digest: 'baseline-entry' }, 'locked.md': { digest: 'locked-baseline' } },
      }),
    });
    const review = await adapter.inspect({
      kind: 'skill',
      scope: 'project',
      mode: 'installed',
      installation: { verified: true, changed: true },
    });
    assert.deepEqual(review.files.map(({ path, change }) => [path, change]).sort(), [
      ['.gitignore', 'add'],
      ['SKILL.md', 'modify'],
      ['locked.md', 'modify'],
    ]);
    assert.equal(
      review.files.some(({ path }) => path === 'scratch.txt'),
      false,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
