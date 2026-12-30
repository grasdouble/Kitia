import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { afterEach } from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { runContributionArgv, runPluginContributionArgv } from '../index.js';

const run = promisify(execFile);

async function isolatedRepository() {
  const root = await mkdtemp(join(tmpdir(), 'kitia-contribution-argv-'));
  const working = join(root, 'working');
  const remote = join(root, 'repository.git');
  await mkdir(working);
  await run('git', ['init', '-b', 'main', working]);
  await run('git', ['-C', working, 'config', 'user.email', 'test@example.invalid']);
  await run('git', ['-C', working, 'config', 'user.name', 'Test']);
  await writeFile(join(working, 'README.md'), 'base\n');
  await run('git', ['-C', working, 'add', '.']);
  await run('git', ['-C', working, 'commit', '-m', 'base']);
  await run('git', ['clone', '--bare', working, remote]);
  const { stdout } = await run('git', ['-C', working, 'rev-parse', 'HEAD']);
  return { root, remote, base: stdout.trim() };
}

const upstream = { full_name: 'acme/repo', visibility: 'public', default_branch: 'main', permissions: { push: true } };

function streams() {
  let out = '';
  let err = '';
  return {
    stdout: { write: (text) => (out += text) },
    stderr: { write: (text) => (err += text) },
    output: () => ({ out, err }),
  };
}

// The checkout of a review comes from the local repository.
const settings = ['GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0'];
const previous = settings.map((name) => process.env[name]);
afterEach(() => {
  for (const [index, name] of settings.entries())
    if (previous[index] === undefined) delete process.env[name];
    else process.env[name] = previous[index];
});

async function catalogContext(fixture, streamsForTest) {
  Object.assign(process.env, {
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: `url.${pathToFileURL(fixture.remote).href}.insteadOf`,
    GIT_CONFIG_VALUE_0: 'https://github.com/acme/repo.git',
  });
  const definition = { id: 'basics', name: 'Basics', url: 'https://github.com/acme/repo', setup: 'basic' };
  const indexFile = join(fixture.root, 'index.json');
  await writeFile(
    indexFile,
    JSON.stringify({
      catalog_version: 1,
      catalog_name: 'Basics',
      source_repository: 'https://github.com/acme/repo',
      source_ref: fixture.base,
      resources: [],
    }),
  );
  return {
    cwd: fixture.root,
    home: fixture.root,
    ...streamsForTest,
    env: process.env,
    catalogDefinitions: { list: async () => [definition] },
    catalogIndex: { read: async () => ({ resources: [], unavailable: [], empty: [] }) },
    indexFileFor: () => indexFile,
    runGithubCommand: async (args) => {
      if (args[1] === 'user') return { stdout: JSON.stringify({ login: 'me' }), stderr: '' };
      if (args[1] === 'repos/acme/repo') return { stdout: JSON.stringify(upstream), stderr: '' };
      if (args[0] === 'auth' && args[1] === 'status') return { stdout: '', stderr: '' };
      if (args[0] === 'api') throw Object.assign(new Error('HTTP 404 Not Found'), { stderr: 'Not Found' });
      throw new Error(`Unexpected simulated gh call: ${args.join(' ')}`);
    },
    runGitCommand: async (args) => {
      assert.deepEqual(args.slice(0, 2), ['ls-remote', '--heads']);
      return run('git', ['ls-remote', '--heads', fixture.remote, args.at(-1)]);
    },
  };
}

test('standalone contribution preview reviews an isolated artifact without a remote write or confirmation', async (t) => {
  const fixture = await isolatedRepository();
  t.after(() => rm(fixture.root, { recursive: true, force: true }));
  const source = join(fixture.root, '.agents', 'skills', 'review');
  await mkdir(source, { recursive: true });
  await writeFile(join(source, 'SKILL.md'), '---\nname: review\n---\n# Review\n\u001b[31mred\u001b[0m\n');
  await writeFile(join(source, 'optional.md'), 'See https://example.invalid\n');
  const output = streams();
  const context = await catalogContext(fixture, output);
  let confirmed = false;
  context.confirm = async () => {
    confirmed = true;
    return true;
  };

  const code = await runContributionArgv(
    [
      'skill',
      'review',
      '--catalog',
      'Basics',
      '--copy',
      '.agents/skills/review/SKILL.md',
      '--destination',
      'skills',
      '--exclude',
      'optional.md',
      '--preview-only',
    ],
    context,
  );
  assert.equal(code, 0, output.output().err);
  assert.match(output.output().out, /Base: main @ /);
  assert.match(output.output().out, /add skills\/review\/SKILL.md/);
  assert.match(output.output().out, /# Review/);
  assert.equal(output.output().out.includes('\u001b'), false);
  assert.match(output.output().out, /\\u001b/);
  assert.doesNotMatch(output.output().out, /optional\.md|example\.invalid/);
  assert.equal(confirmed, false);
  const { stdout } = await run('git', ['ls-remote', '--heads', fixture.remote]);
  assert.doesNotMatch(stdout, /kitia\/contribute-/);
});

test('non-preview contribution cancellation never publishes', async (t) => {
  const fixture = await isolatedRepository();
  t.after(() => rm(fixture.root, { recursive: true, force: true }));
  const source = join(fixture.root, '.agents', 'skills', 'review');
  await mkdir(source, { recursive: true });
  await writeFile(join(source, 'SKILL.md'), '---\nname: review\n---\n# Review\n');
  const output = streams();
  const context = await catalogContext(fixture, output);
  let confirmations = 0;
  const calls = [];
  const runGithubCommand = context.runGithubCommand;
  context.runGithubCommand = async (args) => {
    calls.push(args);
    return runGithubCommand(args);
  };
  context.confirm = async () => {
    confirmations += 1;
    return false;
  };

  const code = await runContributionArgv(
    ['skill', 'review', '--catalog', 'Basics', '--copy', '.agents/skills/review/SKILL.md', '--destination', 'skills'],
    context,
  );
  assert.equal(code, 0);
  assert.equal(confirmations, 1);
  assert.match(output.output().out, /add skills\/review\/SKILL.md/);
  assert.equal(
    calls.some((args) => args[0] === 'pr'),
    false,
  );
  const { stdout } = await run('git', ['ls-remote', '--heads', fixture.remote]);
  assert.doesNotMatch(stdout, /kitia\/contribute-/);
});

test('changed catalog pins invalidate reviewed contributions before publication', async (t) => {
  const fixture = await isolatedRepository();
  t.after(() => rm(fixture.root, { recursive: true, force: true }));
  const source = join(fixture.root, '.agents', 'skills', 'review');
  await mkdir(source, { recursive: true });
  await writeFile(join(source, 'SKILL.md'), '---\nname: review\n---\n# Review\n');
  const output = streams();
  const context = await catalogContext(fixture, output);
  const calls = [];
  const runGithubCommand = context.runGithubCommand;
  context.runGithubCommand = async (args) => {
    calls.push(args);
    return runGithubCommand(args);
  };
  context.confirm = async () => {
    await writeFile(
      join(fixture.root, 'index.json'),
      JSON.stringify({
        catalog_version: 1,
        catalog_name: 'Basics',
        source_repository: 'https://github.com/acme/repo',
        source_ref: 'b'.repeat(40),
        resources: [],
      }),
    );
    return true;
  };

  const code = await runContributionArgv(
    ['skill', 'review', '--catalog', 'Basics', '--copy', '.agents/skills/review/SKILL.md', '--destination', 'skills'],
    context,
  );
  assert.equal(code, 1);
  assert.match(output.output().err, /review is stale/i);
  assert.equal(
    calls.some((args) => args[0] === 'pr'),
    false,
  );
  const { stdout } = await run('git', ['ls-remote', '--heads', fixture.remote]);
  assert.doesNotMatch(stdout, /kitia\/contribute-/);
});

test('standalone contribution rejects user-scope instructions before catalog access', async () => {
  const output = streams();
  let accessed = false;
  const code = await runContributionArgv(['instruction', 'rules', '--scope', 'user'], {
    ...output,
    cwd: '/tmp',
    home: '/tmp',
    catalogDefinitions: {
      list: async () => {
        accessed = true;
        return [];
      },
    },
  });
  assert.equal(code, 1);
  assert.match(output.output().err, /Project-only/);
  assert.equal(accessed, false);
});

test('contribution handlers reject invalid options and conflicting selectors before resolving sources', async () => {
  const standaloneCases = [
    [['skill', 'review', '--scope', 'team'], /scope must be project or user/],
    [['skill', 'review', '--scope', 'user', '--target', '/tmp/project'], /cannot be combined/],
    [['skill', 'review', '--installed', '--destination', 'skills'], /cannot override/],
    [['skill', 'review', '--installed', '--exclude', 'README.md'], /cannot be used with --installed/],
    [['agent', 'review', '--exclude', 'README.md'], /only supported for skills/],
    [['skill', 'review', '--exclude', '../outside'], /safe paths/],
    [['skill', 'review', '--unknown'], /Unknown option/],
  ];
  for (const [args, diagnostic] of standaloneCases) {
    const output = streams();
    const code = await runContributionArgv(args, { ...output, cwd: '/tmp', home: '/tmp' });
    assert.equal(code, 1);
    assert.match(output.output().err, diagnostic);
    assert.equal(output.output().out, '');
  }

  const pluginCases = [
    [['add', './package', '--marketplace', 'team-tools', '--destination', 'plugins/package'], /client must/],
    [
      ['add', './package', '--client', 'unknown', '--marketplace', 'team-tools', '--destination', 'plugins/package'],
      /client must/,
    ],
    [['add', './package', '--client', 'claude', '--marketplace', 'team-tools'], /requires --destination/],
    [
      [
        'update',
        './package',
        '--client',
        'claude',
        '--marketplace',
        'team-tools',
        '--plugin',
        'package',
        '--destination',
        'plugins/package',
      ],
      /cannot override/,
    ],
    [['update', './package', '--client', 'claude', '--marketplace', 'team-tools'], /requires --plugin/],
    [
      [
        'add',
        './package',
        '--client',
        'claude',
        '--marketplace',
        'team-tools',
        '--destination',
        'plugins/package',
        '--scope',
        'user',
      ],
      /Unknown option/,
    ],
  ];
  for (const [args, diagnostic] of pluginCases) {
    const output = streams();
    const code = await runPluginContributionArgv(args, { ...output, cwd: '/tmp' });
    assert.equal(code, 1);
    assert.match(output.output().err, diagnostic);
    assert.equal(output.output().out, '');
  }
});

test('native plugin contribution preview uses actual marketplace inventory and an isolated gh transport', async (t) => {
  const fixture = await isolatedRepository();
  t.after(() => rm(fixture.root, { recursive: true, force: true }));
  const packageDirectory = join(fixture.root, 'review-tools');
  await mkdir(join(packageDirectory, '.claude-plugin'), { recursive: true });
  await writeFile(
    join(packageDirectory, '.claude-plugin', 'plugin.json'),
    JSON.stringify({ name: 'review-tools', version: '1.0.0' }),
  );
  await writeFile(join(packageDirectory, 'README.md'), '# Review tools\n');
  const output = streams();
  const calls = [];
  const context = {
    cwd: fixture.root,
    ...output,
    runGitCommand: async (args) => run('git', ['ls-remote', '--heads', fixture.remote, args.at(-1)]),
    runGithubCommand: async (args) => {
      calls.push(args);
      if (args[1] === 'user') return { stdout: JSON.stringify({ login: 'me' }), stderr: '' };
      if (args[1] === 'repos/acme/repo') return { stdout: JSON.stringify(upstream), stderr: '' };
      if (args[0] === 'api' && args[1].includes('/contents/.claude-plugin/marketplace.json?')) {
        const value = { name: 'team-tools', owner: { name: 'Acme' }, plugins: [] };
        return {
          stdout: JSON.stringify({ type: 'file', content: Buffer.from(JSON.stringify(value)).toString('base64') }),
          stderr: '',
        };
      }
      if (args[0] === 'api' && args[1].includes('/contents/plugins/review-tools?')) {
        throw Object.assign(new Error('HTTP 404 Not Found'), { stderr: 'Not Found' });
      }
      if (args[0] === 'auth' && args[1] === 'status') return { stdout: '', stderr: '' };
      if (args[0] === 'api') throw Object.assign(new Error('HTTP 404 Not Found'), { stderr: 'Not Found' });
      throw new Error(`Unexpected simulated gh call: ${args.join(' ')}`);
    },
    marketplaceClients: {
      claude: {
        listMarketplaces: async () => [{ name: 'team-tools', source: 'https://github.com/acme/repo' }],
        browseOffers: async () => [],
      },
    },
    sourceFor: () => ({ inspect: async () => ({ files: [], audit: { complete: true } }) }),
  };

  const code = await runPluginContributionArgv(
    [
      'add',
      './review-tools',
      '--client',
      'claude',
      '--marketplace',
      'team-tools',
      '--destination',
      'plugins/review-tools',
      '--preview-only',
    ],
    context,
  );
  assert.equal(code, 0, output.output().err);
  assert.match(output.output().out, /modify \.claude-plugin\/marketplace\.json/);
  assert.match(output.output().out, /add plugins\/review-tools\/\.claude-plugin\/plugin\.json/);
  assert.ok(calls.some(([command, path]) => command === 'api' && path.includes('marketplace.json')));
  assert.equal(
    calls.some((args) => args[0] === 'pr' || args[1]?.endsWith('/forks')),
    false,
  );
  const { stdout } = await run('git', ['ls-remote', '--heads', fixture.remote]);
  assert.doesNotMatch(stdout, /kitia\/contribute-/);
});

test('native plugin update reviews package deltas and preserves marketplace metadata', async (t) => {
  const fixture = await isolatedRepository();
  t.after(() => rm(fixture.root, { recursive: true, force: true }));
  const packageDirectory = join(fixture.root, 'review-tools');
  await mkdir(join(packageDirectory, '.claude-plugin'), { recursive: true });
  await writeFile(
    join(packageDirectory, '.claude-plugin', 'plugin.json'),
    JSON.stringify({ name: 'review-tools', version: '2.0.0' }),
  );
  await writeFile(join(packageDirectory, 'README.md'), '# Updated review tools\n');
  const marketplace = {
    name: 'team-tools',
    owner: { name: 'Acme' },
    plugins: [{ name: 'review-tools', source: './plugins/review-tools', version: '1.0.0', retained: 'yes' }],
  };
  const sourceFiles = [
    {
      path: 'plugins/review-tools/.claude-plugin/plugin.json',
      contents: JSON.stringify({ name: 'review-tools', version: '1.0.0' }),
    },
    { path: 'plugins/review-tools/README.md', contents: '# Review tools\n' },
  ];
  const output = streams();
  const calls = [];
  const context = {
    cwd: fixture.root,
    ...output,
    runGitCommand: async (args) => run('git', ['ls-remote', '--heads', fixture.remote, args.at(-1)]),
    runGithubCommand: async (args) => {
      calls.push(args);
      if (args[1] === 'user') return { stdout: JSON.stringify({ login: 'me' }), stderr: '' };
      if (args[1] === 'repos/acme/repo') return { stdout: JSON.stringify(upstream), stderr: '' };
      if (args[0] === 'api' && args[1].includes('/contents/.claude-plugin/marketplace.json?')) {
        return {
          stdout: JSON.stringify({
            type: 'file',
            content: Buffer.from(JSON.stringify(marketplace)).toString('base64'),
          }),
          stderr: '',
        };
      }
      if (args[0] === 'auth' && args[1] === 'status') return { stdout: '', stderr: '' };
      throw new Error(`Unexpected simulated gh call: ${args.join(' ')}`);
    },
    marketplaceClients: {
      claude: {
        listMarketplaces: async () => [{ name: 'team-tools', source: 'https://github.com/acme/repo' }],
        browseOffers: async () => [{ market: { name: 'team-tools' }, plugin: { id: 'review-tools@team-tools' } }],
      },
    },
    sourceFor: (resource) => ({
      inspect: async () => {
        assert.equal(resource.gitSubdir, 'plugins/review-tools');
        return { files: sourceFiles, audit: { complete: true } };
      },
    }),
  };

  const code = await runPluginContributionArgv(
    [
      'update',
      './review-tools',
      '--client',
      'claude',
      '--marketplace',
      'team-tools',
      '--plugin',
      'review-tools',
      '--preview-only',
    ],
    context,
  );
  assert.equal(code, 0, output.output().err);
  assert.match(output.output().out, /modify plugins\/review-tools\/\.claude-plugin\/plugin\.json/);
  assert.match(output.output().out, /modify \.claude-plugin\/marketplace\.json/);
  assert.match(output.output().out, /"source":"\.\/plugins\/review-tools"/);
  assert.match(output.output().out, /"retained":"yes"/);
  assert.match(output.output().out, /"version":"2\.0\.0"/);
  assert.equal(
    calls.some((args) => args[0] === 'pr'),
    false,
  );
});

test('native plugin contribution rejects repository identity mismatches', async () => {
  const output = streams();
  const calls = [];
  const code = await runPluginContributionArgv(
    [
      'add',
      './package',
      '--client',
      'claude',
      '--marketplace',
      'team-tools',
      '--destination',
      'plugins/package',
      '--preview-only',
    ],
    {
      ...output,
      cwd: '/tmp',
      marketplaceClients: {
        claude: { listMarketplaces: async () => [{ name: 'team-tools', source: 'https://github.com/acme/other' }] },
      },
      runGithubCommand: async (args) => {
        calls.push(args);
        return { stdout: JSON.stringify(upstream), stderr: '' };
      },
    },
  );
  assert.equal(code, 1);
  assert.match(output.output().err, /The configured GitHub repository has moved/);
  assert.equal(calls.length, 1);
});

test('native plugin contribution refuses pinned marketplace registrations', async () => {
  const output = streams();
  const code = await runPluginContributionArgv(
    ['add', './package', '--client', 'claude', '--marketplace', 'team-tools', '--destination', 'plugins/package'],
    {
      ...output,
      cwd: '/tmp',
      marketplaceClients: {
        claude: { listMarketplaces: async () => [{ name: 'team-tools', source: 'https://github.com/acme/repo # v1' }] },
      },
    },
  );
  assert.equal(code, 1);
  assert.match(output.output().err, /Pinned marketplace registrations/);
});
