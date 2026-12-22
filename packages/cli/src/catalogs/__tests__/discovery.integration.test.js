import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { runCli } from '../../command-line/index.js';

const version = '4.2.0';

function git(directory, ...args) {
  return execFileSync('git', ['-C', directory, ...args], { encoding: 'utf8' }).trim();
}

function fastImportHistory(count) {
  const staticFiles = [
    ['skills/beta/SKILL.md', 'name: Beta\ndescription: alpha-adjacent coding helper\n'],
    ['agents/reviewer.md', 'review agent\n'],
    ['instructions/rules.md', 'repository instructions\n'],
  ];
  let input = '';
  let nextMark = 0;
  const blob = (contents) => {
    const mark = ++nextMark;
    input += `blob\nmark :${mark}\ndata ${Buffer.byteLength(contents)}\n${contents}\n`;
    return mark;
  };
  const staticMarks = staticFiles.map(([path, contents]) => [path, blob(contents)]);
  let previousCommitMark;
  for (let index = 0; index < count; index += 1) {
    const alphaMark = blob(`name: Alpha\ndescription: alpha coding helper\nrevision: ${index + 1}\n`);
    const pluginVersion = `1.${index}.0`;
    const pluginMark = blob(`${JSON.stringify({ name: 'native', version: pluginVersion, build: index + 1 })}\n`);
    const commitMark = ++nextMark;
    const subject = `History revision ${String(index + 1).padStart(3, '0')}`;
    const timestamp = 1_700_000_000 + index;
    input += `commit refs/heads/main\nmark :${commitMark}\nauthor Fixture <fixture@example.test> ${timestamp} +0000\ncommitter Fixture <fixture@example.test> ${timestamp} +0000\ndata ${Buffer.byteLength(subject)}\n${subject}\n`;
    if (previousCommitMark) input += `from :${previousCommitMark}\n`;
    input += `M 100644 :${alphaMark} skills/alpha/SKILL.md\n`;
    for (const [path, mark] of staticMarks) input += `M 100644 :${mark} ${path}\n`;
    input += `M 100644 :${pluginMark} plugins/native/plugin.json\n\n`;
    previousCommitMark = commitMark;
  }
  return input;
}

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'kitia-cli-discovery-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const configDir = join(root, 'config');
  const repositories = join(configDir, 'source-catalogs', 'repositories');
  const checkout = join(repositories, 'team');
  const origin = join(root, 'team-origin.git');
  await mkdir(configDir, { recursive: true });
  await mkdir(repositories, { recursive: true });
  execFileSync('git', ['init', '--bare', '--initial-branch=main', origin], { stdio: 'ignore' });
  execFileSync('git', ['init', '--initial-branch=main', checkout], { stdio: 'ignore' });
  git(checkout, 'remote', 'add', 'origin', origin);
  execFileSync('git', ['-C', checkout, 'fast-import'], {
    input: fastImportHistory(520),
    stdio: ['pipe', 'ignore', 'pipe'],
  });
  git(checkout, 'checkout', '--quiet', '--force', 'main');
  git(checkout, 'push', '--quiet', '--set-upstream', 'origin', 'main');
  execFileSync('git', ['--git-dir', origin, 'symbolic-ref', 'HEAD', 'refs/heads/main'], { stdio: 'ignore' });
  const sourceRef = git(checkout, 'rev-parse', 'HEAD');
  const oldRef = git(checkout, 'rev-parse', 'HEAD~10');
  const definition = { id: 'team', name: 'Team', url: origin, repository: origin, setup: 'basic' };
  const index = {
    catalog_version: 1,
    catalog_name: 'Team',
    source_repository: 'fixture/team',
    source_ref: sourceRef,
    resources: [
      {
        id: 'tools/alpha',
        kind: 'skill',
        source_path: 'skills/alpha',
        description: 'alpha coding helper',
        license_status: 'approved',
        license_spdx: 'MIT',
        tags: ['coding'],
        status: 'stable',
      },
      {
        id: 'tools/beta',
        kind: 'skill',
        source_path: 'skills/beta',
        description: 'alpha-adjacent coding helper',
        license_status: 'approved',
        license_spdx: 'MIT',
        tags: ['coding'],
        status: 'stable',
      },
      {
        id: 'reviewer',
        kind: 'agent',
        source_path: 'agents/reviewer.md',
        description: 'Review changes',
        license_status: 'approved',
      },
      {
        id: 'rules',
        kind: 'instruction',
        source_path: 'instructions/rules.md',
        description: 'Repository rules',
        license_status: 'approved',
      },
    ],
    plugins: ['claude', 'copilot', 'omp'].map((client) => ({
      client,
      id: 'native@team-market',
      marketplace: 'team-market',
      sourcePath: 'plugins/native',
      description: 'Native developer tools',
      version: '1.519.0',
    })),
  };
  await writeFile(join(configDir, 'source-catalogs', 'team.json'), `${JSON.stringify(index, null, 2)}\n`);
  await writeFile(
    join(configDir, 'catalogSources.json'),
    `${JSON.stringify([definition, { id: 'broken', name: 'Broken', url: origin, repository: origin }], null, 2)}\n`,
  );
  return { root, configDir, oldRef };
}

async function invoke(args, { root, configDir }) {
  let out = '';
  let err = '';
  const stdout = { write: (text) => (out += text) };
  const stderr = { write: (text) => (err += text) };
  const code = await runCli(args, { version, cwd: root, home: root, configDir, stdout, stderr });
  return { code, out, err };
}

test('argv discovery and inspection preserve filters, partial results, pinned previews, and distinct history limits', async (t) => {
  const context = await fixture(t);

  const listed = await invoke(['list', '--json'], context);
  assert.equal(listed.code, 1, 'healthy results remain available when one configured catalog is unavailable');
  const resources = JSON.parse(listed.out);
  assert.equal(resources.length, 7);
  assert.equal(resources.filter(({ kind }) => kind === 'plugin').length, 3);
  const skill = resources.find(({ id }) => id === 'tools/alpha');
  assert.equal(skill.source_path, 'skills/alpha');
  assert.match(skill.source_ref, /^[a-f0-9]{40}$/);
  assert.equal(skill.license_spdx, 'MIT');
  assert.equal(Object.hasOwn(skill, 'sourceRepository'), false);
  const plugin = resources.find(({ kind }) => kind === 'plugin');
  assert.equal(plugin.sourcePath, 'plugins/native');
  assert.ok(plugin.repository);
  assert.equal(JSON.parse(listed.err).catalog, 'Broken');
  const emptySearch = await invoke(['search', '--json'], context);
  assert.equal(emptySearch.code, 1);
  assert.equal(emptySearch.err, '');
  const invalidSearch = JSON.parse(emptySearch.out);
  assert.equal(invalidSearch.schema_version, 1);
  assert.equal(invalidSearch.status, 'error');
  assert.equal(invalidSearch.errors[0].code, 'INVALID_ARGUMENT');
  assert.match(invalidSearch.errors[0].message, /Usage: kitia search/);
  const unknownCatalog = await invoke(['list', '--json', '--catalog', 'Unknown'], context);
  assert.equal(unknownCatalog.code, 1);
  assert.equal(unknownCatalog.err, '');
  assert.match(JSON.parse(unknownCatalog.out).errors[0].message, /Unknown catalog: Unknown/);

  const searched = await invoke(
    [
      'search',
      'alpha',
      '--kind',
      'skill',
      '--tag',
      'coding',
      '--status',
      'stable',
      '--license',
      'MIT',
      '--catalog',
      'Team',
      '--json',
    ],
    context,
  );
  assert.equal(searched.code, 0, searched.err);
  assert.deepEqual(
    JSON.parse(searched.out).map(({ id }) => id),
    ['tools/alpha', 'tools/beta'],
  );

  const shown = await invoke(['show', 'skill', 'tools/alpha', '--catalog', 'Team'], context);
  assert.equal(shown.code, 0, shown.err);
  assert.match(shown.out, /alpha coding helper/);

  const previewed = await invoke(['preview', 'skill', 'tools/alpha', '--catalog', 'Team'], context);
  assert.equal(previewed.code, 0, previewed.err);
  assert.match(previewed.out, /name: Alpha/);
  assert.doesNotMatch(previewed.out, /Audit:/);
  const audited = await invoke(['preview', 'skill', 'tools/alpha', '--catalog', 'Team', '--audit'], context);
  assert.equal(audited.code, 0, audited.err);
  assert.match(audited.out, /Audit: complete/);

  const standaloneHistory = await invoke(['versions', 'skill', 'tools/alpha', '--catalog', 'Team'], context);
  assert.equal(standaloneHistory.code, 0, standaloneHistory.err);
  assert.equal((standaloneHistory.out.match(/History revision/g) ?? []).length, 500);
  assert.match(standaloneHistory.out, /2023-11-/);
  assert.match(standaloneHistory.out, /[a-f0-9]{7}\s+2023-/);

  const nativePreview = await invoke(['preview', 'plugin', 'native', '--catalog', 'Team'], context);
  assert.equal(nativePreview.code, 0, nativePreview.err);
  assert.match(nativePreview.out, /"version":"1\.519\.0"/);

  const pinnedPluginPreview = await invoke(
    ['preview', 'plugin', 'native', '--catalog', 'Team', '--ref', context.oldRef.slice(0, 7)],
    context,
  );
  assert.equal(pinnedPluginPreview.code, 0, pinnedPluginPreview.err);
  assert.match(pinnedPluginPreview.out, new RegExp(`@ ${context.oldRef}`));

  const versionPluginPreview = await invoke(
    ['preview', 'plugin', 'native', '--catalog', 'Team', '--version', '1.264.0'],
    context,
  );
  assert.equal(versionPluginPreview.code, 0, versionPluginPreview.err);
  assert.match(versionPluginPreview.out, /@ [a-f0-9]{40}/);

  const nativeHistory = await invoke(
    ['versions', 'plugin', 'native', '--catalog', 'Team', '--client', 'claude'],
    context,
  );
  assert.equal(nativeHistory.code, 0, nativeHistory.err);
  assert.equal((nativeHistory.out.match(/History revision/g) ?? []).length, 256);
  const machineHistory = await invoke(['versions', 'plugin', 'native', '--catalog', 'Team', '--json'], context);
  assert.equal(machineHistory.code, 0, machineHistory.err);
  assert.equal(machineHistory.err, '');
  const first = JSON.parse(machineHistory.out)[0];
  assert.match(first.sha, /^[a-f0-9]{40}$/);
  assert.deepEqual(first.versions, ['1.519.0']);
  assert.equal(Object.hasOwn(first, 'tree'), false);

  const help = await invoke(['preview', 'plugin', '--help'], context);
  assert.equal(help.code, 0);
  assert.match(help.out, /--version <version> \| --ref <sha>/);
  assert.equal(help.err, '');
  for (const [command, diagnostic] of [
    [['show', 'instruction', 'not-indexed', '--catalog', 'Team'], /Resource not found/],
    [['show', 'unknown-kind', 'review', '--catalog', 'Team'], /Unknown kind/],
    [['show', 'skill', 'tools/alpha', '--catalog', 'Broken'], /Catalog Broken is unavailable/],
    [['show', 'skill', 'tools/alpha', '--kind', 'agent'], /Specify the resource kind only once/],
    [['versions', 'tools/alpha'], /Usage: kitia versions/],
    [['preview', 'skill', 'tools/alpha', '--ref', '1234567'], /not valid for preview/],
    [['preview', 'plugin', 'native'], /requires --catalog/],
    [['preview', 'plugin', 'native', '--catalog', 'Team', '--client', 'other'], /--client must be/],
    [['preview', 'plugin', 'native', '--catalog', 'Team', '--path', 'plugins/mismatch'], /Plugin not found/],
    [['preview', 'plugin', 'native', '--catalog', 'Team', '--ref', 'not-a-ref'], /hexadecimal SHA prefix/],
    [['preview', 'plugin', 'native', '--catalog', 'Team', '--ref', '1234567', '--version', '1.0.0'], /not both/],
    [
      ['preview', 'plugin', 'native', '--catalog', 'Team', '--version', '9999.1.0'],
      /not found in the indexed plugin history/,
    ],
  ]) {
    const result = await invoke(command, context);
    assert.equal(result.code, 1, command.join(' '));
    assert.equal(result.out, '');
    assert.match(result.err, diagnostic);
  }
});
