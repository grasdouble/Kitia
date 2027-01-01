import assert from 'node:assert/strict';
import test from 'node:test';

import { runDiagnosticsCommand } from '../index.js';

test('doctor JSON output is the versioned report and attention exits with status 2', async () => {
  const result = await runDiagnosticsCommand(
    { command: 'doctor' },
    {
      catalogs: { validateAll: async () => [{ id: 'catalog:alpha', status: 'ok', message: 'Catalog Alpha is valid' }] },
      environment: {
        inspect: async () => [
          { id: 'environment', status: 'warning', code: 'GH_UNAVAILABLE', message: 'GitHub CLI is unavailable' },
        ],
      },
      installations: {
        inspect: async () => [{ id: 'installations', status: 'ok', message: 'Installations inspected' }],
      },
    },
  );
  assert.equal(result.exitCode, 2);
  assert.deepEqual(JSON.parse(result.output), result.report);
  assert.equal(result.report.schema_version, 1);
  assert.equal(result.report.status, 'attention');
  assert.deepEqual(result.report.warnings, [{ code: 'GH_UNAVAILABLE', message: 'GitHub CLI is unavailable' }]);
});
test('doctor human output renders diagnostic findings without the JSON envelope', async () => {
  const result = await runDiagnosticsCommand(
    { command: 'doctor', json: false },
    {
      catalogs: { validateAll: async () => [{ id: 'catalog:alpha', status: 'ok', message: 'Catalog Alpha is valid' }] },
      environment: {
        inspect: async () => [
          { id: 'github-cli', status: 'warning', code: 'GH_UNAVAILABLE', message: 'GitHub CLI is unavailable' },
        ],
      },
      installations: {
        inspect: async () => [{ id: 'installations', status: 'ok', message: 'Installations inspected' }],
      },
    },
  );
  assert.match(result.output, /^Doctor: attention/);
  assert.match(result.output, /WARNING github-cli: GitHub CLI is unavailable/);
  assert.doesNotMatch(result.output, /"schema_version"/);
});
