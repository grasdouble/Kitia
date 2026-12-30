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
  const githubCalls = [];
  return {
    root,
    remote,
    base: stdout.trim(),
    githubCalls,
    runGithubCommand: async (args) => {
      githubCalls.push(args);
      return { stdout: args[0] === 'pr' ? 'https://github.com/acme/repo/pull/42' : '', stderr: '' };
    },
  };
}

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

test('filesystem review and GitHub command port create a branch and pull request without a live GitHub session', async () => {
  const fixture = await gitFixture('kitia-proposal-');
  try {
    const source = join(fixture.root, 'artifact');
    await mkdir(source);
    await writeFile(join(source, 'SKILL.md'), '# Review\n');
    const adapter = createContributionAdapter({
      runGithubCommand: fixture.runGithubCommand,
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
    const result = await withGitIdentity(() =>
      adapter.publish({ request, review, title: 'feat(skill): add review', body: 'Review this' }),
    );
    assert.equal(result.url, 'https://github.com/acme/repo/pull/42');
    assert.ok(fixture.githubCalls.some(([commandName, action]) => commandName === 'pr' && action === 'create'));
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
      runGithubCommand: fixture.runGithubCommand,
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

for (const kind of ['skill', 'plugin']) {
  test(`${kind} contributions block secret filenames and binary content before publication`, async (t) => {
    const fixture = await gitFixture('kitia-secret-proposal-');
    t.after(() => rm(fixture.root, { recursive: true, force: true }));
    const directory = join(fixture.root, 'artifact');
    await mkdir(join(directory, 'config'), { recursive: true });
    const marker = 'fixture-value-not-a-credential';
    await writeFile(join(directory, 'credentials.json'), '{}\n');
    await writeFile(join(directory, 'config', '.npmrc'), 'registry=fixture.invalid\n');
    await writeFile(join(directory, 'config', '.env.example'), 'EXAMPLE=placeholder\n');
    await writeFile(join(directory, 'binary.dat'), Buffer.from(`\xfftoken: "${marker}"`, 'latin1'));
    await writeFile(join(directory, 'wide.dat'), Buffer.from(`token: "${marker}"`, 'utf16le'));
    await writeFile(join(directory, 'innocent.dat'), Buffer.from([0, 0xff, 0x7f]));
    const plugin = kind === 'plugin';
    const request = plugin
      ? {
          kind,
          mode: 'add',
          client: 'claude',
          marketplace: 'team',
          packagePath: 'plugins/review',
          pluginName: 'review',
        }
      : { kind, mode: 'installed', scope: 'project', id: 'review', installation: { verified: true, changed: true } };
    if (plugin) {
      await mkdir(join(directory, '.claude-plugin'));
      await writeFile(join(directory, '.claude-plugin', 'plugin.json'), '{"name":"review","version":"1.0.0"}');
    } else await writeFile(join(directory, 'SKILL.md'), '# Review\n');
    const context = {
      directory,
      repository: fixture.remote,
      repositoryName: 'acme/repo',
      baseBranch: 'main',
      base: fixture.base,
      repositoryPath: plugin ? 'plugins/review' : 'skills/review',
      baseline: plugin
        ? {}
        : {
            'credentials.json': { digest: 'previous-reviewed-content' },
            'config/.npmrc': { digest: 'previous-reviewed-content' },
            '.netrc': { digest: 'removed-reviewed-content' },
          },
      ...(plugin && {
        client: 'claude',
        marketplaceManifest: {
          path: '.claude-plugin/marketplace.json',
          value: { plugins: [] },
          text: '{"plugins":[]}',
        },
      }),
    };
    const ports = createContributionAdapter({
      resolveRequest: async () => context,
      runGithubCommand: fixture.runGithubCommand,
    });
    const review = await ports.inspect(request);
    const flagged = ['binary.dat', 'config/.npmrc', 'credentials.json', 'wide.dat'].map(
      (path) => `${context.repositoryPath}/${path}`,
    );
    assert.deepEqual(
      review.findings.map(({ path, code, blocking }) => [path, code, blocking]).sort(),
      flagged.map((path) => [path, 'secret', true]),
    );
    for (const file of review.files.filter(({ path }) => flagged.includes(path))) {
      assert.equal(file.text, null);
      assert.equal(file.bytes, undefined);
    }
    assert.ok(review.files.find(({ path }) => path.endsWith('/innocent.dat')).bytes);
    if (!plugin) assert.equal(review.files.find(({ path }) => path.endsWith('/.netrc')).change, 'delete');
    await assert.rejects(prepareContributionProposal(request, ports), { code: 'blocked-review' });
    const proposal = { request, review, title: 'feat: add review' };
    assert.deepEqual(await submitContributionProposal(proposal, ports, { confirmed: true }), {
      submitted: false,
      reason: 'blocked-review',
    });
    assert.throws(() => ports.publish(proposal));
    assert.deepEqual(fixture.githubCalls, []);
    assert.equal((await run('git', ['ls-remote', '--heads', fixture.remote, 'kitia/contribute-*'])).stdout, '');
  });
}

const link = 'See https://example.com/docs and http://localhost:3000';
const linkedArtifacts = {
  skill: { path: 'SKILL.md', contents: (text) => `# Review\n${text}\n` },
  agent: { path: 'review.md', contents: (text) => `# Review\n${text}\n` },
  instruction: { path: 'review.md', contents: (text) => `# Review\n${text}\n` },
  plugin: {
    path: '.claude-plugin/plugin.json',
    contents: (text) => JSON.stringify({ name: 'review', version: '1.0.0', description: text }),
  },
};

for (const [kind, { path, contents }] of Object.entries(linkedArtifacts)) {
  test(`${kind} contributions accept web addresses, and still block a secret beside one`, async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'kitia-linked-proposal-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const plugin = kind === 'plugin';
    const repositoryPath = plugin ? 'plugins/review' : 'resources';
    if (plugin) await mkdir(join(directory, '.claude-plugin'));
    const request = plugin
      ? { kind, mode: 'add', client: 'claude', marketplace: 'team', packagePath: repositoryPath, pluginName: 'review' }
      : { kind, mode: 'unmanaged', scope: 'project', id: 'review' };
    const ports = createContributionAdapter({
      runGithubCommand: async () => ({ stdout: '', stderr: '' }),
      resolveRequest: async () => ({
        directory,
        repository: 'https://github.com/acme/tools.git',
        repositoryName: 'acme/tools',
        baseBranch: 'main',
        base: 'a'.repeat(40),
        repositoryPath,
        ...(plugin && {
          client: 'claude',
          marketplaceManifest: {
            path: '.claude-plugin/marketplace.json',
            value: { plugins: [] },
            text: '{"plugins":[]}',
          },
        }),
      }),
    });

    await writeFile(join(directory, path), contents(link));
    const { review } = await prepareContributionProposal(request, ports);
    assert.deepEqual(review.findings, []);
    assert.equal(review.files.find((file) => file.path === `${repositoryPath}/${path}`).text, contents(link));

    for (const secret of [`ghp_${'a'.repeat(36)}`, 'https://bob:hunter2hunter2@host.example/repo.git']) {
      await writeFile(join(directory, path), contents(`${link} ${secret}`));
      await assert.rejects(prepareContributionProposal(request, ports), {
        code: 'blocked-review',
        findings: [{ code: 'secret', path: `${repositoryPath}/${path}`, blocking: true }],
      });
    }
  });
}

test('native plugin package add includes the package tree and an isolated marketplace manifest entry', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-plugin-proposal-'));
  try {
    const packageRoot = join(root, 'editable-plugin');
    await mkdir(join(packageRoot, '.claude-plugin'), { recursive: true });
    await writeFile(join(packageRoot, '.claude-plugin', 'plugin.json'), '{"name":"review","version":"1.0.0"}\n');
    await writeFile(join(packageRoot, 'README.md'), 'Reviewed package\n');
    const adapter = createContributionAdapter({
      runGithubCommand: async () => ({ stdout: '', stderr: '' }),
      resolveRequest: async () => ({
        directory: packageRoot,
        repository: 'https://github.com/acme/tools.git',
        repositoryName: 'acme/tools',
        baseBranch: 'main',
        base: 'a'.repeat(40),
        repositoryPath: 'plugins/review',
        client: 'claude',
        marketplaceManifest: {
          path: '.claude-plugin/marketplace.json',
          value: { name: 'team-tools', owner: { name: 'Team' }, plugins: [] },
          text: '{"name":"team-tools","owner":{"name":"Team"},"plugins":[]}',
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
    assert.deepEqual(marketplace.plugins, [{ name: 'review', source: './plugins/review', version: '1.0.0' }]);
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
      runGithubCommand: async () => ({ stdout: '', stderr: '' }),
      resolveRequest: async () => ({
        directory: packageRoot,
        repository: 'https://github.com/acme/tools.git',
        repositoryName: 'acme/tools',
        baseBranch: 'main',
        base: 'a'.repeat(40),
        repositoryPath: 'plugins/review',
        client: 'claude',
        marketplaceManifest: {
          path: '.claude-plugin/marketplace.json',
          value: { name: 'team-tools', owner: { name: 'Team' }, plugins: [existing] },
          text: JSON.stringify({ name: 'team-tools', owner: { name: 'Team' }, plugins: [existing] }),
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
      runGithubCommand: async () => ({ stdout: '', stderr: '' }),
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

test('a review tells its patches and what the rules left out, and publishes added files with their mode', async (t) => {
  const fixture = await gitFixture('kitia-described-proposal-');
  t.after(() => rm(fixture.root, { recursive: true, force: true }));
  const source = join(fixture.root, 'artifact');
  await mkdir(join(source, 'node_modules'), { recursive: true });
  await writeFile(join(source, 'SKILL.md'), '# Review\n');
  await writeFile(join(source, 'run.sh'), '#!/bin/sh\n');
  await chmod(join(source, 'run.sh'), 0o755);
  await writeFile(join(source, 'notes.md'), 'Mine.\n');
  await writeFile(join(source, 'node_modules', 'dependency.js'), '');
  const ports = createContributionAdapter({
    runGithubCommand: fixture.runGithubCommand,
    resolveRequest: async () => ({
      directory: source,
      repository: fixture.remote,
      repositoryName: 'acme/repo',
      baseBranch: 'main',
      base: fixture.base,
      repositoryPath: 'skills/review',
    }),
  });
  const request = { kind: 'skill', scope: 'project', mode: 'unmanaged', id: 'review', exclude: ['notes.md'] };
  const proposal = await prepareContributionProposal(request, ports);
  // Windows keeps no executable bit, so Kitia cannot read one there.
  const mode = process.platform === 'win32' ? '100644' : '100755';
  const { patches, excluded } = await ports.describe(proposal);
  assert.deepEqual(excluded, ['node_modules']);
  assert.deepEqual([...patches.keys()].sort(), ['skills/review/SKILL.md', 'skills/review/run.sh']);
  assert.match(patches.get('skills/review/run.sh'), new RegExp(`new file mode ${mode}[\\s\\S]*\\+#!/bin/sh`));
  assert.match((await run('git', ['ls-remote', '--heads', fixture.remote])).stdout, /^\S+\trefs\/heads\/main\n$/);

  await withGitIdentity(() => submitContributionProposal(proposal, ports, { confirmed: true }));
  const branch = (await run('git', ['--git-dir', fixture.remote, 'branch', '--list', 'kitia/*'])).stdout.trim();
  const { stdout } = await run('git', ['--git-dir', fixture.remote, 'ls-tree', '-r', branch, 'skills']);
  assert.deepEqual(
    stdout
      .trim()
      .split('\n')
      .map((line) => [line.slice(0, 6), line.split('\t')[1]]),
    [
      ['100644', 'skills/review/SKILL.md'],
      [mode, 'skills/review/run.sh'],
    ],
  );
});

test('a blocked review can be shown, and neither submitted nor published', async (t) => {
  const fixture = await gitFixture('kitia-blocked-proposal-');
  t.after(() => rm(fixture.root, { recursive: true, force: true }));
  const source = join(fixture.root, 'artifact');
  await mkdir(source);
  await writeFile(join(source, 'SKILL.md'), '# Review\n');
  const context = {
    directory: source,
    repository: fixture.remote,
    repositoryName: 'acme/repo',
    baseBranch: 'main',
    base: fixture.base,
    repositoryPath: 'skills/review',
    problem: 'The catalog already contains skills/review. Nothing can be overwritten.',
  };
  const ports = createContributionAdapter({
    runGithubCommand: fixture.runGithubCommand,
    resolveRequest: async () => context,
  });
  const request = { kind: 'skill', scope: 'project', mode: 'unmanaged', id: 'review' };
  await assert.rejects(prepareContributionProposal(request, ports), { code: 'blocked-review' });
  const proposal = await prepareContributionProposal(request, ports, { keepBlocked: true });
  assert.equal(proposal.review.findings[0].message, context.problem);
  assert.deepEqual(await ports.describe(proposal), { patches: new Map(), excluded: [] });
  assert.equal((await submitContributionProposal(proposal, ports, { confirmed: true })).reason, 'blocked-review');
  assert.throws(() => ports.publish(proposal), { code: 'stale-review' });
  assert.deepEqual(fixture.githubCalls, []);
});

test('the changes of an installed skill can leave files out, which are then not deletions', async (t) => {
  const fixture = await gitFixture('kitia-partial-proposal-');
  t.after(() => rm(fixture.root, { recursive: true, force: true }));
  const root = join(fixture.root, 'artifact');
  await mkdir(root);
  await writeFile(join(root, 'SKILL.md'), '# Edited\n');
  await writeFile(join(root, 'notes.md'), 'Edited\n');
  const adapter = createContributionAdapter({
    runGithubCommand: async () => ({ stdout: '', stderr: '' }),
    resolveRequest: async () => ({
      directory: root,
      repository: fixture.remote,
      repositoryName: 'acme/skills',
      baseBranch: 'main',
      base: fixture.base,
      baseline: Object.fromEntries(['SKILL.md', 'notes.md', 'old.md'].map((path) => [path, { digest: 'shipped' }])),
    }),
  });
  const request = {
    kind: 'skill',
    scope: 'project',
    mode: 'installed',
    installation: { verified: true, changed: true },
    exclude: ['notes.md', 'old.md'],
  };
  const review = await adapter.inspect(request);
  assert.deepEqual(
    review.files.map(({ path, change }) => [path, change]),
    [['SKILL.md', 'modify']],
  );
  // The same files are collected again before the proposal is sent.
  assert.equal(await adapter.isCurrent({ review }), true);
  await writeFile(join(root, 'SKILL.md'), '# Edited again\n');
  assert.equal(await adapter.isCurrent({ review }), false);
});

test('a proposal sent again after GitHub refused the pull request reuses the branch already pushed', async (t) => {
  const fixture = await gitFixture('kitia-retried-proposal-');
  t.after(() => rm(fixture.root, { recursive: true, force: true }));
  const source = join(fixture.root, 'artifact');
  await mkdir(source);
  await writeFile(join(source, 'SKILL.md'), '# Review\n');
  let refused = true;
  const ports = createContributionAdapter({
    runGithubCommand: async (args) => {
      if (args[0] === 'pr' && refused) throw new Error('pull request create failed');
      return fixture.runGithubCommand(args);
    },
    resolveRequest: async () => ({
      directory: source,
      repository: fixture.remote,
      repositoryName: 'acme/repo',
      baseBranch: 'main',
      base: fixture.base,
      repositoryPath: 'skills/review',
    }),
  });
  const request = { kind: 'skill', scope: 'project', mode: 'unmanaged', id: 'review' };
  const send = async () => {
    const proposal = await prepareContributionProposal(request, ports);
    return withGitIdentity(() => submitContributionProposal(proposal, ports, { confirmed: true }));
  };
  const branches = async () =>
    (await run('git', ['ls-remote', '--heads', fixture.remote, 'kitia/contribute-*'])).stdout.trim().split('\n');

  await assert.rejects(send(), /pull request create failed/);
  const pushed = await branches();
  assert.equal(pushed.length, 1);
  refused = false;
  await send();
  assert.deepEqual(await branches(), pushed);

  // Other contents are another proposal.
  await writeFile(join(source, 'SKILL.md'), '# Another review\n');
  await send();
  assert.equal((await branches()).length, 2);
});

test('an excluded file that is not in the copy is refused, so a mistyped name publishes nothing', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-mistyped-exclusion-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'node_modules'));
  await writeFile(join(root, 'SKILL.md'), '# Review\n');
  await writeFile(join(root, 'notes.md'), 'Mine.\n');
  await writeFile(join(root, 'node_modules', 'dependency.js'), '');
  const adapter = createContributionAdapter({
    runGithubCommand: async () => ({ stdout: '', stderr: '' }),
    resolveRequest: async () => ({ directory: root, repositoryPath: 'skills/review', baseline: {} }),
  });
  const inspect = (mode, exclude) => adapter.inspect({ kind: 'skill', scope: 'project', mode, exclude });
  for (const mode of ['unmanaged', 'installed'])
    await assert.rejects(inspect(mode, ['note.md']), { code: 'invalid-exclusions', message: /"note\.md"/ });
  const { files } = await inspect('unmanaged', ['notes.md', 'node_modules/dependency.js']);
  assert.deepEqual(
    files.map(({ path }) => path),
    ['skills/review/SKILL.md'],
  );
});
