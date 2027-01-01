import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

import { createInstalledInventoryReader } from '@grasdouble/kitia-node-adapters/inventory';

import { runCli } from '../../command-line/index.js';
import { runCheckCommand, runDashboardInventory } from '../command.js';

function stream() {
  return {
    value: '',
    write(text) {
      this.value += text;
    },
  };
}

function fingerprint(contents) {
  return createHash('sha256').update(contents).digest('hex');
}

async function writeResource(root, relativePath, contents) {
  const target = join(root, relativePath);
  await mkdir(join(target, '..'), { recursive: true });
  await writeFile(target, contents);
}

test('check reports managed project artifacts with lock paths and v1 status', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'kitia-check-project-'));
  const home = await mkdtemp(join(tmpdir(), 'kitia-check-home-'));
  const stdout = stream();
  const stderr = stream();
  try {
    const skillPath = '.agents/skills/review/SKILL.md';
    const agentPath = '.github/agents/helper.agent.md';
    const instructionPath = '.github/instructions/guide.instructions.md';
    await writeResource(cwd, skillPath, 'edited skill');
    await writeResource(cwd, agentPath, 'agent stays current');
    const lock = {
      lock_version: 1,
      catalog: 'grasdouble/Kitia',
      sources: {
        Team: {
          skills: {
            review: {
              source_repository: 'team/catalog',
              source_path: 'skills/review',
              source_ref: 'a'.repeat(40),
              installed_skill_trees: { [skillPath]: 'e'.repeat(40) },
              files: { [skillPath]: { sha256: fingerprint('original skill'), executable: false } },
            },
          },
          agents: {
            helper: {
              source_repository: 'Team/Catalog',
              source_path: 'agents/helper.agent.md',
              source_ref: 'b'.repeat(40),
              files: { [agentPath]: { sha256: fingerprint('agent stays current'), executable: false } },
            },
          },
          instructions: {
            guide: {
              source_repository: 'team/catalog',
              source_path: 'instructions',
              source_ref: 'c'.repeat(40),
              files: { [instructionPath]: { sha256: fingerprint('instruction'), executable: false } },
            },
          },
        },
      },
    };
    await writeResource(cwd, '.agents/kitia-lock.json', `${JSON.stringify(lock)}\n`);
    await writeResource(cwd, '.agents/skills/local/SKILL.md', 'local skill');
    await writeResource(cwd, '.agents/agents/manual.agent.md', 'local agent');
    await writeResource(cwd, '.agents/instructions/tips.instructions.md', 'local instruction');

    const catalogIndex = {
      async read() {
        return {
          resources: [
            {
              catalog: 'Team',
              kind: 'skill',
              id: 'review',
              sourceRepository: 'team/catalog',
              sourceRef: 'd'.repeat(40),
              source_tree: 'f'.repeat(40),
              path: 'skills/review',
            },
            {
              catalog: 'Team',
              kind: 'agent',
              id: 'helper',
              sourceRepository: 'team/catalog',
              sourceRef: 'd'.repeat(40),
              path: 'agents',
              entry: 'helper.agent.md',
              destination_digests: { default: fingerprint('agent stays current') },
            },
            {
              catalog: 'Team',
              kind: 'instruction',
              id: 'guide',
              sourceRepository: 'team/catalog',
              sourceRef: 'c'.repeat(40),
              path: 'instructions',
              entry: 'guide.instructions.md',
            },
          ],
          unavailable: [],
          empty: false,
        };
      },
    };
    const exitCode = await runCheckCommand(['--scope', 'project', '--target', cwd, '--json'], {
      cwd,
      home,
      stdout,
      stderr,
      catalogIndex,
    });

    const report = JSON.parse(stdout.value);
    assert.equal(exitCode, 2);
    assert.equal(stderr.value, '');
    assert.equal(report.schema_version, 1);
    assert.equal(report.command, 'check');
    assert.equal(report.status, 'attention');
    assert.equal(report.scope, 'project');
    assert.equal(report.target, resolve(cwd));
    assert.deepEqual(
      report.resources.map(({ catalog, kind, id, status }) => ({ catalog, kind, id, status })),
      [
        { catalog: 'Team', kind: 'skill', id: 'review', status: 'attention' },
        { catalog: 'Team', kind: 'agent', id: 'helper', status: 'current' },
        { catalog: 'Team', kind: 'instruction', id: 'guide', status: 'attention' },
      ],
    );
    assert.deepEqual(report.resources[0].issues, [
      { code: 'LOCAL_MODIFICATIONS', paths: [skillPath] },
      { code: 'UPDATE_AVAILABLE', paths: [skillPath] },
    ]);
    assert.deepEqual(report.resources[2].issues, [{ code: 'MISSING_FILES', paths: [instructionPath] }]);
    assert.deepEqual(report.resources[0].paths, [skillPath]);
    assert.equal(report.resources[0].source_repository, 'team/catalog');
    assert.equal(report.resources[0].source_path, 'skills/review');
    assert.equal(report.resources[0].version, 'aaaaaaa');
    const installed = await createInstalledInventoryReader().inspect({ scope: 'project', root: cwd });
    const managedSkill = installed.find(
      ({ catalog, kind, id }) => catalog === 'Team' && kind === 'skill' && id === 'review',
    );
    assert.equal(managedSkill.sourceRepository, 'team/catalog');
    const managedAgent = installed.find(
      ({ catalog, kind, id }) => catalog === 'Team' && kind === 'agent' && id === 'helper',
    );
    assert.equal(managedAgent.sourceRepository, 'Team/Catalog');
    assert.equal(managedAgent.sourcePath, 'agents/helper.agent.md');
    const unmanagedSkill = installed.find(({ managed, kind, id }) => !managed && kind === 'skill' && id === 'local');
    assert.equal(unmanagedSkill.status, 'unmanaged');
    assert.deepEqual(unmanagedSkill.issues, []);
    assert.equal(managedSkill.sourcePath, 'skills/review');
    assert.equal(managedSkill.sourceRef, 'a'.repeat(40));
    assert.deepEqual(managedSkill.files[skillPath], { sha256: fingerprint('original skill'), executable: false });
    stdout.value = '';
    assert.equal(
      await runCheckCommand(['--scope', 'project', '--target', cwd, '--catalog', 'team', '--json'], {
        cwd,
        home,
        stdout,
        stderr,
        catalogIndex,
        catalogDefinitions: { list: async () => [{ name: 'Team' }] },
      }),
      2,
    );
    assert.deepEqual(
      JSON.parse(stdout.value).resources.map(({ kind, id }) => ({ kind, id })),
      [
        { kind: 'skill', id: 'review' },
        { kind: 'agent', id: 'helper' },
        { kind: 'instruction', id: 'guide' },
      ],
    );
    assert.deepEqual(JSON.parse(await readFile(join(cwd, '.agents/kitia-lock.json'), 'utf8')), lock);
    assert.equal(await readFile(join(cwd, skillPath), 'utf8'), 'edited skill');
  } finally {
    await rm(cwd, { recursive: true, force: true });
    await rm(home, { recursive: true, force: true });
  }
});

test('check applies kind filtering to user scope and renders human attention status', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'kitia-check-project-'));
  const home = await mkdtemp(join(tmpdir(), 'kitia-check-home-'));
  const stdout = stream();
  const stderr = stream();
  try {
    await writeResource(home, '.agents/skills/personal/SKILL.md', 'personal skill');
    await writeResource(home, '.agents/agents/personal.agent.md', 'personal agent');
    const path = '.agents/skills/missing/SKILL.md';
    await writeResource(
      home,
      '.agents/kitia-lock.json',
      JSON.stringify({
        lock_version: 1,
        catalog: 'grasdouble/Kitia',
        sources: {
          Team: {
            skills: {
              missing: {
                source_repository: 'team/catalog',
                source_path: 'skills/missing',
                files: { [path]: { sha256: fingerprint('missing skill'), executable: false } },
              },
            },
          },
        },
      }),
    );

    const exitCode = await runCheckCommand(['--scope', 'user', '--kind', 'skill'], {
      cwd,
      home,
      stdout,
      stderr,
    });

    assert.equal(exitCode, 1);
    assert.equal(stderr.value, '');
    assert.match(stdout.value, /^Check: attention\n/);
    assert.match(stdout.value, /user · skill · missing/);
    assert.match(stdout.value, /MISSING_FILES/);
    assert.match(stdout.value, /\.agents\/skills\/missing\/SKILL\.md/);
    assert.doesNotMatch(stdout.value, /personal|schema_version/);
    stdout.value = '';
    assert.equal(await runCheckCommand(['--scope', 'user', '--kind', 'agent'], { cwd, home, stdout, stderr }), 0);
    assert.match(stdout.value, /No managed standalone installations found/);
    stdout.value = '';
    assert.equal(
      await runCli(['check', '--scope', 'user', '--kind', 'instruction', '--json'], { cwd, home, stdout, stderr }),
      1,
    );
    assert.equal(stderr.value, '');
    const rejected = JSON.parse(stdout.value);
    assert.equal(rejected.errors[0].code, 'INVALID_ARGUMENT');
    assert.match(rejected.errors[0].message, /Project-only/);
  } finally {
    await rm(cwd, { recursive: true, force: true });
    await rm(home, { recursive: true, force: true });
  }
});

test('dashboard inventory aggregates real project and user artifacts and ignores attention for status', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'kitia-dashboard-project-'));
  const home = await mkdtemp(join(tmpdir(), 'kitia-dashboard-home-'));
  const stdout = stream();
  const stderr = stream();
  let catalogReads = 0;
  const ctx = {
    cwd,
    home,
    stdout,
    stderr,
    catalogIndex: {
      async read() {
        catalogReads += 1;
        return { resources: [], unavailable: [], empty: true };
      },
    },
  };
  try {
    await writeResource(cwd, '.agents/skills/project-skill/SKILL.md', 'project artifact');
    await writeResource(home, '.agents/agents/user-agent.agent.md', 'user artifact');

    assert.equal(await runDashboardInventory(ctx), 0);
    assert.equal(catalogReads, 1);
    assert.match(stdout.value, /PROJECT \(1\)/);
    assert.match(stdout.value, /USER \(1\)/);
    assert.match(stdout.value, /project-skill/);
    assert.match(stdout.value, /user-agent/);
    assert.equal(stderr.value, '');

    stdout.value = '';
    ctx.catalogIndex.read = async () => ({
      resources: [],
      unavailable: [{ catalog: 'Team', error: { message: 'index unavailable' } }],
      empty: false,
    });
    assert.equal(await runDashboardInventory(ctx), 1);
    assert.match(stdout.value, /Catalog Team is unavailable: index unavailable/);

    const invalidHome = join(cwd, 'not-a-directory');
    await writeFile(invalidHome, 'not a directory');
    stdout.value = '';
    ctx.home = invalidHome;
    ctx.catalogIndex.read = async () => ({ resources: [], unavailable: [], empty: true });
    assert.equal(await runDashboardInventory(ctx), 1);
    assert.match(stdout.value, /Error: user inventory: Target must be an existing directory/);
  } finally {
    await rm(cwd, { recursive: true, force: true });
    await rm(home, { recursive: true, force: true });
  }
});

test('a dashboard without a terminal prints the inventory instead of opening', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'kitia-dashboard-host-project-'));
  const home = await mkdtemp(join(tmpdir(), 'kitia-dashboard-host-home-'));
  const configDir = join(cwd, 'isolated-config');
  const stdout = stream();
  const stderr = stream();
  try {
    await mkdir(configDir);
    await writeResource(cwd, '.github/skills/project-review/SKILL.md', 'project review');
    await writeResource(cwd, '.vibe/skills/vibe-review/SKILL.md', 'vibe review');
    await writeResource(cwd, '.claude/agents/assistant.md', 'assistant agent');
    await writeResource(cwd, '.github/instructions/policy.instructions.md', 'copilot instruction');
    await writeResource(cwd, '.claude/rules/quiet.md', 'claude instruction');
    await writeResource(home, '.copilot/agents/user-review.agent.md', 'user review');
    await writeResource(home, '.copilot/skills/copilot-review/SKILL.md', 'copilot skill');
    await writeResource(home, '.claude/skills/claude-review/SKILL.md', 'claude skill');
    await writeResource(home, '.vibe/skills/user-vibe/SKILL.md', 'user vibe');
    await writeResource(home, '.copilot/instructions/ignored.instructions.md', 'user instructions are unsupported');

    // Only the output is piped: no dashboard can be drawn there.
    const exitCode = await runCli(['dashboard'], {
      cwd,
      home,
      configDir,
      stdout,
      stderr,
      stdin: { isTTY: true, setRawMode() {} },
      launchDashboard: () => assert.fail('The dashboard must not open'),
    });

    assert.equal(exitCode, 0);
    assert.match(stdout.value, /PROJECT \(5\)\n/);
    assert.match(stdout.value, /USER \(4\)\n/);
    assert.match(stdout.value, /project-review/);
    assert.match(stdout.value, /\.github\/skills\/project-review\/SKILL\.md/);
    assert.match(stdout.value, /\.claude\/rules\/quiet\.md/);
    assert.match(stdout.value, /user-review/);
    assert.match(stdout.value, /\.copilot\/agents\/user-review\.agent\.md/);
    assert.match(stdout.value, /\.vibe\/skills\/user-vibe\/SKILL\.md/);
    assert.doesNotMatch(stdout.value, /ignored\.instructions\.md/);
    assert.equal(stderr.value, '');
  } finally {
    await rm(cwd, { recursive: true, force: true });
    await rm(home, { recursive: true, force: true });
  }
});

test('check distinguishes unavailable catalogs, removed resources, and deprecated entries', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'kitia-check-catalog-status-'));
  const home = await mkdtemp(join(tmpdir(), 'kitia-check-catalog-home-'));
  const stdout = stream();
  const stderr = stream();
  const records = [
    ['Team', 'skills', 'current', '.agents/skills/current/SKILL.md'],
    ['Gone', 'agents', 'removed', '.github/agents/removed.agent.md'],
    ['Unknown', 'skills', 'unknown', '.agents/skills/unknown/SKILL.md'],
  ];
  try {
    const sources = {};
    for (const [catalog, collection, id, path] of records) {
      await writeResource(cwd, path, `${catalog}:${id}`);
      const kind = collection.slice(0, -1);
      sources[catalog] = {
        [collection]: {
          [id]: {
            source_repository: `${catalog.toLowerCase()}/catalog`,
            source_path: kind === 'skill' ? `skills/${id}` : `${kind}s/${id}.md`,
            source_ref: 'a'.repeat(40),
            files: { [path]: { sha256: fingerprint(`${catalog}:${id}`), executable: false } },
          },
        },
      };
    }
    await writeResource(
      cwd,
      '.agents/kitia-lock.json',
      JSON.stringify({ lock_version: 1, catalog: 'grasdouble/Kitia', sources }),
    );
    const exitCode = await runCheckCommand(['--json'], {
      cwd,
      home,
      stdout,
      stderr,
      catalogIndex: {
        async read() {
          return {
            resources: [
              {
                catalog: 'Team',
                kind: 'skill',
                id: 'current',
                status: 'deprecated',
                sourceRepository: 'team/catalog',
                sourceRef: 'b'.repeat(40),
                path: 'skills/current',
                entry: 'SKILL.md',
              },
            ],
            unavailable: [{ catalog: 'Unknown', error: { message: 'index unavailable' } }],
            empty: false,
          };
        },
      },
    });
    const report = JSON.parse(stdout.value);
    assert.equal(exitCode, 2);
    assert.equal(report.status, 'attention');
    assert.equal(Object.hasOwn(report, 'scope'), false);
    assert.deepEqual(
      report.resources.map(({ catalog, id, issues }) => ({ catalog, id, issues: issues.map(({ code }) => code) })),
      [
        { catalog: 'Team', id: 'current', issues: ['DEPRECATED', 'UPDATE_STATUS_UNKNOWN'] },
        { catalog: 'Gone', id: 'removed', issues: ['REMOVED_FROM_CATALOG'] },
        { catalog: 'Unknown', id: 'unknown', issues: ['UPDATE_STATUS_UNKNOWN'] },
      ],
    );
    assert.equal(report.warnings[0].code, 'CATALOG_UNAVAILABLE');
    assert.equal(stderr.value, '');
  } finally {
    await rm(cwd, { recursive: true, force: true });
    await rm(home, { recursive: true, force: true });
  }
});

test('check help and unknown catalog errors avoid inventory reads', async () => {
  const stdout = stream();
  const stderr = stream();
  let indexRead = false;
  const ctx = {
    cwd: '/tmp/project',
    home: '/tmp/home',
    stdout,
    stderr,
    catalogDefinitions: { list: async () => [] },
    catalogIndex: {
      async read() {
        indexRead = true;
        return { resources: [], unavailable: [], empty: true };
      },
    },
  };
  assert.equal(await runCheckCommand(['--help'], ctx), 0);
  assert.match(stdout.value, /^Usage: kitia check/);
  stdout.value = '';
  await assert.rejects(runCheckCommand(['--catalog', 'missing'], ctx), /Unknown catalog: missing/);
  assert.equal(stdout.value, '');
  assert.equal(stderr.value, '');
  assert.equal(indexRead, false);
});

test('check rejects target with user scope without writing either stream', async () => {
  const stdout = stream();
  const stderr = stream();
  await assert.rejects(
    runCheckCommand(['--scope', 'user', '--target', '/tmp/other'], {
      cwd: '/tmp/project',
      home: '/tmp/home',
      stdout,
      stderr,
    }),
    /cannot be combined with --target/,
  );
  assert.equal(stdout.value, '');
  assert.equal(stderr.value, '');
});
