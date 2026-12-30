'use strict';

const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const Ajv = require('ajv');
const { test } = require('node:test');

const root = path.resolve(__dirname, '../..');
const executable = process.env.KITIA_CONTRACT_EXECUTABLE ?? path.join(root, 'dist/kitia.js');
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'kitia-contract-'));
const config = path.join(temporary, 'config');
const indexDirectory = path.join(config, 'source-catalogs');
const environment = {
  ...process.env,
  KITIA_CONFIG_DIR: config,
  KITIA_INSTALLED_VERSION: '2.0.0',
};
const schemaDirectory = path.resolve(path.dirname(executable), '../schemas');
const validateDiscovery = new Ajv({ allErrors: true }).compile(
  JSON.parse(fs.readFileSync(path.join(schemaDirectory, 'cli-discovery-v1.schema.json'), 'utf8')),
);
const validateReport = new Ajv({ allErrors: true }).compile(
  JSON.parse(fs.readFileSync(path.join(schemaDirectory, 'cli-report-v1.schema.json'), 'utf8')),
);
const validateLock = new Ajv({ allErrors: true, strict: true }).compile(
  JSON.parse(fs.readFileSync(path.join(schemaDirectory, 'catalog-lock-v1.schema.json'), 'utf8')),
);
const baseline = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/cli-contract-v1.json'), 'utf8'));
function writeCatalog(name, repository, resources, sourceRef = 'b'.repeat(40), localRepository) {
  const registry = {
    catalog_version: 1,
    sources: [{ name, repository: `https://github.com/${repository}` }],
  };
  const index = {
    catalog_version: 1,
    catalog_name: name,
    source_repository: repository,
    source_ref: sourceRef,
    resources,
  };
  fs.rmSync(indexDirectory, { recursive: true, force: true });
  fs.mkdirSync(indexDirectory, { recursive: true });
  const url = `https://github.com/${repository}`;
  const definitions = localRepository ? [{ id: path.basename(localRepository), name, url, setup: 'basic' }] : registry;
  if (localRepository)
    Object.assign(environment, {
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: `url.${pathToFileURL(localRepository).href}.insteadOf`,
      GIT_CONFIG_VALUE_0: url,
    });
  fs.writeFileSync(path.join(config, 'catalogSources.json'), `${JSON.stringify(definitions)}\n`);
  fs.writeFileSync(path.join(indexDirectory, 'catalogSources.json'), `${JSON.stringify(registry)}\n`);
  const indexPath = path.join(indexDirectory, `${name}.json`);
  fs.mkdirSync(path.dirname(indexPath), { recursive: true });
  fs.writeFileSync(indexPath, `${JSON.stringify(index)}\n`);
}
const fixtureResource = {
  id: 'demo',
  kind: 'skill',
  source_path: 'skills/demo',
  description: 'Fixture skill.',
  license_status: 'not-declared',
};

function commitFixture(repository) {
  const git = (...args) => execFileSync('git', ['-C', repository, ...args], { encoding: 'utf8' }).trim();
  git('init', '-b', 'main');
  git('add', '.');
  git(
    '-c',
    'user.name=Contract',
    '-c',
    'user.email=contract@example.invalid',
    'commit',
    '--no-gpg-sign',
    '-m',
    'Fixture',
  );
  return git('rev-parse', 'HEAD');
}

function writeInstallationCatalog() {
  const repository = fs.mkdtempSync(path.join(temporary, 'upstream-'));
  for (const { kind, source_path: sourcePath } of installationResources) {
    const file = path.join(repository, sourcePath, ...(kind === 'skill' ? ['SKILL.md'] : []));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '# Contract fixture\n');
  }
  writeCatalog('Fixture', 'example/catalog', installationResources, commitFixture(repository), repository);
}

function invoke(args, { cwd = temporary, env = {}, preload = false, parseJson = true } = {}) {
  const preloadArgs = preload ? ['--require', path.join(root, 'test/gh-process-preload.cjs')] : [];
  const result = spawnSync(process.execPath, [...preloadArgs, executable, ...args], {
    cwd,
    env: { ...environment, ...env },
    encoding: 'utf8',
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null, result.stderr);
  return { ...result, json: parseJson && result.stdout ? JSON.parse(result.stdout) : undefined };
}

function assertSchema(validate, value) {
  assert.equal(validate(value), true, JSON.stringify(validate.errors));
}

function writeInventory(target, contents) {
  fs.mkdirSync(path.join(target, '.agents'), { recursive: true });
  fs.writeFileSync(path.join(target, '.agents/kitia-lock.json'), contents);
}

test.after(() => fs.rmSync(temporary, { recursive: true, force: true }));

test('packaged CLI discovery returns a versioned resource array', () => {
  writeCatalog('Fixture', 'example/catalog', [fixtureResource]);
  const result = invoke(['list', '--json']);
  assert.equal(result.status, 0, result.stderr);
  assertSchema(validateDiscovery, result.json);
  assert.deepEqual(
    result.json.map(({ catalog: name, kind, id }) => ({ catalog: name, kind, id })),
    [baseline.discovery.resource],
  );
});

const licensedResources = [
  ['skill', 'mit-skill', 'skills/mit-skill', 'MIT'],
  ['agent', 'mit-agent', 'agents/mit-agent.agent.md', 'MIT'],
  ['instruction', 'mit-rule', 'instructions/mit-rule.instructions.md', 'MIT'],
  ['skill', 'dual-license', 'skills/dual-license', 'MIT  OR Apache-2.0'],
  ['agent', 'custom-license', 'agents/custom-license.agent.md', 'Acme commercial license'],
  ['instruction', 'no-license', 'instructions/no-license.instructions.md'],
].map(([kind, id, source_path, license]) => ({ kind, id, source_path, license }));

function licensedRepository() {
  const repository = fs.mkdtempSync(path.join(temporary, 'licensed-'));
  for (const { kind, id, source_path: sourcePath, license } of licensedResources) {
    const file = path.join(repository, sourcePath, ...(kind === 'skill' ? ['SKILL.md'] : []));
    const lines = [
      '---',
      `name: ${id}`,
      'description: Licensed.',
      ...(license ? [`license: ${license}`] : []),
      '---',
      '',
    ];
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, lines.join('\n'));
  }
  // A license file is never a source: Kitia reads the license each resource declares.
  fs.writeFileSync(path.join(repository, 'skills/mit-skill/LICENSE'), 'Apache License 2.0\n');
  return repository;
}

function assertLicenseFilters() {
  const listed = (...args) => {
    const result = invoke(['list', ...args, '--json']);
    assert.equal(result.status, 0, result.stderr);
    assertSchema(validateDiscovery, result.json);
    return result.json;
  };
  const ids = (license) =>
    listed('--license', license)
      .map(({ id }) => id)
      .sort();
  assert.deepEqual(ids('MIT'), ['dual-license', 'mit-agent', 'mit-rule', 'mit-skill']);
  assert.deepEqual(ids('MIT OR Apache-2.0'), ['dual-license']);
  assert.deepEqual(ids('Acme commercial license'), ['custom-license']);
  assert.deepEqual(ids('not-declared'), ['no-license']);
  assert.deepEqual(
    Object.fromEntries(listed().map((entry) => [entry.id, [entry.license_status, entry.license_spdx]])),
    {
      'mit-skill': ['MIT', 'MIT'],
      'mit-agent': ['MIT', 'MIT'],
      'mit-rule': ['MIT', 'MIT'],
      'dual-license': ['MIT  OR Apache-2.0', 'MIT OR Apache-2.0'],
      'custom-license': ['Acme commercial license', undefined],
      'no-license': ['not-declared', undefined],
    },
  );
}

test('packaged CLI filters a refreshed catalog by license for every resource kind', () => {
  const repository = licensedRepository();
  commitFixture(repository);
  writeCatalog('Licensed', 'example/licensed', [], undefined, repository);
  const refreshed = invoke(['catalog', 'refresh', 'Licensed'], { parseJson: false });
  assert.equal(refreshed.status, 0, refreshed.stderr);
  assertLicenseFilters();
});

test('packaged CLI filters by license an index saved without license_spdx', () => {
  writeCatalog(
    'Licensed',
    'example/licensed',
    licensedResources.map(({ license = 'not-declared', ...resource }) => ({
      ...resource,
      description: 'Licensed.',
      license_status: license,
    })),
  );
  assertLicenseFilters();
});

// `Use when: it breaks` is not strict YAML: a plain value cannot hold a colon and a space.
const looseHeader = (name) => `---\nname: "${name}"\ndescription: Use when: it breaks\nlicense: 'MIT'\n---\n# Body\n`;

function sourceRepository(files) {
  const repository = fs.mkdtempSync(path.join(temporary, 'source-'));
  for (const [file, contents] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(repository, file)), { recursive: true });
    fs.writeFileSync(path.join(repository, file), contents);
  }
  commitFixture(repository);
  return repository;
}

test('packaged CLI indexes, previews and installs a skill or an agent whose frontmatter is not strict YAML', () => {
  const skill = looseHeader('loose-skill');
  const repository = sourceRepository({
    'skills/loose-skill/SKILL.md': skill,
    'agents/loose-agent.agent.md': looseHeader('Loose agent').replaceAll('\n', '\r\n'),
    'instructions/rule.instructions.md': '---\nname: rule\ndescription: Strict.\n---\nBody\n',
  });
  writeCatalog('Loose', 'example/loose', [], undefined, repository);
  const refreshed = invoke(['catalog', 'refresh', 'Loose'], { parseJson: false });
  assert.equal(refreshed.status, 0, refreshed.stderr);
  const { json } = invoke(['list', '--json']);
  assertSchema(validateDiscovery, json);
  assert.deepEqual(
    json.map(({ id, description, license_spdx: license }) => [id, description, license]),
    [
      ['loose-skill', 'Use when: it breaks', 'MIT'],
      ['loose-agent', 'Use when: it breaks', 'MIT'],
      ['rule', 'Strict.', undefined],
    ],
  );

  const target = path.join(temporary, 'loose-target');
  fs.mkdirSync(target);
  for (const [kind, id] of [
    ['skill', 'loose-skill'],
    ['agent', 'loose-agent'],
  ]) {
    const preview = invoke(['preview', kind, id, '--audit'], { parseJson: false });
    assert.equal(preview.status, 0, preview.stderr);
    assert.match(preview.stdout, /Use when: it breaks[\s\S]*Audit: complete/);
    const installed = invoke(['install', kind, id, '--non-interactive'], { cwd: target, parseJson: false });
    assert.equal(installed.status, 0, installed.stderr);
  }
  assert.equal(fs.readFileSync(path.join(target, '.agents/skills/loose-skill/SKILL.md'), 'utf8'), skill);
});

test('packaged CLI refuses a catalog whose frontmatter cannot be recovered, and keeps its index', () => {
  const refused = {
    'skills/bad/SKILL.md': '---\nname: bad\nsummary: Use when: it breaks\n---\n',
    'agents/bad.agent.md': '---\ndescription: Use when: it breaks\n---\n',
    // Its scope decides where it applies, so the header of an instruction is never guessed.
    'instructions/bad.instructions.md': looseHeader('bad'),
  };
  for (const [file, contents] of Object.entries(refused)) {
    const repository = sourceRepository({
      [file]: contents,
      'skills/good/SKILL.md': '---\nname: good\ndescription: Good.\n---\n',
    });
    writeCatalog('Loose', 'example/loose', [fixtureResource], undefined, repository);
    const refreshed = invoke(['catalog', 'refresh', 'Loose'], { parseJson: false });
    assert.equal(refreshed.status, 1, file);
    assert.match(refreshed.stderr, /Catalog refresh failed for Loose: /);
    assert.deepEqual(
      invoke(['list', '--json']).json.map(({ id }) => id),
      ['demo'],
      file,
    );
  }
});

test('packaged CLI check report matches the version-1 baseline', () => {
  writeCatalog('Fixture', 'example/catalog', [fixtureResource]);
  const result = invoke(['check', '--target', temporary, '--json']);
  assert.equal(result.status, 0, result.stderr);
  assertSchema(validateReport, result.json);
  assert.deepEqual(
    {
      command: result.json.command,
      status: result.json.status,
      dry_run: result.json.dry_run,
      resource_count: result.json.resources.length,
      action_count: result.json.actions.length,
      warning_count: result.json.warnings.length,
      error_count: result.json.errors.length,
    },
    baseline.check,
  );
});

test('packaged CLI reports missing-resource errors with the promised exit code', () => {
  writeCatalog('Fixture', 'example/catalog', [fixtureResource]);
  const result = invoke([
    'install',
    'skill',
    'missing-contract-resource',
    '--catalog',
    'Fixture',
    '--target',
    temporary,
    '--dry-run',
    '--json',
  ]);
  assert.equal(result.status, baseline.missing_resource.exit_code);
  assertSchema(validateReport, result.json);
  assert.equal(result.json.status, baseline.missing_resource.status);
  assert.equal(result.json.errors[0]?.code, baseline.missing_resource.error_code);
});

const installationResources = [
  fixtureResource,
  { ...fixtureResource, kind: 'agent', id: 'demo-agent', source_path: 'agents/demo-agent.agent.md' },
  { ...fixtureResource, kind: 'instruction', id: 'demo-rule', source_path: 'instructions/demo-rule.instructions.md' },
];

test('packaged CLI dry runs select the registered default for each resource kind', () => {
  writeInstallationCatalog();
  const project = path.join(temporary, 'default-destinations');
  fs.mkdirSync(project);
  const defaults = [
    ['demo', 'install', '.agents/skills/demo/SKILL.md'],
    ['demo-agent', 'install', '.github/agents/demo-agent.agent.md'],
    ['demo-rule', 'install', '.github/instructions/demo-rule.instructions.md'],
  ];
  for (const [id, action, entrypoint] of defaults) {
    const result = invoke(['install', id, '--dry-run', '--json'], { cwd: project });
    assert.equal(result.status, 0, result.stdout || result.stderr);
    assertSchema(validateReport, result.json);
    assert.deepEqual(
      result.json.actions.map((entry) => [entry.action, entry.path]),
      [[action, entrypoint]],
    );
    assert.equal(result.json.actions[0].command, undefined);
  }
  assert.deepEqual(fs.readdirSync(project), []);
});

test('packaged CLI dry runs plan distinct skill destinations in both scopes', () => {
  writeInstallationCatalog();
  const project = path.join(temporary, 'explicit-destinations');
  const home = path.join(temporary, 'destination-home');
  fs.mkdirSync(project);
  fs.mkdirSync(home);
  for (const [scope, target, copilot] of [
    ['project', project, '.github/skills'],
    ['user', home, '.copilot/skills'],
  ]) {
    const result = invoke(
      [
        'install',
        'skill',
        'demo',
        ...(scope === 'user' ? ['--scope', 'user'] : ['--target', project]),
        '--destination',
        'standard',
        '--destination',
        'copilot',
        '--destination',
        'claude',
        '--destination',
        'mistral',
        '--destination',
        'copilot',
        '--dry-run',
        '--json',
      ],
      { env: { HOME: home, USERPROFILE: home } },
    );
    assert.equal(result.status, 0, result.stdout || result.stderr);
    assertSchema(validateReport, result.json);
    const directories = ['.agents/skills', copilot, '.claude/skills', '.vibe/skills'];
    assert.deepEqual(
      result.json.actions.map((action) => action.path),
      directories.map((dir) => `${dir}/demo/SKILL.md`),
    );
    for (const { action, command } of result.json.actions) {
      assert.equal(action, 'install');
      assert.equal(command, undefined);
    }
    assert.deepEqual(fs.readdirSync(target), []);
  }
});

test('packaged CLI rejects destinations unsupported for the requested kind, scope or command', () => {
  writeCatalog('Fixture', 'example/catalog', installationResources);
  const cases = [
    [
      ['install', 'agent', 'demo-agent', '--destination', 'standard', '--dry-run'],
      /Destination 'standard' does not support agents in project scope/,
    ],
    [
      ['install', 'agent', 'demo-agent', '--destination', 'mistral', '--dry-run'],
      /Destination 'mistral' does not support agents in project scope/,
    ],
    [
      ['install', 'instruction', 'demo-rule', '--destination', 'mistral', '--dry-run'],
      /Destination 'mistral' does not support instructions in project scope/,
    ],
    [
      ['install', 'instruction', 'demo-rule', '--scope', 'user', '--destination', 'claude', '--dry-run'],
      /--scope user only supports skills and agents/,
    ],
    [['update', '--destination', 'standard', '--dry-run'], /--destination is only supported for install/],
    [['list', '--destination', 'standard'], /--destination is only supported for install/],
    [
      ['install', 'demo', '--scope', 'user', '--target', temporary, '--destination', 'standard', '--dry-run'],
      /--scope user cannot be combined with --target/,
    ],
  ];
  for (const [args, message] of cases) {
    const result = invoke([...args, '--json']);
    assert.equal(result.status, 1, result.stderr);
    assertSchema(validateReport, result.json);
    assert.equal(result.json.errors[0].code, 'INVALID_ARGUMENT');
    assert.match(result.json.errors[0].message, message);
  }
});

test('packaged CLI explains how to replace the removed --tool flag', () => {
  const result = invoke(['install', 'skill', 'demo', '--tool', 'copilot', '--dry-run', '--json']);
  assert.equal(result.status, 1, result.stderr);
  assertSchema(validateReport, result.json);
  const [error] = result.json.errors;
  assert.equal(error.code, 'INVALID_ARGUMENT');
  assert.match(error.message, /--tool copilot used the shared \.agents\/skills directory: use --destination standard/);
  assert.match(error.message, /--tool both with --destination standard --destination claude for skills/);
  assert.match(error.message, /--destination copilot --destination claude for agents and instructions/);
});

test('packaged CLI check resolves a committed historical inventory fixture', () => {
  writeCatalog('team-alpha', 'example/skills', [
    {
      id: 'upstream-skill',
      kind: 'skill',
      source_path: 'skills/upstream-skill',
      description: 'Historical fixture skill.',
      license_status: 'MIT',
    },
  ]);
  const target = path.join(temporary, 'historical-target');
  const fixture = fs.readFileSync(path.join(root, 'test/fixtures/inventory-v1-source-only.json'));
  writeInventory(target, fixture);
  const result = invoke(['check', '--target', target, '--json']);
  assertSchema(validateReport, result.json);
  assert.ok(
    result.json.resources.some(
      ({ catalog: name, kind, id }) =>
        name === baseline.historical_inventory.catalog &&
        kind === baseline.historical_inventory.kind &&
        id === baseline.historical_inventory.id,
    ),
  );
  assert.deepEqual(fs.readFileSync(path.join(target, '.agents/kitia-lock.json')), fixture);
});

test('the published lock schema accepts the committed fixture and only safe catalog names', () => {
  const fixture = JSON.parse(fs.readFileSync(path.join(root, 'test/fixtures/inventory-v1-source-only.json'), 'utf8'));
  assertSchema(validateLock, fixture);
  assert.equal(validateLock({ ...fixture, catalog: 'Anthropics' }), false);
  const named = (name) => ({ ...fixture, sources: { [name]: fixture.sources['team-alpha'] } });
  for (const name of ['Team Playbook', 'catalogSources', 'Team\u2028Playbook']) assertSchema(validateLock, named(name));
  for (const name of [
    '',
    ' Team',
    'Team ',
    '\u00a0Team',
    'Team/A',
    'Team\\A',
    'Team:A',
    'Team\u0000A',
    'Team\u009fA',
  ]) {
    assert.equal(validateLock(named(name)), false, JSON.stringify(name));
  }
});

test('packaged CLI writes locks of the published schema, and still owns the copies of a removed catalog', () => {
  writeInstallationCatalog();
  const target = path.join(temporary, 'removed-catalog');
  fs.mkdirSync(target);
  const lock = path.join(target, '.agents/kitia-lock.json');
  for (const { kind, id } of installationResources) {
    const installed = invoke(['install', kind, id, '--non-interactive'], { cwd: target, parseJson: false });
    assert.equal(installed.status, 0, installed.stderr);
  }
  const written = JSON.parse(fs.readFileSync(lock, 'utf8'));
  assert.deepEqual(Object.keys(written.sources.Fixture).sort(), ['agents', 'instructions', 'skills']);
  assertSchema(validateLock, written);
  const records = Object.values(written.sources.Fixture).flatMap(Object.values);
  assert.deepEqual(
    records.map(({ license_status: license }) => license),
    ['not-declared', 'not-declared', 'not-declared'],
  );

  const removed = invoke(['catalog', 'remove', 'Fixture'], { parseJson: false });
  assert.equal(removed.status, 0, removed.stderr);
  const planned = (catalog) =>
    invoke(['uninstall', 'agent', 'demo-agent', '--catalog', catalog, '--dry-run', '--json'], { cwd: target });
  const owned = planned('fIXTURE');
  assert.equal(owned.status, 0, owned.stdout || owned.stderr);
  assertSchema(validateReport, owned.json);
  assert.deepEqual(
    owned.json.actions.map(({ path: file }) => file),
    ['.github/agents/demo-agent.agent.md'],
  );
  assert.equal(planned('Unknown').status, 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(lock, 'utf8')), written);
});

test('future-version and unsupported-kind inventories remain byte-for-byte unchanged with force', () => {
  writeCatalog('Fixture', 'example/catalog', [fixtureResource]);
  const cases = [
    {
      name: 'future',
      contents: {
        lock_version: 999,
        catalog: 'grasdouble/Kitia',
        sources: {},
      },
    },
    {
      name: 'unsupported-kind',
      contents: {
        lock_version: 1,
        catalog: 'grasdouble/Kitia',
        sources: { 'team-alpha': { plugins: { example: {} } } },
      },
    },
  ];
  for (const scenario of cases) {
    const target = path.join(temporary, scenario.name);
    const contents = `${JSON.stringify(scenario.contents)}\n`;
    writeInventory(target, contents);
    const inventoryPath = path.join(target, '.agents/kitia-lock.json');
    const before = fs.readFileSync(inventoryPath);
    const result = invoke(
      ['uninstall', 'skill', 'upstream-skill', '--catalog', 'team-alpha', '--target', target, '--force'],
      { parseJson: false },
    );
    assert.notEqual(result.status, 0);
    assert.deepEqual(fs.readFileSync(inventoryPath), before);
    assert.deepEqual(fs.readdirSync(path.dirname(inventoryPath)), ['kitia-lock.json']);
  }
});

test('top-level help and doctor network probes use the executable argument contract', () => {
  const help = invoke(['--help'], { parseJson: false });
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /Usage:/);
  assert.match(help.stdout, /web \[--no-open\]/);
  assert.match(help.stdout, /--destination <[^>]+\bmistral\b>.*repeat/);
  assert.doesNotMatch(help.stdout, /--tool\b/);
  assert.doesNotMatch(help.stdout, /\bonboarding\b/i);

  const removedGuideCommand = invoke(['onboarding'], { parseJson: false });
  assert.equal(removedGuideCommand.status, 1);
  assert.match(removedGuideCommand.stderr, /Unknown command: onboarding/);

  writeCatalog('Fixture', 'example/catalog', [fixtureResource]);
  const ghScript = path.join(temporary, 'gh-fixture.cjs');
  const invoked = path.join(temporary, 'gh-invoked.jsonl');
  fs.writeFileSync(
    ghScript,
    [
      'const fs = require("node:fs");',
      'const args = process.argv.slice(2);',
      'fs.appendFileSync(process.env.KITIA_TEST_GH_INVOKED, `${JSON.stringify(args)}\\n`);',
      'process.stdout.write(args[0] === "--version" ? "gh version 2.0.0\\n" : "ok\\n");',
      '',
    ].join('\n'),
  );
  const env = { KITIA_TEST_GH_SCRIPT: ghScript, KITIA_TEST_GH_INVOKED: invoked };
  const noNetwork = invoke(['doctor', '--target', temporary, '--json'], { preload: true, env });
  assertSchema(validateReport, noNetwork.json);
  const noNetworkCalls = fs
    .readFileSync(invoked, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  assert.ok(noNetworkCalls.some((args) => args[0] === '--version'));
  assert.ok(noNetworkCalls.some((args) => args[0] === 'skill' && args[1] === '--help'));
  assert.equal(
    noNetworkCalls.some((args) => ['auth', 'api'].includes(args[0])),
    false,
  );

  fs.rmSync(invoked, { force: true });
  const network = invoke(['doctor', '--network', '--target', temporary, '--json'], { preload: true, env });
  assertSchema(validateReport, network.json);
  const calls = fs
    .readFileSync(invoked, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  assert.ok(calls.some((args) => args[0] === 'auth'));
  assert.ok(calls.some((args) => args[0] === 'api'));

  fs.rmSync(invoked, { force: true });
  const rejected = invoke(['check', '--network', '--json'], { preload: true, env });
  assert.equal(rejected.status, 1);
  assertSchema(validateReport, rejected.json);
  assert.equal(rejected.json.errors[0]?.code, 'INVALID_ARGUMENT');
  assert.equal(fs.existsSync(invoked), false);
});

test('migration help and invalid flags dispatch through the executable contract', () => {
  const help = invoke(['migrate', '--help'], { parseJson: false });
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /Usage: .* migrate \[--dry-run \| --apply\]/);

  const invalid = invoke(['migrate', '--invalid'], { parseJson: false });
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /Unknown option: --invalid/);
});
