import assert from 'node:assert/strict';
import test from 'node:test';

import { createDiagnosticsReport } from '../index.js';

test('doctor report preserves strict check results in the versioned report envelope', () => {
  assert.deepEqual(
    createDiagnosticsReport({
      command: 'doctor',
      checks: [
        { id: 'catalogs', status: 'error', code: 'CATALOG_INVALID', message: 'Catalog Alpha: invalid index' },
        { id: 'environment', status: 'ok', message: 'Node.js is supported' },
      ],
    }),
    {
      schema_version: 1,
      command: 'doctor',
      dry_run: false,
      status: 'error',
      resources: [],
      actions: [],
      warnings: [],
      messages: [],
      errors: [{ code: 'CATALOG_INVALID', message: 'Catalog Alpha: invalid index' }],
      checks: [
        { id: 'catalogs', status: 'error', message: 'Catalog Alpha: invalid index' },
        { id: 'environment', status: 'ok', message: 'Node.js is supported' },
      ],
    },
  );
});
