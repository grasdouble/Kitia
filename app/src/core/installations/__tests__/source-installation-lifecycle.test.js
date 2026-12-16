'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { uninstallSourceResource, updateSourceResources } = require('../mutations.ts');
const { runGhSkill, buildSourceSkillArgs } = require('../gh-skill.ts');
const { readInstalledSourceSkills, readInstallState } = require('../../inventory/inventory.ts');
const { runSourceOperation } = require('../lifecycle.ts');
const { installedFingerprint } = require('../files.ts');
const { checkInstalledResources } = require('../../inventory/checks.ts');
const { setupTemporaryDirectory, skillTreeFixture } = require('../../../../test/fixtures/source-catalog-fixtures.js');

const makeTemporaryDirectory = setupTemporaryDirectory();

test(
  'source mode repair refuses linked, locally changed or unverifiable files without publishing inventory',
  { skip: process.platform === 'win32' },
  () => {
    const root = makeTemporaryDirectory('kitia-skill-mode-safety-');
    const outside = path.join(root, 'outside.sh');
    const pristine = '#!/bin/sh\n';
    fs.writeFileSync(outside, pristine, { mode: 0o644 });
    const sha = createHash('sha1')
      .update(`blob ${Buffer.byteLength(pristine)}\0`)
      .update(pristine)
      .digest('hex');
    const resource = {
      catalog: 'Fixture',
      kind: 'skill',
      id: 'demo',
      license_status: 'MIT',
      source_repository: 'example/team',
      source_path: 'skills/demo',
      source_ref: 'a'.repeat(40),
    };
    const expectedTree = 'b'.repeat(40);
    for (const [scenario, error] of [
      ['symlink', /symbolic link/],
      ['hardlink', /linked or replaced/],
      ['different bytes', /differs from its source/],
      ['missing file', { code: 'STALE_SOURCE' }],
      ['local edit', { code: 'STALE_SOURCE' }],
      ['truncated tree', { code: 'GH_SKILL_TREE_FAILED' }],
      ['wrong tree', { code: 'GH_SKILL_TREE_FAILED' }],
      ['failed lookup', { code: 'GH_SKILL_TREE_FAILED' }],
      ['changed entry', { code: 'STALE_SOURCE' }],
    ]) {
      const target = path.join(root, scenario);
      fs.mkdirSync(target);
      const skill = path.join(target, '.agents/skills/demo');
      const entry = path.join(skill, 'SKILL.md');
      const script = path.join(skill, 'run.sh');
      assert.throws(
        () =>
          runSourceOperation({ action: 'install', resource, target }, (args) => {
            if (args[0] !== 'api') {
              fs.mkdirSync(skill, { recursive: true });
              fs.writeFileSync(
                entry,
                `---\nname: demo\ndescription: Fixture.\nmetadata:\n  github-repo: ${resource.source_repository}\n  github-path: ${resource.source_path}\n  github-pinned: ${resource.source_ref}\n  github-tree-sha: ${expectedTree}\n---\nFixture.\n`,
              );
              if (scenario === 'symlink') fs.symlinkSync(outside, script);
              else if (scenario === 'hardlink') fs.linkSync(outside, script);
              else if (scenario !== 'missing file')
                fs.writeFileSync(script, scenario === 'different bytes' ? `${pristine}echo edited\n` : pristine, {
                  mode: 0o644,
                });
              return 0;
            }
            if (scenario === 'failed lookup') return { status: 1, stderr: 'Unauthorized' };
            if (scenario === 'local edit') fs.appendFileSync(script, 'echo edited\n');
            if (scenario === 'changed entry') fs.appendFileSync(entry, 'Local changes.\n');
            return {
              status: 0,
              stdout: JSON.stringify({
                sha: scenario === 'wrong tree' ? 'c'.repeat(40) : expectedTree,
                truncated: scenario === 'truncated tree',
                tree: [
                  { type: 'blob', path: 'SKILL.md', mode: '100644', sha },
                  { type: 'blob', path: 'run.sh', mode: '100755', sha },
                  { type: 'blob', path: '../../../../outside.sh', mode: '100755', sha },
                ],
              }),
            };
          }),
        error,
        scenario,
      );
      if (scenario === 'missing file') assert.equal(fs.existsSync(script), false);
      else {
        assert.equal(fs.statSync(script).mode & 0o111, 0, scenario);
        assert.equal(
          fs.readFileSync(script, 'utf8'),
          ['local edit', 'different bytes'].includes(scenario) ? `${pristine}echo edited\n` : pristine,
          scenario,
        );
      }
      assert.equal(fs.existsSync(path.join(target, '.agents/kitia-lock.json')), false, scenario);
    }
    assert.equal(fs.statSync(outside).mode & 0o111, 0);
  },
);

test('install, reinstall, update and uninstall own only the exact shipped payload of each skill copy', () => {
  const target = fs.realpathSync(makeTemporaryDirectory('kitia-skill-lock-payload-'));
  const resource = {
    catalog: 'Fixture',
    kind: 'skill',
    id: 'demo',
    license_status: 'MIT',
    source_repository: 'example/team',
    source_path: 'skills/demo',
    source_ref: 'a'.repeat(40),
    source_tree: 'd'.repeat(40),
  };
  const standard = '.agents/skills/demo';
  const copilot = '.github/skills/demo';
  const lock = path.join(target, '.agents/kitia-lock.json');
  const readLock = () => JSON.parse(fs.readFileSync(lock, 'utf8'));
  const record = (state = readLock()) => state.sources.Fixture.skills.demo;
  const installed = () => readInstalledSourceSkills(target, [resource]);
  const selected = () =>
    installed().map((entry) => ({
      ...entry,
      installations: entry.installations.filter(({ destination }) => destination === 'standard'),
    }));
  const write = (file, content) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };
  const pinnedFiles = {
    '.gitignore': '*.local\n__pycache__/\n',
    '.team/settings.json': '{"shared":true}\n',
    'shipped.local': 'An intentionally shipped file that matches an ignore rule.\n',
    'nested/.gitignore': '*.draft\n',
    'nested/shipped.draft': 'Intentionally shipped under a nested ignore rule.\n',
    '__pycache__/shipped.txt': 'Intentionally shipped in an ignored directory.\n',
    'obsolete.md': 'Shipped only in the pinned revision.\n',
  };
  const { 'obsolete.md': retained, ...updatedFiles } = pinnedFiles;
  updatedFiles['.team/version'] = 'Native update only.\n';
  const extras = {
    '.local/config.json': 'Local settings.\n',
    '.profile': 'Local dotfile.\n',
    'private.local': 'Ignored local data.\n',
    '__pycache__/private.pyc': 'Local cache.\n',
    'visible.txt': 'Visible local data.\n',
  };
  const hiddenLink = `${standard}/.local-link`;
  if (process.platform !== 'win32') {
    fs.mkdirSync(path.join(target, standard), { recursive: true });
    fs.symlinkSync('missing-target', path.join(target, hiddenLink));
  }
  const install = (destinations, force = false) =>
    runSourceOperation({ action: 'install', resource, target, destinations, force }, (args) => {
      if (args[0] === 'api')
        return skillTreeFixture(args, pinnedFiles, `${resource.source_ref}:${resource.source_path}`);
      writePayload(
        path.join(args[args.indexOf('--dir') + 1], 'demo'),
        pinnedFiles,
        `github-pinned: ${resource.source_ref}`,
      );
      return 0;
    });
  const writePayload = (folder, payload, provenance) => {
    write(
      path.join(folder, 'SKILL.md'),
      `---\nname: demo\ndescription: Fixture.\nmetadata:\n  github-repo: ${resource.source_repository}\n  github-path: ${resource.source_path}\n  ${provenance}\n---\nFixture.\n`,
    );
    for (const [file, text] of Object.entries(payload)) write(path.join(folder, file), text);
  };
  const assertPayload = (folder, payload) => {
    const expected = ['SKILL.md', ...Object.keys(payload)].map((file) => `${folder}/${file}`).sort();
    const files = record().files;
    assert.deepEqual(
      Object.keys(files)
        .filter((file) => file.startsWith(`${folder}/`))
        .sort(),
      expected,
    );
    for (const file of expected) assert.deepEqual(files[file], installedFingerprint(target, file), file);
  };

  for (const [file, content] of Object.entries(extras)) write(path.join(target, standard, file), content);
  install(['standard', 'copilot'], true);
  assertPayload(standard, pinnedFiles);
  assertPayload(copilot, pinnedFiles);
  assert.deepEqual(
    installed()[0].installations.map(({ missing, modified }) => [missing, modified]),
    [
      [false, false],
      [false, false],
    ],
  );

  const legacyLock = (folders) => {
    const state = readLock();
    const skill = record(state);
    skill.verified_skill_copies = skill.verified_skill_copies.filter(
      (copy) => !folders.some((folder) => copy === `${folder}/SKILL.md`),
    );
    if (!skill.verified_skill_copies.length) delete skill.verified_skill_copies;
    for (const folder of folders) {
      for (const file of [
        '.gitignore',
        '.team/settings.json',
        'shipped.local',
        'nested/.gitignore',
        'nested/shipped.draft',
        '__pycache__/shipped.txt',
      ])
        delete skill.files[`${folder}/${file}`];
      for (const file of Object.keys(extras)) {
        const relative = `${folder}/${file}`;
        write(path.join(target, relative), extras[file]);
        skill.files[relative] = installedFingerprint(target, relative);
      }
    }
    fs.writeFileSync(lock, JSON.stringify(state));
  };

  legacyLock([standard, copilot]);
  const otherCopy = (state) => Object.entries(record(state).files).filter(([file]) => file.startsWith(`${copilot}/`));
  const otherLegacy = otherCopy(readLock());
  install(['standard'], true);
  assertPayload(standard, pinnedFiles);
  assert.deepEqual(otherCopy(readLock()), otherLegacy);

  legacyLock([standard]);
  const noUpdate = (args) => {
    if (args[0] === 'api') return skillTreeFixture(args, pinnedFiles, `${resource.source_ref}:${resource.source_path}`);
    assert.equal(args[1], 'update');
    assert.ok(!args.includes('--force'));
    return { status: 0, stdout: 'All skills are up to date.\n' };
  };
  const beforeDryRun = fs.readFileSync(lock, 'utf8');
  updateSourceResources(selected(), target, { dryRun: true }, () => assert.fail('dry run must not invoke gh'));
  assert.equal(fs.readFileSync(lock, 'utf8'), beforeDryRun);
  const legacyEntry = record().files[`${standard}/SKILL.md`];
  assert.deepEqual(updateSourceResources(selected(), target, {}, noUpdate), ['No source skill updates available.']);
  assertPayload(standard, pinnedFiles);
  assert.deepEqual(record().files[`${standard}/SKILL.md`], legacyEntry);
  assert.deepEqual(otherCopy(readLock()), otherLegacy);

  for (const [file, edit] of [
    ['.gitignore', `${pinnedFiles['.gitignore']}*.edited\n`],
    ['.team/settings.json', undefined],
  ]) {
    legacyLock([standard]);
    const absolute = path.join(target, standard, file);
    if (edit) write(absolute, edit);
    else fs.unlinkSync(absolute);
    const baseline = fs.readFileSync(lock, 'utf8');
    assert.match(updateSourceResources(selected(), target, {}, noUpdate).join('\n'), /Back up any edits and reinstall/);
    assert.equal(fs.readFileSync(lock, 'utf8'), baseline);
    if (edit) assert.equal(fs.readFileSync(absolute, 'utf8'), edit);
    else assert.ok(!fs.existsSync(absolute));
    write(absolute, pinnedFiles[file]);
    updateSourceResources(selected(), target, {}, noUpdate);
  }

  updateSourceResources(selected(), target, { force: true }, (args) => {
    assert.equal(args[1], 'update', 'a verified lock needs no tree lookup after a native no-op');
    return { status: 0, stdout: 'All skills are up to date.\n' };
  });

  const nativeTree = 'b'.repeat(40);
  updateSourceResources(selected(), target, { force: true }, (args) => {
    if (args[0] === 'api') return skillTreeFixture(args, updatedFiles, nativeTree);
    assert.equal(args[1], 'update');
    writePayload(path.join(target, standard), updatedFiles, `github-tree-sha: ${nativeTree}`);
    return { status: 0, stdout: 'Updated demo\n' };
  });
  assertPayload(standard, updatedFiles);
  assert.deepEqual(otherCopy(readLock()), otherLegacy);
  assert.equal(record().installed_skill_trees[`${standard}/SKILL.md`], nativeTree);
  assert.equal(fs.readFileSync(path.join(target, standard, 'obsolete.md'), 'utf8'), retained);
  write(path.join(target, standard, '.gitignore'), '*.edited\n');
  assert.equal(installed()[0].installations[0].modified, true);
  assert.throws(() => uninstallSourceResource(resource, target), /Refusing to remove locally modified/);
  write(path.join(target, standard, '.gitignore'), updatedFiles['.gitignore']);
  // Finish migrating the second copy before checking exact-payload uninstall for both.
  install(['copilot'], true);
  uninstallSourceResource(resource, target);
  assert.deepEqual(readLock().sources, {});
  for (const [folder, files] of [
    [standard, updatedFiles],
    [copilot, pinnedFiles],
  ]) {
    for (const file of Object.keys(files)) assert.ok(!fs.existsSync(path.join(target, folder, file)), file);
    for (const [file, content] of Object.entries(extras))
      assert.equal(fs.readFileSync(path.join(target, folder, file), 'utf8'), content);
  }
  assert.equal(fs.readFileSync(path.join(target, standard, 'obsolete.md'), 'utf8'), retained);
  if (process.platform !== 'win32') assert.equal(fs.readlinkSync(path.join(target, hiddenLink)), 'missing-target');
});

test('identical skill IDs from different sources cannot collide in one installation target', () => {
  const temporary = makeTemporaryDirectory('kitia-source-id-collision-');
  const target = path.join(temporary, 'target');
  const relativePath = '.agents/skills/demo-skill/SKILL.md';
  const skillFile = path.join(target, relativePath);
  fs.mkdirSync(path.dirname(skillFile), { recursive: true });
  fs.writeFileSync(skillFile, 'Tracked by another source.\n');
  const record = {
    source_repository: 'example/team-beta',
    source_path: 'skills/demo-skill',
    source_ref: 'b'.repeat(40),
    files: { [relativePath]: installedFingerprint(target, relativePath) },
  };
  fs.mkdirSync(path.join(target, '.agents'), { recursive: true });
  fs.writeFileSync(
    path.join(target, '.agents/kitia-lock.json'),
    JSON.stringify({
      lock_version: 1,
      catalog: 'grasdouble/Kitia',
      sources: { 'team-beta': { skills: { 'demo-skill': record } } },
    }),
  );

  const resource = {
    catalog: 'team-alpha',
    id: 'demo-skill',
    kind: 'skill',
    description: 'A source skill.',
    source_repository: 'example/team-alpha',
    source_path: 'skills/demo-skill',
    source_ref: 'a'.repeat(40),
    license_status: 'MIT',
  };
  assert.throws(
    () =>
      runSourceOperation(
        {
          action: 'install',
          resource,
          target,
          scope: 'project',
        },
        () => assert.fail('a colliding install must not invoke gh'),
      ),
    /already tracked from another catalog/,
  );
});

test('configured source skills preserve explicit revision replacement and uninstall safeguards', () => {
  const replace = (installed, target, options, invoke) =>
    updateSourceResources(installed, target, { ...options, ref: installed[0].resource.source_ref }, invoke);
  const temporary = makeTemporaryDirectory('kitia-source-lifecycle-');
  const target = path.join(temporary, 'target');
  fs.mkdirSync(target);
  const sourceResource = {
    catalog: 'team-alpha',
    id: 'demo-skill',
    kind: 'skill',
    description: 'A generated source skill.',
    source_repository: 'example/team-alpha',
    source_path: 'skills/demo-skill',
    source_ref: 'a'.repeat(40),
    license_status: 'MIT',
  };
  let installedRef = sourceResource.source_ref;
  let updateArgs;
  const invoke = (args) => {
    if (args[0] === 'api') return skillTreeFixture(args, { 'reference.md': 'Supporting file.' });
    if (args[args.indexOf('--pin') + 1] !== sourceResource.source_ref) updateArgs = args;
    assert.deepEqual(args.slice(0, 4), [
      'skill',
      'install',
      sourceResource.source_repository,
      sourceResource.source_path,
    ]);
    installedRef = args[args.indexOf('--pin') + 1];
    const skillFile = path.join(target, '.agents/skills/demo-skill/SKILL.md');
    fs.mkdirSync(path.dirname(skillFile), { recursive: true });
    fs.writeFileSync(
      skillFile,
      [
        '---',
        'name: demo-skill',
        'description: A generated source skill.',
        'metadata:',
        `  github-repo: "https://github.com/${sourceResource.source_repository}"`,
        `  github-path: "${sourceResource.source_path}"`,
        `  github-ref: "${installedRef}"`,
        `  github-pinned: "${installedRef}"`,
        '---',
        '',
        'Synthetic body.',
        '',
      ].join('\n'),
    );
    fs.writeFileSync(path.join(path.dirname(skillFile), 'reference.md'), 'Supporting file.');
    return 0;
  };

  assert.equal(
    runSourceOperation(
      {
        action: 'install',
        resource: sourceResource,
        target,
        scope: 'project',
      },
      invoke,
    ).status,
    0,
  );
  const state = readInstallState(target);
  assert.equal(state.sources['team-alpha'].skills['demo-skill'].source_ref, sourceResource.source_ref);
  assert.equal(state.source_skills, undefined);
  assert.equal(readInstalledSourceSkills(target, [sourceResource]).length, 1);
  const checked = checkInstalledResources(target, [sourceResource], {
    catalog: 'team-alpha',
  });
  assert.equal(checked.updateAvailable, false);
  assert.equal(
    checked.resources.find((resource) => resource.id === sourceResource.id).version,
    installedRef.slice(0, 7),
  );

  const updatedResource = { ...sourceResource, source_ref: 'c'.repeat(40) };
  const installed = readInstalledSourceSkills(target, [updatedResource]);
  assert.match(replace(installed, target, {}, invoke).join('\n'), /Updated team-alpha catalog skill/);
  assert.equal(updateArgs.includes('--force'), false, 'the first managed update attempt must not force GH overwrite');
  assert.equal(installedRef, updatedResource.source_ref);
  const failedResource = { ...updatedResource, source_ref: 'd'.repeat(40) };
  let plannedUpdate;
  replace(
    readInstalledSourceSkills(target, [failedResource]),
    target,
    {
      dryRun: true,
      onAction: (action) => {
        plannedUpdate = action;
      },
    },
    () => assert.fail('a dry-run update must not invoke gh'),
  );
  assert.equal(
    plannedUpdate.command.args.includes('--force'),
    false,
    'dry-run plans must not force GH overwrite by default',
  );
  const skillFile = path.join(target, '.agents/skills/demo-skill/SKILL.md');
  const installedSkill = fs.readFileSync(skillFile, 'utf8');
  fs.writeFileSync(skillFile, 'Locally modified managed skill.\n');
  let guardedGhCalls = 0;
  assert.throws(
    () =>
      updateSourceResources(readInstalledSourceSkills(target, [failedResource]), target, {}, () => {
        guardedGhCalls++;
        return 0;
      }),
    (error) => {
      assert.equal(error.code, 'LOCAL_CONFLICT');
      assert.equal(error.category, 'tracked-modification');
      assert.deepEqual(error.paths, ['.agents/skills/demo-skill/SKILL.md']);
      assert.equal(error.recoverable, true);
      return true;
    },
  );
  assert.equal(guardedGhCalls, 0, 'local modifications must be rejected before invoking gh');
  assert.throws(
    () =>
      updateSourceResources(
        readInstalledSourceSkills(target, [failedResource]),
        target,
        { ghForce: true, ghForceAgent: 'standard' },
        () => {
          guardedGhCalls++;
          return 0;
        },
      ),
    (error) => error.code === 'LOCAL_CONFLICT',
  );
  assert.equal(guardedGhCalls, 0, "GH-only force retry must not bypass Kitia's tracked-file guard");
  let forcedArgs;
  assert.throws(
    () =>
      replace(readInstalledSourceSkills(target, [failedResource]), target, { force: true }, (args) => {
        forcedArgs = args;
        return 1;
      }),
    /gh exited with status 1/,
  );
  assert.ok(forcedArgs.includes('--force'), 'explicit --force must still reach gh');
  fs.writeFileSync(skillFile, installedSkill);
  fs.writeFileSync(path.join(path.dirname(skillFile), 'local-notes.txt'), 'Keep this file.');
  guardedGhCalls = 0;
  assert.throws(
    () =>
      updateSourceResources(readInstalledSourceSkills(target, [failedResource]), target, {}, () => {
        guardedGhCalls++;
        return 0;
      }),
    (error) => {
      assert.equal(error.code, 'LOCAL_CONFLICT');
      assert.equal(error.category, 'untracked-skill-content');
      assert.deepEqual(error.paths, ['.agents/skills/demo-skill/local-notes.txt']);
      assert.equal(error.recoverable, true);
      return true;
    },
  );
  assert.equal(guardedGhCalls, 0, 'untracked files must be protected before invoking gh');
  assert.throws(
    () =>
      updateSourceResources(
        readInstalledSourceSkills(target, [failedResource]),
        target,
        { ghForce: true, ghForceAgent: 'standard' },
        () => {
          guardedGhCalls++;
          return 0;
        },
      ),
    (error) => error.code === 'LOCAL_CONFLICT',
  );
  assert.equal(guardedGhCalls, 0, "GH-only force retry must not bypass Kitia's untracked-file guard");
  let untrackedForcedArgs;
  assert.throws(
    () =>
      replace(readInstalledSourceSkills(target, [failedResource]), target, { force: true }, (args) => {
        untrackedForcedArgs = args;
        return 1;
      }),
    /gh exited with status 1/,
  );
  assert.ok(untrackedForcedArgs.includes('--force'), 'explicit --force may replace untracked content');
  fs.unlinkSync(path.join(path.dirname(skillFile), 'local-notes.txt'));
  let ghFailure;
  assert.throws(
    () =>
      updateSourceResources(
        readInstalledSourceSkills(target, [failedResource]),
        target,
        { nonInteractive: true },
        () => ({
          status: 1,
          stderr:
            '\u001b[31mGitHub API rate limit exceeded; retry later\u001b[0m token ghp_abcdefghijklmnopqrstuvwxyz123456 GH_TOKEN=super-secret-value\n',
          stdout: 'ignored stdout',
        }),
      ),
    (error) => {
      ghFailure = error;
      return true;
    },
  );
  assert.equal(
    ghFailure.message,
    'Could not update team-alpha catalog skill demo-skill for standard: gh exited with status 1. GitHub reports an API rate limit; wait for the limit to reset, then retry. No destinations were confirmed updated before this failure. gh diagnostic: GitHub API rate limit exceeded; retry later token [REDACTED] GH_TOKEN=[REDACTED]',
  );
  assert.doesNotMatch(
    ghFailure.message,
    /\u001b|\bghp_abcdefghijklmnopqrstuvwxyz123456\b|super-secret-value|ignored stdout/,
  );
  let truncatedFailure;
  assert.throws(
    () =>
      updateSourceResources(
        readInstalledSourceSkills(target, [failedResource]),
        target,
        { nonInteractive: true },
        () => ({ status: 1, stderr: 'x'.repeat(401) }),
      ),
    (error) => {
      truncatedFailure = error;
      return true;
    },
  );
  assert.match(truncatedFailure.message, /x{400}… \[diagnostic truncated\]$/);
  assert.equal(ghFailure.code, 'GH_UPDATE_FAILED', 'unrelated GH failures must remain ordinary failures');
  const forceRequiredResource = { ...updatedResource, source_ref: 'f'.repeat(40) };
  let firstAttemptArgs;
  assert.throws(
    () =>
      replace(readInstalledSourceSkills(target, [forceRequiredResource]), target, {}, (args) => {
        firstAttemptArgs = args;
        return {
          status: 1,
          stderr: 'skills already installed: demo-skill (Use --force to overwrite)',
        };
      }),
    (error) => {
      assert.equal(error.code, 'GH_FORCE_REQUIRED');
      assert.equal(error.category, 'github-force-required');
      assert.equal(error.recoverable, true);
      assert.equal(error.agent, 'standard');
      assert.match(error.userMessage, /already installed and requires --force/);
      assert.doesNotMatch(error.userMessage, /Skills already installed/);
      return true;
    },
  );
  assert.equal(firstAttemptArgs.includes('--force'), false);
  for (const diagnostic of [
    'skills already installed: demo-skill (Use --force to overwrite!)',
    'Skills already installed: demo-skill (Use --force to overwrite!)',
    'Skills already installed:\ndemo-skill (Use --force to overwrite)',
    'prefix Skills already installed: demo-skill (Use --force to overwrite)',
  ]) {
    let nearMatchArgs;
    assert.throws(
      () =>
        replace(readInstalledSourceSkills(target, [forceRequiredResource]), target, {}, (args) => {
          nearMatchArgs = args;
          return { status: 1, stderr: diagnostic };
        }),
      (error) => error.code === 'GH_UPDATE_FAILED',
    );
    assert.equal(nearMatchArgs.includes('--force'), false);
  }
  replace(
    readInstalledSourceSkills(target, [forceRequiredResource]),
    target,
    { ghForce: true, ghForceAgent: 'standard' },
    invoke,
  );
  assert.ok(updateArgs.includes('--force'));
  assert.equal(installedRef, forceRequiredResource.source_ref);
  assert.equal(
    readInstallState(target).sources['team-alpha'].skills['demo-skill'].source_ref,
    forceRequiredResource.source_ref,
  );

  let spawnOptions;
  const captured = runGhSkill(
    ['skill', 'install'],
    target,
    (_program, _args, options) => {
      spawnOptions = options;
      return { status: 1, stdout: 'out', stderr: 'actionable error' };
    },
    { nonInteractive: true, captureOutput: true },
  );
  assert.deepEqual(spawnOptions.stdio, ['ignore', 'pipe', 'pipe']);
  assert.equal(spawnOptions.env.GH_PROMPT_DISABLED, '1');
  assert.deepEqual(captured, { status: 1, stdout: 'out', stderr: 'actionable error' });
  assert.throws(
    () =>
      runGhSkill(['skill', 'install', 'https://example.invalid/?token=secret'], target, () => {
        throw Object.assign(new Error('secret process details'), { code: 'EACCES' });
      }),
    (error) => {
      assert.equal(error.code, 'GH_SPAWN_FAILED');
      assert.match(error.message, /EACCES/);
      assert.doesNotMatch(error.message, /example\.invalid|token=secret|secret process details/);
      return true;
    },
  );
  assert.equal(
    checkInstalledResources(target, [forceRequiredResource], { catalog: 'team-alpha' }).updateAvailable,
    false,
  );
  const partialResource = { ...updatedResource, source_ref: 'e'.repeat(40) };
  const partialInstalled = readInstalledSourceSkills(target, [partialResource]);
  partialInstalled[0].installations.push({
    ...partialInstalled[0].installations[0],
    destination: 'claude',
    path: '.claude/skills/demo-skill/SKILL.md',
  });
  let partialCalls = 0;
  assert.throws(
    () =>
      replace(partialInstalled, target, { nonInteractive: true }, (args) => {
        if (args[0] === 'api') return invoke(args);
        partialCalls += 1;
        return partialCalls === 1 ? invoke(args) : { status: 1, stderr: 'unexpected failure' };
      }),
    (error) => {
      assert.equal(error.code, 'GH_UPDATE_FAILED');
      assert.match(error.userMessage, /for claude: gh exited with status 1/);
      assert.match(error.userMessage, /did not provide a recognized cause/);
      assert.match(error.userMessage, /Updated destinations: standard/);
      assert.doesNotMatch(error.userMessage, /unexpected failure/);
      return true;
    },
  );
  assert.equal(partialCalls, 2);

  assert.match(
    uninstallSourceResource(updatedResource, target).join('\n'),
    /Removed team-alpha catalog skill entry point/,
  );
  assert.equal(fs.existsSync(path.join(target, '.agents/skills/demo-skill')), false);
  assert.equal(readInstalledSourceSkills(target, []).length, 0);
});

test('an explicit skill ref is installed and recorded without changing the catalog resource pin', () => {
  const temporary = makeTemporaryDirectory('kitia-explicit-ref-');
  const target = path.join(temporary, 'target');
  fs.mkdirSync(target);
  const catalogResource = {
    catalog: 'team-alpha',
    id: 'demo-skill',
    kind: 'skill',
    description: 'A source skill.',
    source_repository: 'example/team-alpha',
    source_path: 'skills/demo-skill',
    source_ref: 'a'.repeat(40),
    license_status: 'MIT',
  };
  const requestedRef = 'b'.repeat(40);
  let installedRef;
  const invoke = (args) => {
    if (args[0] === 'api') return skillTreeFixture(args);
    installedRef = args[args.indexOf('--pin') + 1];
    const skillFile = path.join(target, '.agents/skills/demo-skill/SKILL.md');
    fs.mkdirSync(path.dirname(skillFile), { recursive: true });
    fs.writeFileSync(
      skillFile,
      [
        '---',
        'name: demo-skill',
        'description: A source skill.',
        'metadata:',
        `  github-repo: "https://github.com/${catalogResource.source_repository}"`,
        `  github-path: "${catalogResource.source_path}"`,
        `  github-ref: "${installedRef}"`,
        `  github-pinned: "${installedRef}"`,
        '---',
        '',
        'Pinned test revision.',
        '',
      ].join('\n'),
    );
    return 0;
  };
  assert.equal(
    runSourceOperation(
      {
        action: 'install',
        resource: { ...catalogResource, source_ref: requestedRef },
        target,
        scope: 'project',
      },
      invoke,
    ).status,
    0,
  );
  assert.equal(installedRef, requestedRef);
  assert.equal(catalogResource.source_ref, 'a'.repeat(40));
  assert.equal(readInstallState(target).sources['team-alpha'].skills['demo-skill'].source_ref, requestedRef);
  const skillFile = path.join(target, '.agents/skills/demo-skill/SKILL.md');
  const nextTree = 'c'.repeat(40);
  assert.deepEqual(
    updateSourceResources(readInstalledSourceSkills(target, [catalogResource]), target, {}, (args) => {
      if (args[0] === 'api') return skillTreeFixture(args);
      assert.deepEqual(args, [
        'skill',
        'update',
        '--dir',
        path.join(fs.realpathSync(target), '.agents/skills'),
        '--all',
        '--unpin',
        '--',
        'demo-skill',
      ]);
      const content = fs.readFileSync(skillFile, 'utf8');
      fs.writeFileSync(
        skillFile,
        content
          .replace(`  github-pinned: "${requestedRef}"`, `  github-tree-sha: "${nextTree}"`)
          .replace(`github-ref: "${requestedRef}"`, 'github-ref: main'),
      );
      return { status: 0, stdout: 'Updated demo-skill\n' };
    }),
    [`Updated ${catalogResource.catalog} catalog skill: ${catalogResource.id}`],
  );
  assert.equal(readInstalledSourceSkills(target, [catalogResource])[0].installations[0].ref, nextTree);
  assert.equal(readInstallState(target).sources['team-alpha'].skills['demo-skill'].source_ref, undefined);
  assert.deepEqual(
    updateSourceResources(readInstalledSourceSkills(target, [catalogResource]), target, {}, (args) => {
      assert.deepEqual(args.slice(-3), ['--all', '--', 'demo-skill']);
      return { status: 0, stderr: 'All skills are up to date.' };
    }),
    ['No source skill updates available.'],
  );
  assert.equal(catalogResource.source_ref, 'a'.repeat(40));
  assert.equal(
    buildSourceSkillArgs(
      'install',
      { ...catalogResource, source_ref: requestedRef },
      path.join(target, '.agents/skills'),
    ).at(-1),
    requestedRef,
  );
});

for (const [scope, destination, directory] of [
  ['project', 'copilot', '.github/skills'],
  ['user', 'copilot', '.copilot/skills'],
  ['project', 'mistral', '.vibe/skills'],
  ['user', 'mistral', '.vibe/skills'],
]) {
  test(`adds the dedicated ${destination} skill in ${scope} without taking ownership of other copies`, () => {
    const target = fs.realpathSync(makeTemporaryDirectory('kitia-skill-destinations-'));
    const resource = {
      catalog: 'team-alpha',
      kind: 'skill',
      id: 'demo',
      source_repository: 'example/team-alpha',
      source_path: 'skills/demo',
      source_ref: 'a'.repeat(40),
      license_status: 'MIT',
    };
    const standard = '.agents/skills/demo/SKILL.md';
    const dedicated = `${directory}/demo/SKILL.md`;
    const unmanaged = '.claude/skills/demo/SKILL.md';
    const body = (ref) =>
      `---\nname: demo\ndescription: A fixture skill.\nmetadata:\n  github-repo: ${resource.source_repository}\n  github-path: ${resource.source_path}\n  github-pinned: ${ref}\n---\nSkill body at ${ref}.\n`;
    const write = (file, content) => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content);
    };
    write(path.join(target, standard), body(resource.source_ref));
    write(path.join(target, unmanaged), body(resource.source_ref));
    const lockFile = path.join(target, '.agents/kitia-lock.json');
    write(
      lockFile,
      JSON.stringify({
        lock_version: 1,
        catalog: 'grasdouble/Kitia',
        sources: {
          [resource.catalog]: {
            skills: {
              demo: {
                source_repository: resource.source_repository,
                source_path: resource.source_path,
                source_ref: resource.source_ref,
                files: { [standard]: installedFingerprint(target, standard) },
              },
            },
          },
        },
      }),
    );

    const paths = () =>
      readInstalledSourceSkills(target, [resource])[0].installations.map(({ destination, path }) => [
        destination,
        path,
      ]);
    const before = fs.readFileSync(lockFile);
    assert.deepEqual(paths(), [['standard', standard]]);
    assert.deepEqual(fs.readFileSync(lockFile), before, 'recognition does not rewrite the inventory');
    const seen = [];
    const updatedTree = 'c'.repeat(40);
    const invoke = (args) => {
      if (args[0] === 'api') return skillTreeFixture(args);
      const file = path.join(args[args.indexOf('--dir') + 1], 'demo/SKILL.md');
      seen.push(path.relative(target, file).split(path.sep).join('/'));
      if (args[1] === 'update') {
        write(file, body(updatedTree).replace('github-pinned:', 'github-ref: main\n  github-tree-sha:'));
        return { status: 0, stdout: `Updated ${resource.id}\n` };
      }
      assert.equal(args[1], 'install');
      write(file, body(args[args.indexOf('--pin') + 1]));
      return 0;
    };
    runSourceOperation({ action: 'install', target, scope, resource, destinations: [destination] }, invoke);
    assert.deepEqual(seen, [dedicated]);
    assert.deepEqual(paths(), [
      ['standard', standard],
      [destination, dedicated],
    ]);
    assert.equal(fs.readFileSync(path.join(target, standard), 'utf8'), body(resource.source_ref));
    const next = { ...resource, source_ref: 'b'.repeat(40) };
    assert.deepEqual(updateSourceResources(readInstalledSourceSkills(target, [next]), target, { scope }, invoke), [
      `Updated ${resource.catalog} catalog skill: ${resource.id}`,
    ]);
    assert.deepEqual(seen, [dedicated, standard, dedicated]);
    assert.deepEqual(
      readInstalledSourceSkills(target, [next])[0].installations.map(({ destination, ref }) => [destination, ref]),
      [
        ['standard', updatedTree],
        [destination, updatedTree],
      ],
    );
    assert.equal(fs.readFileSync(path.join(target, unmanaged), 'utf8'), body(resource.source_ref));
    uninstallSourceResource(next, target);
    assert.equal(fs.existsSync(path.join(target, standard)), false);
    assert.equal(fs.existsSync(path.join(target, dedicated)), false);
    assert.equal(fs.readFileSync(path.join(target, unmanaged), 'utf8'), body(resource.source_ref));
  });
}
