'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { createSourceIndex } = require('../dist/core/catalogs/discovery.js');
const {
  recordSourceInstallation,
  readInstallState,
  setSourceResourceRecord,
} = require('../dist/core/inventory/inventory.js');
const {
  addInventoryStateToPlan,
  installedFingerprint,
  writeInstallPlan,
} = require('../dist/core/installations/files.js');
const { executeInstallationOperation } = require('../dist/core/installations/lifecycle.js');
const { main: runCliMain } = require('../dist/kitia.js');
const { setupTemporaryDirectory, writeJson, createSource } = require('./fixtures/source-catalog-fixtures.js');

const makeTemporaryDirectory = setupTemporaryDirectory();

test('available skill updates plan and apply only eligible installations in the requested scopes', () => {
  const temporary = makeTemporaryDirectory('kitia-available-skill-updates-');
  const config = path.join(temporary, 'config');
  const targets = { project: path.join(temporary, 'project'), user: path.join(temporary, 'user') };
  const oldRef = 'a'.repeat(40);
  const sourceRef = 'b'.repeat(40);
  const latestTree = 'c'.repeat(40);
  const sourceRepository = 'example/skill-updates';
  const resources = [
    ['outdated', 'skill', 'skills/outdated'],
    ['current', 'skill', 'skills/current'],
    ['modified', 'skill', 'skills/modified'],
    ['equivalent', 'skill', 'skills/equivalent'],
    ['reviewer', 'agent', 'agents/reviewer.md'],
    ['rules', 'instruction', 'instructions/rules.md'],
  ].map(([id, kind, source_path]) => ({
    id,
    kind,
    source_path,
    description: `Fixture ${id}.`,
    license_status: 'MIT',
    ...(kind === 'skill'
      ? { source_tree: id === 'equivalent' ? oldRef : sourceRef }
      : {
          destination_digests:
            kind === 'agent' ? { default: 'd'.repeat(64) } : { applyTo: 'd'.repeat(64), paths: 'e'.repeat(64) },
        }),
  }));
  const registry = {
    catalog_version: 1,
    sources: [{ name: 'Test', repository: `https://github.com/${sourceRepository}` }],
  };
  writeJson(path.join(config, 'catalogSources.json'), registry);
  writeJson(path.join(config, 'source-catalogs/catalogSources.json'), registry);
  writeJson(path.join(config, 'source-catalogs/Test.json'), {
    catalog_version: 1,
    catalog_name: 'Test',
    source_repository: sourceRepository,
    source_ref: sourceRef,
    resources,
  });

  function skillContent(id, ref, tree = ref, pinned = true) {
    return `---\nname: ${id}\ndescription: Fixture ${id}.\nmetadata:\n  github-repo: "https://github.com/${sourceRepository}"\n  github-path: "skills/${id}"\n  github-ref: "${ref}"\n  github-tree-sha: "${tree}"\n${pinned ? `  github-pinned: "${ref}"\n` : ''}---\n\nFixture body.\n`;
  }
  for (const [scope, target] of Object.entries(targets)) {
    fs.mkdirSync(target);
    const install = (relative, content) => {
      const file = path.join(target, relative);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content);
      return file;
    };
    install('.agents/skills/unmanaged/SKILL.md', '---\nname: unmanaged\ndescription: Local fixture.\n---\n');
    const state = readInstallState(target);
    for (const entry of scope === 'project' ? resources : [resources[0]]) {
      const { id, kind } = entry;
      const ref = id === 'current' || id === 'outdated' ? sourceRef : oldRef;
      const relative =
        kind === 'skill'
          ? `.agents/skills/${id}/SKILL.md`
          : kind === 'agent'
            ? `.github/agents/${id}.agent.md`
            : `.github/instructions/${id}.instructions.md`;
      const file = install(
        relative,
        kind === 'skill' ? skillContent(id, ref, id === 'outdated' ? oldRef : ref) : 'Installed fixture.\n',
      );
      setSourceResourceRecord(
        state,
        { ...entry, catalog: 'Test', source_repository: sourceRepository, source_ref: ref },
        { [relative]: installedFingerprint(target, relative) },
      );
      if (id === 'modified') fs.appendFileSync(file, '\nLocal edit.\n');
    }
    const plan = new Map();
    addInventoryStateToPlan(plan, state);
    writeInstallPlan(plan, target);
  }

  const preload = path.resolve(__dirname, 'gh-process-preload.cjs');
  const fixture = path.join(temporary, 'gh.cjs');
  const calls = path.join(temporary, 'calls.jsonl');
  fs.writeFileSync(
    fixture,
    `
    const fs = require('node:fs');
    const path = require('node:path');
    const args = process.argv.slice(2);
    if (args[0] === 'api') { console.log(require(${JSON.stringify(require.resolve('./fixtures/source-catalog-fixtures.js'))}).skillTreeFixture(args).stdout); process.exit(0); }
    fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify(args) + '\\n');
    if (args[0] !== 'skill' || args[1] !== 'update' || args.at(-1) !== 'outdated' ||
        args.includes('--dry-run') || args.includes('--force') || args.includes('--pin') || !args.includes('--all')) {
      throw new Error('Unexpected GitHub request: ' + JSON.stringify(args));
    }
    const destination = args[args.indexOf('--dir') + 1];
    const skill = path.join(destination, 'outdated', 'SKILL.md');
    const body = fs.readFileSync(skill, 'utf8');
    if (!args.includes('--unpin') || !body.includes('github-pinned:')) throw new Error('Expected an outdated pinned copy');
    fs.writeFileSync(skill, ${JSON.stringify(skillContent('outdated', 'main', latestTree, false))});
    console.log('Updated outdated');
  `,
  );
  const run = (args) => {
    const child = spawnSync(process.execPath, ['--require', preload, ...args], {
      env: { ...process.env, KITIA_CONFIG_DIR: config, KITIA_TEST_GH_SCRIPT: fixture },
      encoding: 'utf8',
    });
    assert.equal(child.status, 0, child.stderr || child.stdout || child.error?.message);
    return JSON.parse(child.stdout);
  };
  const { actions } = run([
    path.resolve(__dirname, '../dist/kitia.js'),
    'update',
    '--available-skills',
    '--target',
    targets.project,
    '--dry-run',
    '--json',
  ]);
  assert.deepEqual(
    actions.map(({ resource: { id } }) => id),
    ['outdated'],
  );
  assert.equal(fs.existsSync(calls), false);
  assert.equal(actions[0].action, 'delegate_update');
  assert.deepEqual(actions[0].command.args.slice(0, 2), ['skill', 'update']);
  assert.ok(actions[0].command.args.includes('--unpin'));

  const { inventory } = run([
    '-e',
    `
    const { runOperation } = require(${JSON.stringify(path.resolve(__dirname, '../dist/application/worker-client.js'))});
    runOperation({ task: 'inventory-read', targets: ${JSON.stringify(targets)} }, undefined,
      { execArgv: ['--require', ${JSON.stringify(preload)}] })
      .then(result => console.log(JSON.stringify(result)), error => { console.error(error); process.exitCode = 1; });
  `,
  ]);
  assert.deepEqual(inventory.errors, []);
  assert.equal(
    inventory.resources.find(({ id, scope }) => id === 'outdated' && scope === 'project').issues[0].code,
    'UPDATE_AVAILABLE',
  );
  assert.equal(fs.existsSync(calls), false, 'Reading inventory never invokes GitHub CLI');

  const update = (scope) =>
    run([
      '-e',
      `
    const { runOperation } = require(${JSON.stringify(path.resolve(__dirname, '../dist/application/worker-client.js'))});
    runOperation({ task: 'inventory-update-skills', targets: ${JSON.stringify(targets)}, scope: ${JSON.stringify(scope)} },
      undefined, { execArgv: ['--require', ${JSON.stringify(preload)}] })
      .then(result => console.log(JSON.stringify(result)), error => { console.error(error); process.exitCode = 1; });
  `,
    ]);
  const projectResult = update('project');
  assert.deepEqual(projectResult.failures, []);
  const byScopeAndId = (scope, id) => projectResult.resources.find((entry) => entry.scope === scope && entry.id === id);
  assert.equal(byScopeAndId('project', 'outdated').version, latestTree.slice(0, 7));
  assert.equal(byScopeAndId('user', 'outdated').version, sourceRef.slice(0, 7));
  assert.equal(readInstallState(targets.project).sources.Test.skills.outdated.source_ref, undefined);
  for (const id of ['equivalent', 'modified', 'reviewer', 'rules']) {
    assert.equal(byScopeAndId('project', id).version, oldRef.slice(0, 7), `${id} must not update`);
  }
  assert.equal(byScopeAndId('project', 'equivalent').status, 'current');
  assert.equal(byScopeAndId('project', 'modified').status, 'attention');
  assert.equal(byScopeAndId('project', 'outdated').status, 'current');
  assert.deepEqual(projectResult.errors, []);
  for (const id of ['reviewer', 'rules']) {
    assert.ok(
      byScopeAndId('project', id).issues.some(({ code }) => code === 'UPDATE_AVAILABLE'),
      `${id} has a newer pin`,
    );
  }

  const untracked = path.join(targets.user, '.agents/skills/outdated/local-notes.md');
  fs.writeFileSync(untracked, 'Local content');
  const rejected = update('user');
  assert.match(rejected.failures[0]?.message, /untracked local files/);
  assert.equal(fs.readFileSync(untracked, 'utf8'), 'Local content');
  fs.unlinkSync(untracked);

  // A locked project must not prevent a separate user inventory from updating.
  const { acquireOperationLock } = require('../dist/core/installations/lock.js');
  const release = acquireOperationLock(targets.project);
  try {
    const both = update(undefined);
    assert.deepEqual(
      both.failures.map(({ scope }) => scope),
      ['project'],
    );
    assert.match(both.failures[0].message, /operation is locked/);
    assert.equal(
      both.resources.find(({ scope, id }) => scope === 'user' && id === 'outdated').version,
      latestTree.slice(0, 7),
    );
  } finally {
    release();
  }
  const noUpdates = update(undefined);
  assert.deepEqual(noUpdates.failures, []);
  assert.deepEqual(noUpdates.messages, ['project: No skill updates available.', 'user: No skill updates available.']);
  assert.deepEqual(
    fs
      .readFileSync(calls, 'utf8')
      .trim()
      .split('\n')
      .map((line) => {
        const args = JSON.parse(line);
        return args[args.indexOf('--dir') + 1];
      }),
    [targets.project, targets.user].map((target) => path.join(fs.realpathSync(target), '.agents/skills')),
  );
});

test('dashboard update reaches the production CLI and reports a safe local-conflict failure', async () => {
  const temporary = makeTemporaryDirectory('kitia-dashboard-update-cli-');
  const configDirectory = path.join(temporary, 'config');
  const sourceIndexDirectory = path.join(configDirectory, 'source-catalogs');
  const target = path.join(temporary, 'project');
  const repository = 'https://github.com/example/dashboard-update';
  const previousConfigDirectory = process.env.KITIA_CONFIG_DIR;
  process.env.KITIA_CONFIG_DIR = configDirectory;
  fs.mkdirSync(target, { recursive: true });
  const source = createSource(temporary, 'dashboard-update-cli-upstream', repository);
  const configuration = { catalog_version: 1, sources: [{ name: 'Test', repository }] };
  writeJson(path.join(configDirectory, 'catalogSources.json'), configuration);
  writeJson(path.join(sourceIndexDirectory, 'catalogSources.json'), configuration);
  const index = createSourceIndex(repository, 'Test', source);
  writeJson(path.join(sourceIndexDirectory, 'Test.json'), index);
  const resource = {
    ...index.resources[0],
    catalog: 'Test',
    source_repository: index.source_repository,
    source_ref: index.source_ref,
    scope: 'project',
    managed: true,
  };
  const skillFile = path.join(target, '.agents/skills/demo-skill/SKILL.md');
  fs.mkdirSync(path.dirname(skillFile), { recursive: true });
  fs.writeFileSync(
    skillFile,
    [
      '---',
      'name: demo-skill',
      'description: A generated source skill.',
      'metadata:',
      `  github-repo: "https://github.com/${resource.source_repository}"`,
      `  github-path: "${resource.source_path}"`,
      `  github-ref: "${resource.source_ref}"`,
      `  github-pinned: "${resource.source_ref}"`,
      '---',
      '',
      'Synthetic installed skill.',
      '',
    ].join('\n'),
  );

  try {
    const relative = '.agents/skills/demo-skill/SKILL.md';
    recordSourceInstallation(
      resource,
      target,
      relative,
      new Map([[relative, installedFingerprint(target, relative)]]),
      { followsUpstream: false, installedTree: resource.source_tree },
    );
    fs.writeFileSync(skillFile, 'Locally modified content that the updater must protect.\n');
    await assert.rejects(
      executeInstallationOperation(
        {
          operation: 'update',
          resource,
          id: resource.id,
          kind: resource.kind,
          target,
          scope: 'project',
        },
        [resource],
      ),
      /Refusing to overwrite locally modified .*demo-skill.*SKILL\.md.*--force/,
    );
    const originalLog = console.log;
    const output = [];
    console.log = (line) => output.push(line);
    try {
      assert.equal(await runCliMain(['update', 'skill', 'demo-skill', '--target', target, '--dry-run', '--json']), 1);
    } finally {
      console.log = originalLog;
    }
    const report = JSON.parse(output.join('\n'));
    assert.equal(report.errors[0].code, 'LOCAL_CONFLICT');
    assert.match(report.errors[0].message, /locally modified/);
    assert.equal(fs.readFileSync(skillFile, 'utf8'), 'Locally modified content that the updater must protect.\n');
  } finally {
    if (previousConfigDirectory === undefined) delete process.env.KITIA_CONFIG_DIR;
    else process.env.KITIA_CONFIG_DIR = previousConfigDirectory;
  }
});
