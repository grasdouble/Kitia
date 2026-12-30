import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import test from 'node:test';

import { createSourceInspection } from '../../source-inspection/index.js';
import { createCatalogIndexReader, createCatalogIndexRefresher } from '../index.js';

// Repositories as people publish them, which are written for the native tools and not for Kitia.
async function catalog(t, files, definition = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'kitia-real-repository-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const repository = join(directory, 'repository');
  const indexDirectory = join(directory, 'indexes');
  const checkout = join(indexDirectory, 'repositories/team');
  const team = { id: 'team', name: 'Team', url: repository, setup: 'basic', ...definition };
  await mkdir(repository);
  const git = (...args) => execFileSync('git', ['-C', repository, ...args], { encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  const commit = async (added) => {
    for (const [path, contents] of Object.entries(added)) {
      await mkdir(dirname(join(repository, path)), { recursive: true });
      await writeFile(join(repository, path), typeof contents === 'string' ? contents : JSON.stringify(contents));
    }
    git('add', '.');
    git('-c', 'user.name=T', '-c', 'user.email=t@example.test', 'commit', '--no-gpg-sign', '--allow-empty', '-qm', 'c');
    return git('rev-parse', 'HEAD');
  };
  await commit(files);
  const refresh = createCatalogIndexRefresher({ indexDirectory });
  const read = async () => {
    const reader = createCatalogIndexReader({ catalogDefinitions: { list: async () => [team] }, indexDirectory });
    const { resources, unavailable } = await reader.read();
    assert.deepEqual(unavailable, []);
    return resources;
  };
  return {
    repository,
    checkout,
    git,
    commit,
    refresh: () => refresh(team),
    read,
    async indexed() {
      await refresh(team);
      return read();
    },
  };
}

const document = (name, extra = '') => `---\nname: ${name}\ndescription: ${name}\n${extra}---\nText\n`;
const ids = (resources) => resources.map(({ kind, id }) => `${kind}:${id}`).sort();

test('an agent or an instruction is known by a normalized file name', async (t) => {
  const { indexed } = await catalog(t, {
    'agents/CSharpExpert.agent.md': document('C# Expert'),
    'agents/My Helper_2.md': document('Helper'),
    'instructions/Code.Style.instructions.md': 'Style\n',
  });
  assert.deepEqual(ids(await indexed()), ['agent:csharpexpert', 'agent:my-helper-2', 'instruction:code-style']);

  const { indexed: mapped } = await catalog(
    t,
    { 'docs/ReviewAgent.md': document('Review') },
    { setup: 'custom', mappings: { agent: 'docs/ReviewAgent.md' } },
  );
  assert.deepEqual(ids(await mapped()), ['agent:reviewagent']);
});

test('tags or a status of another tool, a BOM and spaces after the marks do not make a catalog fail', async (t) => {
  const { indexed } = await catalog(t, {
    'skills/tags/SKILL.md': document('tags', 'tags: a, b\nstatus: draft\n'),
    'skills/bom/SKILL.md': `\ufeff${document('bom')}`,
    'instructions/marked.md': '\ufeff---\napplyTo: "**"\n---\nWrite short sentences.\n',
    'skills/spaces/SKILL.md': document('spaces').replaceAll('---\n', '---  \n'),
    'plugins/p/x': '',
    '.claude-plugin/marketplace.json': {
      name: 'market',
      owner: { name: 'Team' },
      plugins: [{ name: 'p', source: './plugins/p', tags: 'x', status: 7 }],
    },
  });
  const resources = await indexed();
  assert.deepEqual(ids(resources).slice(-3), ['skill:bom', 'skill:spaces', 'skill:tags']);
  assert.ok(resources.every(({ tags, status }) => tags === undefined && status === undefined));
  assert.equal(resources.find(({ id }) => id === 'bom').description, 'bom');
  assert.equal(resources.find(({ id }) => id === 'marked').description, 'Write short sentences.');
});

test('a file that makes a catalog fail is named by its path in the repository', async (t) => {
  for (const [path, contents, problem] of [
    ['skills/bad/SKILL.md', '# No name\n', 'must define a non-empty name'],
    ['agents/bad.md', '---\nname: bad\n', 'Unclosed YAML frontmatter in'],
  ]) {
    const { refresh } = await catalog(t, { [path]: contents });
    const { message } = await refresh().then(assert.fail, (error) => error);
    assert.ok([`${path} ${problem}`, `${problem} ${path}`].includes(message), message);
  }
});

test('a refresh follows a changed default branch', async (t) => {
  const { git, commit, indexed } = await catalog(t, { 'skills/one/SKILL.md': document('one') });
  assert.deepEqual(ids(await indexed()), ['skill:one']);
  git('checkout', '-q', '-b', 'next');
  await commit({ 'skills/two/SKILL.md': document('two') });
  assert.deepEqual(ids(await indexed()), ['skill:one', 'skill:two']);
});

test('a damaged clone is made again, and kept when the repository cannot be read', async (t) => {
  const { git, repository, checkout, indexed, refresh } = await catalog(t, {
    'skills/one/SKILL.md': document('one'),
  });
  await indexed();
  await unlink(join(checkout, '.git/HEAD'));
  assert.deepEqual(ids(await indexed()), ['skill:one']);

  await writeFile(join(checkout, '.git/index.lock'), '');
  assert.deepEqual(ids(await indexed()), ['skill:one']);
  assert.deepEqual(await readdir(dirname(checkout)), ['team']);

  await writeFile(join(checkout, '.git/index.lock'), '');
  git('config', 'uploadpack.hideRefs', 'refs');
  await rm(join(repository, '.git/HEAD'));
  await assert.rejects(refresh());
  assert.deepEqual(await readdir(dirname(checkout)), ['team']);
  assert.match(await readFile(join(checkout, 'skills/one/SKILL.md'), 'utf8'), /name: one/);
});

test('each client only gets the offers of the manifest that it reads', async (t) => {
  const manifest = (name, plugins, metadata) => ({ name, owner: { name: 'Team' }, metadata, plugins });
  const offer = (name, source = `./plugins/${name}`) => ({ name, source });
  const packages = { 'plugins/shared/x': '', 'plugins/only/x': '', 'plugins/p1/x': '' };
  const offersOf = async (files) => {
    const { indexed } = await catalog(t, { ...packages, ...files });
    return (await indexed()).map(({ client, id, packagePath }) => `${client} ${id} ${packagePath}`);
  };

  assert.deepEqual(
    await offersOf({
      '.claude-plugin/marketplace.json': manifest('market', [offer('shared'), offer('only')]),
      '.github/plugin/marketplace.json': manifest('market', [offer('shared')]),
      '.omp-plugin/marketplace.json': manifest('market', [offer('shared')]),
    }),
    [
      'claude shared@market plugins/shared',
      'claude only@market plugins/only',
      'copilot shared@market plugins/shared',
      'omp shared@market plugins/shared',
    ],
  );
  // The first manifest that a client finds is the one it uses, valid or not.
  assert.deepEqual(
    await offersOf({
      '.claude-plugin/marketplace.json': manifest('market', [offer('shared')]),
      'marketplace.json': '{invalid',
    }),
    ['claude shared@market plugins/shared', 'omp shared@market plugins/shared'],
  );
  assert.deepEqual(
    await offersOf({
      '.claude-plugin/marketplace.json': manifest(
        'market',
        [offer('p1', 'p1'), offer('shared', './plugins/shared/'), offer('only'), offer('Only')],
        { pluginRoot: './plugins' },
      ),
    }),
    [
      'claude p1@market plugins/p1',
      'claude shared@market plugins/shared',
      'copilot p1@market undefined',
      'copilot shared@market plugins/shared',
      'omp p1@market plugins/p1',
      'omp shared@market plugins/shared',
    ],
  );
});

test('the digests of an index are those of the commit, whatever the line endings of the checkout', async (t) => {
  const { git, repository, indexed } = await catalog(t, {
    '.gitattributes': '* text eol=crlf\n',
    'agents/a.md': document('a'),
    'instructions/i.md': document('i', 'applyTo: "**/*.ts"\n'),
  });
  const [agent, instruction] = await indexed();
  const { files } = await createSourceInspection({ repositoryRoot: repository }).inspect(
    agent,
    git('rev-parse', 'HEAD'),
  );
  const digest = (text) => createHash('sha256').update(text).digest('hex');
  assert.equal(files[0].contents, document('a'));
  assert.equal(agent.destination_digests.default, digest(document('a')));
  assert.equal(instruction.destination_digests.paths, digest('---\npaths: ["**/*.ts"]\n---\n\nText\n'));
  assert.deepEqual(instruction.apply_to, ['**/*.ts']);
  assert.deepEqual(instruction.applyTo, ['**/*.ts']);
});

test('an index saved with one pattern as text is read as a list', async (t) => {
  const { read, refresh, checkout } = await catalog(t, { 'instructions/i.md': document('i') });
  await refresh();
  const file = join(dirname(dirname(checkout)), 'team.json');
  const index = JSON.parse(await readFile(file, 'utf8'));
  assert.deepEqual(index.resources[0].apply_to, ['**']);
  index.resources[0].apply_to = '**/*.js';
  await writeFile(file, JSON.stringify(index));
  assert.deepEqual((await read())[0].apply_to, ['**/*.js']);
});

test('Git is never allowed to ask for credentials', { skip: process.platform === 'win32' }, async (t) => {
  const { indexed, checkout } = await catalog(t, { 'skills/one/SKILL.md': document('one') });
  const bin = join(checkout, '../../../bin');
  const log = join(bin, 'log');
  const git = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
  await mkdir(bin);
  await writeFile(join(bin, 'git'), `#!/bin/sh\necho "$GIT_TERMINAL_PROMPT" >> '${log}'\nexec '${git}' "$@"\n`);
  await chmod(join(bin, 'git'), 0o755);
  const { PATH } = process.env;
  process.env.PATH = `${bin}${delimiter}${PATH}`;
  try {
    await indexed();
    await indexed();
  } finally {
    process.env.PATH = PATH;
  }
  assert.deepEqual([...new Set((await readFile(log, 'utf8')).trimEnd().split('\n'))], ['0']);
});
