import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import { createSourceInspection } from '@grasdouble/kitia-node-adapters/source-inspection';

import { runCli } from '../../command-line/index.js';
import { runCheckCommand } from '../../inventory/command.js';
import { runStandaloneLifecycleCommand } from '../command.js';
import { runInstallationLifecycleCommand } from '../index.js';

const exec = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();

async function writeFixtureFile(path, contents) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, contents);
}

async function lifecycleFixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'kitia-lifecycle-scenarios-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const project = join(directory, 'project');
  const home = join(directory, 'home');
  const repository = join(directory, 'repository');
  await Promise.all([mkdir(project, { recursive: true }), mkdir(home, { recursive: true })]);
  await writeFixtureFile(join(repository, 'skills', 'review', 'SKILL.md'), '# Review v1\n');
  await writeFixtureFile(join(repository, 'skills', 'triage', 'SKILL.md'), '# Triage v1\n');
  await writeFixtureFile(join(repository, 'skills', 'review', 'notes.md'), 'Companion notes.\n');
  await writeFixtureFile(join(repository, 'agents', 'reviewer.agent.md'), '# Reviewer\n');
  await writeFixtureFile(
    join(repository, 'instructions', 'rules.instructions.md'),
    '---\napply_to: ["src/**/*.js", "test/**"]\n---\n# Rules\n',
  );
  exec('init', '-q', repository);
  exec('-C', repository, 'config', 'user.name', 'Test');
  exec('-C', repository, 'config', 'user.email', 'test@example.test');
  exec('-C', repository, 'add', '.');
  exec('-C', repository, 'commit', '-qm', 'catalog v1');
  const firstRef = exec('-C', repository, 'rev-parse', 'HEAD');
  await writeFixtureFile(join(repository, 'README.md'), 'Unrelated repository change.\n');
  exec('-C', repository, 'add', '.');
  exec('-C', repository, 'commit', '-qm', 'unrelated');
  const unrelatedRef = exec('-C', repository, 'rev-parse', 'HEAD');
  await writeFixtureFile(join(repository, 'skills', 'review', 'SKILL.md'), '# Review v2\n');
  await writeFixtureFile(join(repository, 'skills', 'triage', 'SKILL.md'), '# Triage v2\n');
  exec('-C', repository, 'add', '.');
  exec('-C', repository, 'commit', '-qm', 'catalog v2');
  const secondRef = exec('-C', repository, 'rev-parse', 'HEAD');
  const resources = [
    {
      catalog: 'Team',
      kind: 'skill',
      id: 'review',
      sourceRepository: 'example/team',
      sourceRef: firstRef,
      path: 'skills/review',
      entry: 'SKILL.md',
      source_tree: exec('-C', repository, 'rev-parse', `${firstRef}:skills/review`),
    },
    {
      catalog: 'Team',
      kind: 'agent',
      id: 'reviewer',
      sourceRepository: 'example/team',
      sourceRef: firstRef,
      path: 'agents',
      entry: 'reviewer.agent.md',
    },
    {
      catalog: 'Team',
      kind: 'instruction',
      id: 'rules',
      sourceRepository: 'example/team',
      sourceRef: firstRef,
      path: 'instructions',
      entry: 'rules.instructions.md',
    },
  ];
  let latestRef = firstRef;
  let unavailable = [];
  const inspection = createSourceInspection({ repositoryRoot: repository });
  const snapshot = () => ({ resources, unavailable, empty: [] });
  return {
    project,
    home,
    repository,
    firstRef,
    secondRef,
    unrelatedRef,
    resources,
    skillTree: (ref) => exec('-C', repository, 'rev-parse', `${ref}:skills/review`),
    setLatestRef(ref) {
      latestRef = ref;
    },
    setUnavailable(value) {
      unavailable = value;
    },
    context(root, confirm = async () => true) {
      let stdout = '';
      let stderr = '';
      return {
        ctx: {
          cwd: project,
          home,
          stdout: { write: (text) => (stdout += text) },
          stderr: { write: (text) => (stderr += text) },
          catalogIndex: { read: async () => snapshot() },
          sourceFor: () => ({
            inspect: (resource, ref) => inspection.inspect(resource, ref),
            latest: async () => ({ ref: latestRef }),
            listStandalone: async () => [
              { sha: secondRef, date: '2026-01-02', subject: 'catalog v2' },
              { sha: firstRef, date: '2026-01-01', subject: 'catalog v1' },
            ],
          }),
          confirm,
        },
        output: () => ({ stdout, stderr }),
      };
    },
  };
}

async function invokeLifecycle(fixture, root, command, args, confirm = async () => true) {
  const { ctx, output } = fixture.context(root, confirm);
  const code = await runStandaloneLifecycleCommand(command, args, ctx);
  return { code, ...output() };
}

const request = {
  operation: 'update',
  resource: { catalog: 'Team', kind: 'skill', id: 'formatter', sourceRepository: 'example/team', sourceRef: 'pin' },
  scope: 'project',
};

test('standalone install argv emits warning report and dry-run leaves target untouched', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'kitia-standalone-cli-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const root = join(directory, 'project');
  const configDir = join(directory, 'config');
  const repository = join(configDir, 'source-catalogs', 'repositories', 'team');
  await mkdir(root, { recursive: true });
  const entry = join(repository, 'skills', 'review', 'SKILL.md');
  await writeFixtureFile(entry, '# Review\nReview changes safely.\n');
  exec('init', '-q', repository);
  exec('-C', repository, 'add', '.');
  exec(
    '-C',
    repository,
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.test',
    'commit',
    '-qm',
    'catalog resource',
  );
  exec('-C', repository, 'remote', 'add', 'origin', repository);
  const sourceRef = exec('-C', repository, 'rev-parse', 'HEAD');
  await writeFixtureFile(
    join(configDir, 'catalogSources.json'),
    JSON.stringify([
      { id: 'team', name: 'Team', url: repository, setup: 'basic' },
      { id: 'missing', name: 'Missing', url: `${repository}-missing`, setup: 'basic' },
    ]),
  );
  await writeFixtureFile(
    join(configDir, 'source-catalogs', 'team.json'),
    JSON.stringify({
      catalog_version: 1,
      catalog_name: 'Team',
      source_repository: repository,
      source_ref: sourceRef,
      resources: [
        {
          kind: 'skill',
          id: 'review',
          source_path: 'skills/review',
          description: 'Review changes',
          license_status: 'MIT',
        },
      ],
    }),
  );

  let stdout = '';
  let stderr = '';
  const status = await runCli(['install', 'skill', 'review', '--catalog', 'Team', '--dry-run', '--json'], {
    cwd: root,
    home: root,
    configDir,
    stdout: { write: (text) => (stdout += text) },
    stderr: { write: (text) => (stderr += text) },
  });

  assert.equal(status, 0);
  assert.equal(stderr, '');
  const report = JSON.parse(stdout);
  assert.equal(report.command, 'install');
  assert.equal(report.dry_run, true);
  assert.equal(report.status, 'attention');
  assert.ok(report.warnings.length > 0);
  assert.ok(report.resources.some(({ id, status: resourceStatus }) => id === 'review' && resourceStatus === 'planned'));
  await assert.rejects(readFile(join(root, '.agents', 'kitia-lock.json')), { code: 'ENOENT' });
  await assert.rejects(readFile(join(root, '.agents', 'skills', 'review', 'SKILL.md')), { code: 'ENOENT' });
  await assert.rejects(readFile(join(root, '.kitia-operation.lock')), { code: 'ENOENT' });

  stdout = '';
  stderr = '';
  const invalidStatus = await runCli(['install', 'skill', '--json'], {
    cwd: root,
    home: root,
    configDir,
    stdout: { write: (text) => (stdout += text) },
    stderr: { write: (text) => (stderr += text) },
  });
  assert.equal(invalidStatus, 1);
  const errorReport = JSON.parse(stdout);
  assert.equal(errorReport.status, 'error');
  assert.ok(errorReport.errors.length > 0);

  const resource = {
    catalog: 'Team',
    kind: 'skill',
    id: 'review',
    sourceRepository: repository,
    sourceRef,
    path: 'skills/review',
    entry: 'SKILL.md',
  };
  stdout = '';
  const lifecycleContext = {
    cwd: root,
    home: root,
    stdout: { write: (text) => (stdout += text) },
    stderr: { write: (text) => (stderr += text) },
    catalogIndex: { read: async () => ({ resources: [resource], unavailable: [], empty: [] }) },
    sourceFor: () => createSourceInspection({ repositoryRoot: repository }),
    confirm: async () => true,
  };
  const mutationStatus = await runStandaloneLifecycleCommand('install', ['skill', 'review'], lifecycleContext);
  assert.equal(mutationStatus, 0);
  assert.equal(
    await readFile(join(root, '.agents', 'skills', 'review', 'SKILL.md'), 'utf8'),
    '# Review\nReview changes safely.\n',
  );
  const lock = JSON.parse(await readFile(join(root, '.agents', 'kitia-lock.json'), 'utf8'));
  assert.equal(lock.sources.Team.skills.review.source_ref, sourceRef);

  const destinationStatus = await runStandaloneLifecycleCommand(
    'install',
    ['skill', 'review', '--destination', 'claude'],
    lifecycleContext,
  );
  assert.equal(destinationStatus, 0);
  assert.equal(
    await readFile(join(root, '.claude', 'skills', 'review', 'SKILL.md'), 'utf8'),
    '# Review\nReview changes safely.\n',
  );
  const updatedLock = JSON.parse(await readFile(join(root, '.agents', 'kitia-lock.json'), 'utf8'));
  assert.deepEqual(Object.keys(updatedLock.sources.Team.skills.review.files).sort(), [
    '.agents/skills/review/SKILL.md',
    '.claude/skills/review/SKILL.md',
  ]);
});

test('standalone argv installs multiple destinations, resolves a revision prefix, then skips a current update', async (t) => {
  const fixture = await lifecycleFixture(t);
  let confirmations = 0;
  const confirm = async () => {
    confirmations += 1;
    return true;
  };
  const installed = await invokeLifecycle(
    fixture,
    fixture.project,
    'install',
    ['skill', 'review', '--destination', 'standard', '--destination', 'claude'],
    confirm,
  );
  assert.equal(installed.code, 0);
  assert.equal(
    await readFile(join(fixture.project, '.agents', 'skills', 'review', 'SKILL.md'), 'utf8'),
    '# Review v1\n',
  );
  assert.equal(
    await readFile(join(fixture.project, '.claude', 'skills', 'review', 'SKILL.md'), 'utf8'),
    '# Review v1\n',
  );

  fixture.setLatestRef(fixture.secondRef);
  const updated = await invokeLifecycle(
    fixture,
    fixture.project,
    'update',
    ['skill', 'review', '--ref', fixture.secondRef.slice(0, 7)],
    confirm,
  );
  assert.equal(updated.code, 0);
  assert.equal(
    await readFile(join(fixture.project, '.agents', 'skills', 'review', 'SKILL.md'), 'utf8'),
    '# Review v2\n',
  );
  assert.equal(
    await readFile(join(fixture.project, '.claude', 'skills', 'review', 'SKILL.md'), 'utf8'),
    '# Review v2\n',
  );
  const lock = JSON.parse(await readFile(join(fixture.project, '.agents', 'kitia-lock.json'), 'utf8'));
  assert.equal(lock.catalog, 'grasdouble/Kitia');
  assert.equal(lock.sources.Team.skills.review.source_ref, fixture.secondRef);
  let migrationText = '';
  assert.equal(
    await runCli(['migrate', '--dry-run'], {
      cwd: fixture.project,
      home: fixture.home,
      stdout: { write: (text) => (migrationText += text) },
      stderr: { write: (text) => assert.fail(text) },
    }),
    0,
  );
  assert.match(migrationText, /Project: inventory already at version 1/);
  assert.deepEqual(Object.keys(lock.sources.Team.skills.review.files).sort(), [
    '.agents/skills/review/SKILL.md',
    '.agents/skills/review/notes.md',
    '.claude/skills/review/SKILL.md',
    '.claude/skills/review/notes.md',
  ]);

  const noChange = await invokeLifecycle(fixture, fixture.project, 'update', ['skill', 'review'], confirm);
  assert.equal(noChange.code, 0);
  assert.equal(confirmations, 2);
  assert.match(noChange.stdout, /no files changed/);
});

test('available-skills plans and updates only catalog-pin drift in managed project scope', async (t) => {
  const fixture = await lifecycleFixture(t);
  fixture.setLatestRef(fixture.secondRef);
  const install = await invokeLifecycle(fixture, fixture.project, 'install', ['skill', 'review']);
  assert.equal(install.code, 0);
  fixture.resources[0].sourceRef = fixture.unrelatedRef;
  const unchanged = await invokeLifecycle(fixture, fixture.project, 'update', ['--available-skills']);
  assert.equal(unchanged.code, 0);
  assert.match(unchanged.stdout, /no files changed/);
  fixture.resources[0].sourceRef = fixture.secondRef;
  fixture.resources[0].source_tree = fixture.skillTree(fixture.secondRef);

  const preview = await invokeLifecycle(fixture, fixture.project, 'update', [
    '--available-skills',
    '--dry-run',
    '--json',
  ]);
  const report = JSON.parse(preview.stdout);
  assert.equal(preview.code, 0);
  assert.equal(report.dry_run, true);
  assert.ok(report.resources.some(({ id, status }) => id === 'review' && status === 'planned'));
  assert.ok(
    report.actions.some(({ action, path }) => action === 'overwrite' && path === '.agents/skills/review/SKILL.md'),
  );
  assert.equal(
    await readFile(join(fixture.project, '.agents', 'skills', 'review', 'SKILL.md'), 'utf8'),
    '# Review v1\n',
  );

  const updated = await invokeLifecycle(fixture, fixture.project, 'update', ['--available-skills']);
  assert.equal(updated.code, 0);
  assert.equal(
    await readFile(join(fixture.project, '.agents', 'skills', 'review', 'SKILL.md'), 'utf8'),
    '# Review v2\n',
  );
  const noLongerAvailable = await invokeLifecycle(fixture, fixture.project, 'update', ['--available-skills']);
  assert.equal(noLongerAvailable.code, 0);
  assert.match(noLongerAvailable.stdout, /no files changed/);
});

test('a bulk upstream skill update does not reoffer previously checked catalog trees', async (t) => {
  const fixture = await lifecycleFixture(t);
  fixture.resources.push({
    ...fixture.resources[0],
    id: 'triage',
    path: 'skills/triage',
    source_tree: exec('-C', fixture.repository, 'rev-parse', `${fixture.firstRef}:skills/triage`),
  });
  for (const id of ['review', 'triage']) {
    assert.equal((await invokeLifecycle(fixture, fixture.project, 'install', ['skill', id])).code, 0);
  }
  fixture.setLatestRef(fixture.secondRef);
  assert.equal((await invokeLifecycle(fixture, fixture.project, 'update', [])).code, 0);
  for (const [id, heading] of [
    ['review', 'Review'],
    ['triage', 'Triage'],
  ]) {
    assert.equal(
      await readFile(join(fixture.project, '.agents', 'skills', id, 'SKILL.md'), 'utf8'),
      `# ${heading} v2\n`,
    );
  }
  const { ctx, output } = fixture.context(fixture.project);
  const status = await runCheckCommand(['--json'], ctx);
  assert.deepEqual(
    JSON.parse(output().stdout).resources.map(({ id, issues }) => [id, issues]),
    [
      ['review', []],
      ['triage', []],
    ],
  );
  assert.equal(status, 0);
});

test('uninstall forgets a missing entry point and plans owned companion removal separately', async (t) => {
  const fixture = await lifecycleFixture(t);
  await invokeLifecycle(fixture, fixture.project, 'install', ['skill', 'review']);
  const entry = join(fixture.project, '.agents', 'skills', 'review', 'SKILL.md');
  const companion = join(fixture.project, '.agents', 'skills', 'review', 'notes.md');
  await rm(entry);

  const preview = await invokeLifecycle(fixture, fixture.project, 'uninstall', [
    'skill',
    'review',
    '--dry-run',
    '--json',
  ]);
  const report = JSON.parse(preview.stdout);
  assert.equal(preview.code, 0);
  assert.ok(report.actions.some(({ action, path }) => action === 'forget' && path === null));
  assert.ok(
    report.actions.some(({ action, path }) => action === 'remove' && path === '.agents/skills/review/notes.md'),
  );
  assert.ok(
    !report.actions.some(({ action, path }) => action === 'remove' && path === '.agents/skills/review/SKILL.md'),
  );

  let prompt = '';
  const removed = await invokeLifecycle(fixture, fixture.project, 'uninstall', ['skill', 'review'], async (value) => {
    prompt = value;
    return true;
  });
  assert.equal(removed.code, 0);
  assert.match(prompt, /Forget missing entry point/);
  await assert.rejects(readFile(companion), { code: 'ENOENT' });
});

test('force updates and uninstalls only reviewed owned changes and operation locks refuse mutation', async (t) => {
  const fixture = await lifecycleFixture(t);
  let prompt = '';
  const confirm = async (value) => {
    prompt = value;
    return true;
  };
  await invokeLifecycle(fixture, fixture.project, 'install', ['skill', 'review'], confirm);
  const target = join(fixture.project, '.agents', 'skills', 'review', 'SKILL.md');
  await writeFile(target, 'local edit before force\n');
  fixture.setLatestRef(fixture.firstRef);
  const forcedUpdate = await invokeLifecycle(
    fixture,
    fixture.project,
    'update',
    ['skill', 'review', '--force'],
    confirm,
  );
  assert.equal(forcedUpdate.code, 0);
  assert.match(prompt, /Force change \.agents\/skills\/review\/SKILL\.md/);
  assert.equal(await readFile(target, 'utf8'), '# Review v1\n');

  await writeFile(target, 'local edit before uninstall\n');
  const operationLock = join(fixture.project, '.kitia-operation.lock');
  await writeFile(operationLock, 'active operation');
  await assert.rejects(
    runStandaloneLifecycleCommand(
      'uninstall',
      ['skill', 'review', '--force'],
      fixture.context(fixture.project, confirm).ctx,
    ),
    /operation lock exists/,
  );
  assert.equal(await readFile(target, 'utf8'), 'local edit before uninstall\n');
  await rm(operationLock);

  const removed = await invokeLifecycle(fixture, fixture.project, 'uninstall', ['skill', 'review', '--force'], confirm);
  assert.equal(removed.code, 0);
  await assert.rejects(readFile(target), { code: 'ENOENT' });
  const lock = JSON.parse(await readFile(join(fixture.project, '.agents', 'kitia-lock.json'), 'utf8'));
  assert.equal(lock.sources.Team.skills.review, undefined);
});

test('standalone argv honors User and Project destination rules and reports invalid combinations', async (t) => {
  const fixture = await lifecycleFixture(t);
  const userInstall = await invokeLifecycle(fixture, fixture.home, 'install', [
    'agent',
    'reviewer',
    '--scope',
    'user',
    '--destination',
    'claude',
  ]);
  assert.equal(userInstall.code, 0);
  assert.equal(await readFile(join(fixture.home, '.claude', 'agents', 'reviewer.md'), 'utf8'), '# Reviewer\n');
  await assert.rejects(readFile(join(fixture.project, '.claude', 'agents', 'reviewer.md')), { code: 'ENOENT' });
  const userCopilot = await invokeLifecycle(fixture, fixture.home, 'install', [
    'agent',
    'reviewer',
    '--scope',
    'user',
    '--destination',
    'copilot',
  ]);
  assert.equal(userCopilot.code, 0);
  assert.equal(await readFile(join(fixture.home, '.copilot', 'agents', 'reviewer.agent.md'), 'utf8'), '# Reviewer\n');
  assert.equal(
    (await invokeLifecycle(fixture, fixture.home, 'update', ['agent', 'reviewer', '--scope', 'user'])).code,
    0,
  );
  await assert.rejects(readFile(join(fixture.home, '.github', 'agents', 'reviewer.agent.md')), { code: 'ENOENT' });

  const auditPreview = await invokeLifecycle(fixture, fixture.project, 'install', [
    'skill',
    'review',
    '--audit',
    '--dry-run',
    '--json',
  ]);
  assert.equal(auditPreview.code, 0);
  assert.equal(JSON.parse(auditPreview.stdout).status, 'ok');

  const projectInstruction = await invokeLifecycle(fixture, fixture.project, 'install', [
    'instruction',
    'rules',
    '--ref',
    fixture.firstRef,
    '--destination',
    'copilot',
    '--destination',
    'claude',
  ]);
  assert.equal(projectInstruction.code, 0);
  assert.equal(
    await readFile(join(fixture.project, '.github', 'instructions', 'rules.instructions.md'), 'utf8'),
    '---\napplyTo: "src/**/*.js, test/**"\n---\n\n# Rules\n',
  );
  assert.equal(
    await readFile(join(fixture.project, '.claude', 'rules', 'rules.md'), 'utf8'),
    '---\npaths: ["src/**/*.js","test/**"]\n---\n\n# Rules\n',
  );
  const lock = JSON.parse(await readFile(join(fixture.project, '.agents', 'kitia-lock.json'), 'utf8'));
  assert.equal(lock.sources.Team.instructions.rules.source_path, 'instructions/rules.instructions.md');
  assert.deepEqual(lock.sources.Team.instructions.rules.apply_to, ['src/**/*.js', 'test/**']);

  const explicitTargetInstall = await invokeLifecycle(fixture, fixture.project, 'install', [
    'skill',
    'review',
    '--target',
    fixture.home,
  ]);
  assert.equal(explicitTargetInstall.code, 0);
  const ambiguousReplacement = await invokeLifecycle(fixture, fixture.project, 'install', [
    'skill',
    'review',
    '--target',
    fixture.home,
    '--ref',
    fixture.secondRef,
    '--dry-run',
    '--json',
  ]);
  assert.equal(ambiguousReplacement.code, 1);
  assert.equal(JSON.parse(ambiguousReplacement.stdout).status, 'error');

  for (const [command, args] of [
    ['install', ['instruction', 'rules', '--scope', 'user', '--dry-run', '--json']],
    ['install', ['skill', 'review', '--scope', 'user', '--target', fixture.project, '--dry-run', '--json']],
    ['install', ['skill', 'review', '--destination', 'standard', '--destination', 'standard', '--dry-run', '--json']],
    ['update', ['--available-skills', '--force', '--dry-run', '--json']],
    ['update', ['--unknown', '--dry-run', '--json']],
  ]) {
    let stdout = '';
    const { ctx } = fixture.context(fixture.project);
    ctx.stdout = { write: (text) => (stdout += text) };
    const status = await runStandaloneLifecycleCommand(command, args, ctx);
    assert.equal(status, 1);
    assert.equal(JSON.parse(stdout).status, 'error');
  }
});

test('CLI reviews exact operation and requires consent before applying it', async () => {
  const calls = [];
  const review = { operation: 'update', paths: ['.agents/skills/formatter/SKILL.md'], sourceRef: 'pin' };
  const result = await runInstallationLifecycleCommand(request, {
    installations: {
      async review(value) {
        calls.push(['review', value]);
        return review;
      },
      async applyReview(value) {
        calls.push(['apply', value]);
        return { updated: review.paths };
      },
    },
    async confirm(value) {
      calls.push(['confirm', value]);
      return true;
    },
  });

  assert.deepEqual(result, { updated: review.paths });
  assert.deepEqual(
    calls.map(([type]) => type),
    ['review', 'confirm', 'apply'],
  );
  assert.equal(calls[1][1], review);
  assert.equal(calls[2][1], review);
});

test('CLI cancellation leaves a reviewed lifecycle operation unapplied', async () => {
  let applied = false;
  const result = await runInstallationLifecycleCommand(request, {
    installations: {
      async review() {
        return { operation: 'update' };
      },
      async applyReview() {
        applied = true;
      },
    },
    async confirm() {
      return false;
    },
  });

  assert.deepEqual(result, { cancelled: true });
  assert.equal(applied, false);
});
