import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const packages = ['application', 'cli', 'domain', 'node-adapters', 'react-ui', 'tui', 'web'];
const covered = 'export const value = 1;\n';
const uncovered = `export function unused(input) {\n${'  input += 1;\n'.repeat(50)}  return input;\n}\n`;

// The fixture has the layout of the repository, and `shell: true` picks the shell that pnpm uses: cmd.exe on Windows.
function runCoverage(t, packageName, sources) {
  const workspace = realpathSync.native(mkdtempSync(join(tmpdir(), 'kitia-coverage-')));
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  const directory = join(workspace, 'packages', packageName);
  mkdirSync(join(directory, 'src/__tests__'), { recursive: true });
  mkdirSync(join(workspace, 'scripts'));
  cpSync(join(root, '.c8rc.json'), join(workspace, '.c8rc.json'));
  cpSync(join(root, 'scripts/check-coverage-files.mjs'), join(workspace, 'scripts/check-coverage-files.mjs'));
  writeFileSync(join(directory, 'package.json'), '{ "type": "module" }\n');
  writeFileSync(
    join(directory, 'src/__tests__/empty.test.js'),
    "import test from 'node:test';\ntest('passes', () => {});\n",
  );
  for (const [name, content] of Object.entries(sources)) {
    mkdirSync(dirname(join(directory, name)), { recursive: true });
    writeFileSync(join(directory, name), content);
  }

  const { scripts } = JSON.parse(readFileSync(join(root, 'packages', packageName, 'package.json'), 'utf8'));
  const env = { ...process.env };
  // Both would make the nested test runner report to this one.
  delete env.NODE_TEST_CONTEXT;
  delete env.NODE_V8_COVERAGE;
  const pathKey = Object.keys(env).find((key) => key.toUpperCase() === 'PATH');
  env[pathKey] = `${join(root, 'node_modules/.bin')}${delimiter}${env[pathKey]}`;
  const result = spawnSync(scripts.coverage, { cwd: directory, encoding: 'utf8', env, shell: true });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

for (const packageName of packages) {
  test(`${packageName}: the coverage script measures a source file that no test imports`, (t) => {
    const { status, output } = runCoverage(t, packageName, { 'src/covered.js': covered, 'src/unused.js': uncovered });
    assert.match(output, /unused\.js/);
    assert.match(output, /Coverage for lines .* does not meet global threshold/);
    assert.notEqual(status, 0, output);
  });

  test(`${packageName}: the coverage script fails when its pattern matches no source file`, (t) => {
    const { status, output } = runCoverage(t, packageName, { 'outside.js': covered });
    assert.match(output, /Coverage measured no source file/);
    assert.notEqual(status, 0, output);
  });
}

for (const packageName of packages) {
  test(`${packageName}: the coverage script rejects the summary of an earlier run`, (t) => {
    const { status, output } = runCoverage(t, packageName, {
      'src/covered.js': covered,
      // Without the shared reporters, c8 succeeds and writes no summary.
      '../../.c8rc.json': '{}\n',
      'coverage/coverage-summary.json': '{ "total": {}, "src/covered.js": {} }\n',
    });
    assert.notEqual(status, 0, output);
    assert.match(output, /c8 wrote no coverage summary/);
  });
}

test('the coverage script passes when the source files meet the thresholds', (t) => {
  const { status, output } = runCoverage(t, 'domain', {
    'src/covered.js': covered,
    'src/__tests__/covered.test.js': "import '../covered.js';\n",
  });
  assert.match(output, /Source files measured: 1/);
  assert.equal(status, 0, output);
});
