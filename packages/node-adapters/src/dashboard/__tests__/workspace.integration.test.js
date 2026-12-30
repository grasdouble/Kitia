import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

import { createDashboardWorkspace } from '../index.js';

function git(root, ...args) {
  return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
}

async function put(root, path, contents) {
  const target = join(root, path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, contents);
}

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'kitia-dashboard-workspace-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const project = join(root, 'project');
  const user = join(root, 'user');
  const config = join(root, 'config');
  const repository = join(root, 'catalog');
  await Promise.all([mkdir(project), mkdir(user), mkdir(config), mkdir(repository)]);
  await put(project, '.claude/skills/project-only/SKILL.md', '# Project only\n');
  await put(user, '.copilot/skills/user-only/SKILL.md', '# User only\n');
  await put(repository, 'skills/review/SKILL.md', '# Review\nA safe review skill.\n');
  await put(repository, 'plugins/review/.claude-plugin/plugin.json', '{"name":"review"}\n');
  git(repository, 'init', '-q', '-b', 'main');
  git(repository, 'config', 'user.name', 'Dashboard Fixture');
  git(repository, 'config', 'user.email', 'dashboard@example.invalid');
  git(repository, 'add', '.');
  git(repository, 'commit', '-qm', 'catalog snapshot');
  const ref = git(repository, 'rev-parse', 'HEAD');

  // Keep the legacy root registry and packaged index shape in this fixture: both
  // are still consumed by the public workspace composition.
  await put(
    config,
    'catalogSources.json',
    JSON.stringify([{ id: 'team', name: 'Team', url: repository, setup: 'basic' }]),
  );
  await put(
    config,
    'source-catalogs/team.json',
    JSON.stringify({
      catalog_version: 1,
      catalog_name: 'Team',
      source_repository: 'fixture/team',
      source_ref: ref,
      resources: [
        {
          kind: 'skill',
          id: 'review',
          source_path: 'skills/review',
          description: 'A review skill',
          license_status: 'allowed',
        },
      ],
      plugins: [
        {
          client: 'claude',
          id: 'review@team-market',
          marketplace: 'team-market',
          sourcePath: 'plugins/review',
          description: 'Review plugin',
          version: '1.0.0',
        },
        {
          client: 'copilot',
          id: 'review@team-market',
          marketplace: 'team-market',
          sourcePath: 'plugins/review',
          description: 'Review plugin',
          version: '1.0.0',
        },
      ],
    }),
  );
  const create = (overrides = {}) =>
    createDashboardWorkspace({
      project,
      user,
      env: { KITIA_CONFIG_DIR: config },
      version: '5.3.3',
      entry: join(root, 'kitia.js'),
      ...overrides,
    });
  return { root, project, user, config, repository, ref, create };
}

test('dashboard composes legacy root catalogs, plugin offers, source preview, and scoped inventories', async (t) => {
  const { create, ref } = await fixture(t);
  const { actions } = create();
  const browse = await actions.browse();
  const skill = browse.resources.find(({ id }) => id === 'review');
  assert.ok(skill, 'the packaged root catalog index should expose its standalone resource');
  assert.equal(skill.catalog, 'Team');
  assert.equal(skill.ref, ref);

  const pluginGroup = browse.pluginGroups.find(({ offers }) => offers.some(({ id }) => id === 'review@team-market'));
  assert.ok(pluginGroup, 'root plugin offers should remain visible through the dashboard catalog view');
  assert.deepEqual(pluginGroup.offers.map(({ client }) => client).sort(), ['claude', 'copilot']);

  const preview = await actions.sourceInspection({ id: skill.key });
  assert.equal(preview.ref, ref);
  assert.ok(preview.audit.complete);
  assert.ok(
    preview.files.some(({ path, contents }) => path === 'skills/review/SKILL.md' && contents.includes('safe review')),
  );

  const projectInventory = await actions.inventory({ scope: 'project' });
  const userInventory = await actions.inventory({ scope: 'user' });
  assert.deepEqual(
    projectInventory.resources.map(({ id }) => id),
    ['project-only'],
  );
  assert.deepEqual(
    userInventory.resources.map(({ id }) => id),
    ['user-only'],
  );
});

test('dashboard lifecycle apply requires confirmation and maintenance actions use injected ports', async (t) => {
  const { create, project, ref } = await fixture(t);
  let fetchCalls = 0;
  const { actions, takeUpdate } = create({
    fetch: async (url, options) => {
      fetchCalls += 1;
      assert.equal(url, 'https://registry.npmjs.org/@grasdouble%2Fkitia/latest');
      assert.ok(options.signal);
      return { ok: true, json: async () => ({ version: '5.3.3' }) };
    },
  });
  const [version, targets] = await Promise.all([actions.checkVersion(), actions.migrations()]);
  assert.equal(version.status, 'current');
  assert.equal(fetchCalls, 1);
  assert.deepEqual(
    targets.map(({ label, state }) => [label, state]),
    [
      ['Project', 'missing'],
      ['Home', 'missing'],
    ],
  );

  const skill = (await actions.browse()).resources.find(({ id }) => id === 'review');
  const request = { id: skill.key, scope: 'project', operation: 'install' };
  const firstReview = await actions.review(request);
  assert.equal(firstReview.ref, ref);
  assert.ok(firstReview.paths.includes('.agents/skills/review/SKILL.md'));
  await assert.rejects(
    actions.apply({ token: firstReview.token, confirmed: false }),
    /Explicit confirmation is required/,
  );
  await actions.cancel({ token: firstReview.token });
  const target = join(project, '.agents/skills/review/SKILL.md');
  await assert.rejects(readFile(target), { code: 'ENOENT' });

  const staleReview = await actions.review(request);
  await put(project, '.agents/skills/review/SKILL.md', 'User content added after review\n');
  await assert.rejects(actions.apply({ token: staleReview.token, confirmed: true }), /changed since review/);
  assert.equal(await readFile(target, 'utf8'), 'User content added after review\n');
  await rm(target);

  const review = await actions.review(request);
  const applied = await actions.apply({ token: review.token, confirmed: true });
  assert.deepEqual(applied.installed, review.paths);
  assert.equal(
    await readFile(join(project, '.agents/skills/review/SKILL.md'), 'utf8'),
    '# Review\nA safe review skill.\n',
  );
  const installed = await actions.inventory({ scope: 'project' });
  const managed = installed.resources.find(({ id }) => id === 'review');
  assert.equal(managed.managed, true);

  await assert.rejects(actions.requestUpdate(), /Update with your original installer/);
  assert.equal(takeUpdate(), undefined);
  assert.equal(fetchCalls, 1);
});

test('an installed resource keeps its license once its catalog is gone, and an old lock without one still reads', async (t) => {
  const { create, project, config } = await fixture(t);
  const { actions } = create();
  const index = join(config, 'source-catalogs/team.json');
  const listed = async () =>
    (await actions.inventory({ scope: 'project' })).resources.find(({ id }) => id === 'review');
  const shown = async () => {
    const { licenseStatus, licenseSpdx } = await listed();
    return [licenseStatus, licenseSpdx];
  };
  const document = JSON.parse(await readFile(index, 'utf8'));
  const offer = async (license) => {
    document.resources[0].license_status = license;
    await writeFile(index, JSON.stringify(document));
  };
  await offer('MIT  OR Apache-2.0');
  const skill = (await actions.browse()).resources.find(({ id }) => id === 'review');
  const review = await actions.review({ id: skill.key, scope: 'project', operation: 'install' });
  await actions.apply({ token: review.token, confirmed: true });

  // The catalog tells the license as long as it lists the resource.
  await offer('Apache-2.0');
  assert.deepEqual(await shown(), ['Apache-2.0', 'Apache-2.0']);
  await rm(index);
  assert.deepEqual(await shown(), ['MIT  OR Apache-2.0', 'MIT OR Apache-2.0']);

  const lock = join(project, '.agents/kitia-lock.json');
  const old = JSON.parse(await readFile(lock, 'utf8'));
  delete old.sources.Team.skills.review.license_status;
  await writeFile(lock, JSON.stringify(old));
  assert.deepEqual(await shown(), [undefined, undefined]);
  await offer('MIT');
  assert.deepEqual(await shown(), ['MIT', 'MIT']);
});

test('an unmanaged copy whose frontmatter is not strict YAML still shows its description', async (t) => {
  const { create, project } = await fixture(t);
  await put(
    project,
    '.claude/skills/project-only/SKILL.md',
    '---\nname: project-only\ndescription: Use when: it breaks\n---\n',
  );
  const [resource] = (await create().actions.inventory({ scope: 'project' })).resources;
  assert.equal(resource.description, 'Use when: it breaks');
});

test('a version that cannot be compared is not offered, and a registry failure is told apart', async (t) => {
  const { create } = await fixture(t);
  const published = async () => ({ ok: true, json: async () => ({ version: '5.3.3' }) });
  for (const [version, fetch, status] of [
    ['5.3.3', published, 'current'],
    ['6.0.0', published, 'current'],
    ['unknown', published, 'current'],
    ['5.3.2', async () => ({ ok: false }), 'unavailable'],
    [
      '5.3.2',
      async () => {
        throw new Error('offline');
      },
      'unavailable',
    ],
  ]) {
    const { actions } = create({ version, fetch });
    assert.equal((await actions.checkVersion()).status, status, version);
    await assert.rejects(actions.requestUpdate(), /Update with your original installer/);
  }
});

test('a removal of an unmanaged resource needs two confirmations, and refuses files that changed since', async (t) => {
  const { create, project } = await fixture(t);
  const { actions } = create();
  const file = join(project, '.claude/skills/project-only/SKILL.md');
  const [{ key: id }] = (await actions.inventory({ scope: 'project' })).resources;
  const review = async () => (await actions.reviewRemoval({ id, scope: 'project' })).token;
  const confirmed = async () => (await actions.confirmRemoval({ token: await review(), confirmed: true })).token;
  await assert.rejects(actions.apply({ token: await review(), confirmed: true }), /requires a second confirmation/);

  const cancelled = await confirmed();
  actions.cancel({ token: cancelled });
  await assert.rejects(actions.apply({ token: cancelled, confirmed: true }), /Review expired/);
  assert.equal(await readFile(file, 'utf8'), '# Project only\n');

  const stale = await confirmed();
  await writeFile(file, 'Preserve changed content\n');
  await assert.rejects(actions.apply({ token: stale, confirmed: true }));
  assert.equal(await readFile(file, 'utf8'), 'Preserve changed content\n');

  const token = await confirmed();
  await actions.apply({ token, confirmed: true });
  await assert.rejects(readFile(file), { code: 'ENOENT' });
});

test('the first run is told once to a dashboard, and not to the next one', async (t) => {
  const { create, config } = await fixture(t);
  const { actions } = create();
  assert.deepEqual([(await actions.session()).firstRun, (await actions.session()).firstRun], [true, true]);
  assert.equal(await readFile(join(config, 'onboarding-complete'), 'utf8'), '1\n');
  assert.equal((await create().actions.session()).firstRun, false);
  await assert.rejects(actions.inventory({ scope: 'local' }), /Unsupported workspace scope: local/);
});

test('a review and its application tell each step, and a forced review names the files it replaces', async (t) => {
  const { create, project } = await fixture(t);
  const { actions } = create();
  const skill = (await actions.browse()).resources.find(({ id }) => id === 'review');
  const steps = [];
  const report = (step) => steps.push(step);
  const review = await actions.review({ id: skill.key, scope: 'project', operation: 'install' }, report);
  await actions.apply({ token: review.token, confirmed: true }, report);
  assert.deepEqual(steps, [
    'Validating resource and installation target...',
    'Retrieving the pinned resource...',
    'Auditing the pinned resource...',
    'Installing review for standard...',
  ]);

  await put(project, '.agents/skills/review/SKILL.md', 'Changed here\n');
  const { resources } = await actions.inventory({ scope: 'project' });
  const installed = resources.find(({ id }) => id === 'review');
  const update = { id: skill.key, installedId: installed.key, scope: 'project', operation: 'update' };
  await assert.rejects(actions.review(update), { reviewConflict: true });
  steps.length = 0;
  const forced = await actions.review({ ...update, force: true }, report);
  assert.deepEqual(forced.modified, ['.agents/skills/review/SKILL.md']);
  assert.deepEqual(steps, [
    'Validating installed resource and local file state...',
    'Retrieving the pinned resource...',
    'Auditing the pinned resource...',
  ]);
  await actions.cancel(forced);
});

const posix = { skip: process.platform === 'win32' };

test('a dashboard update runs the package manager from home, whatever the project sets up', posix, async (t) => {
  const { create, root, user } = await fixture(t);
  const entry = join(root, 'global', '@grasdouble', 'kitia', 'dist', 'kitia.js');
  await put(dirname(entry), 'kitia.js', '');
  const log = join(root, 'npm.log');
  const bin = join(root, 'bin');
  await mkdir(bin);
  const npm = `#!/bin/sh\necho "$PWD $*" >> "${log}"\necho "${join(root, 'global')}"\n`;
  await writeFile(join(bin, 'npm'), npm, { mode: 0o755 });
  const { actions, takeUpdate } = create({
    entry,
    env: { PATH: `${bin}:/bin`, KITIA_CONFIG_DIR: join(root, 'config') },
    fetch: async () => ({ ok: true, json: async () => ({ version: '5.4.0' }) }),
  });
  assert.equal((await actions.checkVersion()).manager, 'npm');
  await actions.requestUpdate();
  assert.equal(await takeUpdate()(), await realpath(entry));
  const home = await realpath(user);
  assert.deepEqual((await readFile(log, 'utf8')).trim().split('\n'), [
    `${home} root --global`,
    `${home} root --global`,
    `${home} install --global @grasdouble/kitia@latest`,
  ]);
});

async function untilFile(file) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const contents = await readFile(file, 'utf8').catch(() => '');
    if (contents) return contents;
    await delay(20);
  }
  assert.fail(`${file} was never written`);
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  test(
    `${signal} sent to an updated Kitia stops the dashboard it restarted, then ends with its exit code`,
    posix,
    async (t) => {
      const root = await mkdtemp(join(tmpdir(), 'kitia-restart-'));
      t.after(() => rm(root, { force: true, recursive: true }));
      const [entry, started, stopped] = ['kitia.mjs', 'started', 'stopped'].map((name) => join(root, name));
      await writeFile(
        entry,
        `import { writeFileSync } from 'node:fs';
      process.on('${signal}', () => {
        writeFileSync(${JSON.stringify(stopped)}, '${signal}');
        process.exit(7);
      });
      setInterval(() => {}, 1000);
      writeFileSync(${JSON.stringify(started)}, process.pid + ' ' + process.argv.slice(2).join(' '));`,
      );
      const launcher = `
      const { restartDashboardCommand } = await import(${JSON.stringify(new URL('../index.js', import.meta.url).href)});
      const code = await restartDashboardCommand(${JSON.stringify(entry)}, ['dashboard']);
      console.log(JSON.stringify({ code, left: process.listenerCount('SIGINT') + process.listenerCount('SIGTERM') }));`;
      const parent = spawn(process.execPath, ['--input-type=module', '-e', launcher], {
        stdio: ['ignore', 'pipe', 'inherit'],
      });
      const output = [];
      parent.stdout.on('data', (chunk) => output.push(chunk));
      const ended = once(parent, 'exit');
      const [pid, ...args] = (await untilFile(started)).split(' ');
      t.after(() => {
        try {
          process.kill(Number(pid), 'SIGKILL');
        } catch (error) {
          assert.equal(error.code, 'ESRCH');
        }
      });
      assert.deepEqual(args, ['dashboard']);
      parent.kill(signal);
      assert.deepEqual(await ended, [0, null]);
      assert.equal(await readFile(stopped, 'utf8'), signal);
      assert.deepEqual(JSON.parse(Buffer.concat(output)), { code: 7, left: 0 });
    },
  );
}
