import assert from 'node:assert/strict';
import test from 'node:test';

import { diagnoseEnvironment } from '../index.js';

test('validate checks every catalog without running doctor environment or installation probes', async () => {
  const calls = [];
  const result = await diagnoseEnvironment(
    { command: 'validate' },
    {
      catalogs: {
        async validateAll() {
          calls.push('catalogs');
          return [{ id: 'catalog:team', status: 'ok', message: 'Catalog is valid' }];
        },
      },
      environment: {
        async inspect() {
          calls.push('environment');
          return [];
        },
      },
      installations: {
        async inspect() {
          calls.push('installations');
          return [];
        },
      },
    },
  );
  assert.deepEqual(calls, ['catalogs']);
  assert.deepEqual(
    result.checks.map(({ id }) => id),
    ['catalog:team'],
  );
});
