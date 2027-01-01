import assert from 'node:assert/strict';
import test from 'node:test';

import { diagnoseEnvironment } from '../index.js';

test('doctor runs strict catalog, environment, and installation checks without swallowing failures', async () => {
  const report = await diagnoseEnvironment(
    {},
    {
      catalogs: {
        validateAll: async () => [{ id: 'catalogs', status: 'error', code: 'CATALOG_INVALID', message: 'Bad pin' }],
      },
      environment: { inspect: async () => [{ id: 'environment', status: 'ok', message: 'Node supported' }] },
      installations: {
        inspect: async () => [
          { id: 'installations', status: 'warning', code: 'INSTALLATION_UNKNOWN', message: 'Inventory unavailable' },
        ],
      },
    },
  );
  assert.equal(report.status, 'error');
  assert.deepEqual(
    report.checks.map(({ id }) => id),
    ['catalogs', 'environment', 'installations'],
  );
  assert.deepEqual(report.warnings, [{ code: 'INSTALLATION_UNKNOWN', message: 'Inventory unavailable' }]);
});
