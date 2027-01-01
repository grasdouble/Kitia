import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { prepareContributionProposal, submitContributionProposal } from '@grasdouble/kitia-application/contributions';

import { nodeExecutable } from '../../__tests__/node-executable.js';
import { createCatalogSourceResolver } from '../../catalog-management/index.js';
import { createCatalogRepositoryReader } from '../../catalogs/index.js';
import { createContributionAdapter, createContributionResolver } from '../index.js';

const run = promisify(execFile);
const url = 'https://github.com/acme/tools.git';
const pullRequest = 'https://github.com/acme/tools/pull/42';

// Node takes the first argument as the path of a script, so only its last part is the argument.
const github = `const { appendFileSync, writeSync } = require('node:fs');
const { basename, join } = require('node:path');
const args = [basename(process.argv[1]), ...process.argv.slice(2)];
const command = args.slice(0, 2).join(' ');
appendFileSync(join(__dirname, 'calls.log'), command + '\\n');
const answers = {
  'auth status': '',
  'api user': JSON.stringify({ login: 'me', id: 7, name: 'Me' }),
  'api repos/acme/tools': JSON.stringify({
    full_name: 'acme/tools',
    visibility: 'public',
    default_branch: 'main',
    permissions: { push: true },
  }),
  'pr create': '${pullRequest}',
};
if (!(command in answers)) {
  writeSync(2, 'gh: Not Found (HTTP 404)\\n');
  process.exit(1);
}
writeSync(1, answers[command]);
process.exit(0);
`;

// `env` alone reaches Git, the fake GitHub CLI and the repository. The process only finds a `gh` that refuses everything:
// Node itself, which has no script of that name to run.
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'kitia-contribution-env-'));
  const { PATH } = process.env;
  t.after(async () => {
    process.env.PATH = PATH;
    await rm(root, { recursive: true, force: true, maxRetries: 10 });
  });
  const directory = (name) => mkdir(join(root, name), { recursive: true }).then(() => join(root, name));
  const [bin, decoy, working, project] = await Promise.all(['bin', 'decoy', 'working', 'project'].map(directory));
  const remote = join(root, 'tools.git');
  await nodeExecutable(decoy, 'gh', '');
  const env = {
    ...process.env,
    ...(await nodeExecutable(bin, 'gh', github)),
    PATH: [bin, decoy, PATH].join(delimiter),
    HOME: root,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_ALLOW_PROTOCOL: 'file',
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: `url.${pathToFileURL(remote).href}.insteadOf`,
    GIT_CONFIG_VALUE_0: url,
  };
  const git = async (...args) => (await run('git', args, { env })).stdout.trim();
  await git('init', '--quiet', '-b', 'main', working);
  await writeFile(
    join(await directory('working/skills/tidy'), 'SKILL.md'),
    '---\nname: tidy\ndescription: Tidy files\n---\n# Tidy\n',
  );
  await git('-C', working, 'add', '.');
  const identity = ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgSign=false'];
  await git('-C', working, ...identity, 'commit', '--quiet', '-m', 'base');
  await git('clone', '--quiet', '--bare', working, remote);
  const skill = await directory('project/.agents/skills/review');
  await writeFile(join(skill, 'SKILL.md'), '---\nname: review\ndescription: Review changes\n---\n# Review\n');
  const base = await git('--git-dir', remote, 'rev-parse', 'main');
  process.env.PATH = decoy;
  const calls = async () => (await readFile(join(bin, 'calls.log'), 'utf8')).trim().split('\n');
  return { root, project, skill, env, git, remote, base, calls };
}

test('a contribution is reviewed and sent with the given environment only', async (t) => {
  const { root, project, skill, env, git, remote, base, calls } = await fixture(t);
  await git('init', '--quiet', project);
  await writeFile(join(project, '.gitignore'), 'draft.md\n');
  await writeFile(join(skill, 'draft.md'), 'Not finished\n');
  const index = join(root, 'catalog.json');
  await writeFile(
    index,
    JSON.stringify({
      catalog_version: 1,
      catalog_name: 'Team',
      source_repository: url,
      source_ref: base,
      resources: [],
    }),
  );
  const context = {
    cwd: project,
    home: root,
    env,
    catalogDefinitions: { list: async () => [{ id: 'team', name: 'Team', url, setup: 'basic' }] },
    catalogIndex: { read: async () => ({ resources: [], unavailable: [] }) },
    indexFileFor: () => index,
  };
  const { resolveRequest } = createContributionResolver(context);
  const ports = createContributionAdapter({ ...context, resolveRequest });

  const request = { kind: 'skill', scope: 'project', mode: 'unmanaged', id: 'review' };
  const proposal = await prepareContributionProposal(request, ports);
  const { patches, excluded } = await ports.describe(proposal);
  assert.deepEqual([...patches.keys()], ['skills/review/SKILL.md']);
  assert.deepEqual(excluded, ['draft.md']);
  assert.ok(!(await calls()).includes('pr create'));

  const result = await submitContributionProposal(proposal, ports, { confirmed: true });
  assert.deepEqual(result, { submitted: true, pullRequest: { url: pullRequest } });
  assert.equal((await calls()).at(-1), 'pr create');
  const branch = await git('--git-dir', remote, 'branch', '--list', 'kitia/*', '--format=%(refname:short)');
  assert.match(await git('--git-dir', remote, 'show', `${branch}:skills/review/SKILL.md`), /# Review/);
});

test('the changes of an installed skill are found with the given environment only', async (t) => {
  const { skill, env, base, calls } = await fixture(t);
  await writeFile(join(skill, '.gitignore'), 'draft.md\n');
  await writeFile(join(skill, 'draft.md'), 'Not finished\n');
  const context = { directory: skill, repository: url, baseBranch: 'main', base, repositoryPath: 'skills/review' };
  const ports = createContributionAdapter({ env, resolveRequest: async () => ({ ...context, baseline: {} }) });
  const { files } = await ports.inspect({ kind: 'skill', mode: 'installed', id: 'review' });
  assert.deepEqual(files.map(({ path }) => path).sort(), ['skills/review/.gitignore', 'skills/review/SKILL.md']);
  assert.deepEqual(await calls(), ['auth status']);
});

test('the installed revision of a contribution is read with the given environment only', async (t) => {
  const { root, env, base } = await fixture(t);
  const workspace = {
    catalogDefinitions: { list: async () => [{ id: 'team', name: 'Team', url }] },
    readCatalogRepository: createCatalogRepositoryReader(join(root, 'repositories')),
  };
  const resource = { kind: 'skill', catalog: 'Team', path: 'skills/tidy', entry: 'SKILL.md', ref: base };
  const source = createCatalogSourceResolver(workspace)(resource, env);
  const { files, sourceTree } = await source.inspect(resource);
  assert.deepEqual(
    files.map(({ path }) => path),
    ['skills/tidy/SKILL.md'],
  );
  assert.equal(await source.skillRevision(resource, sourceTree), base);
});
