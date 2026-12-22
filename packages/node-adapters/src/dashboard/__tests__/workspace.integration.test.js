import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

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
      source_repository: repository,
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
