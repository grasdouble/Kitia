import assert from 'node:assert/strict';
import test from 'node:test';

import { catalogImportConflict, catalogImportSummary, catalogInstalledCountStatus } from '../index.js';

test('an imported source conflicts with a catalog of the same name or repository, however they are written', () => {
  const catalogs = [{ name: 'Team', url: 'https://github.com/acme/team' }];
  const conflicts = (name, repository) => catalogImportConflict({ name, repository }, catalogs);
  assert.equal(conflicts(' team ', 'https://github.com/acme/other'), true);
  assert.equal(conflicts('Copy', 'https://GitHub.com/Acme/Team.git/'), true);
  assert.equal(conflicts('Other', 'https://github.com/acme/other'), false);
  assert.equal(catalogImportConflict(null, catalogs), false);
});

test('the summary of an import counts and names what was added, ignored and read', () => {
  assert.deepEqual(
    catalogImportSummary({
      added: ['Extra', 'Late'],
      ignored: [{ name: 'Team', reason: 'Catalog name already exists.' }],
      refreshed: [{ name: 'Extra', count: 3 }],
      refreshFailures: [{ name: 'Late', message: 'offline' }],
    }),
    [
      'Imported 2, ignored 1, refreshed 1, refresh failed 1.',
      'Added (2): Extra, Late',
      'Ignored (1):',
      'Team: Catalog name already exists.',
      'Refreshed (1): Extra · 3',
      'Refresh failed (1):',
      'Late: offline',
    ],
  );
  assert.equal(catalogImportSummary()[1], 'Added (0): none');
});

test('the installed count of a catalog tells whether a scope could not be read', () => {
  assert.equal(catalogInstalledCountStatus({ installedCount: 2 }), 'complete');
  assert.equal(catalogInstalledCountStatus({ installedCount: 2, installedCountPartial: true }), 'partial');
  assert.equal(catalogInstalledCountStatus({ installedCount: null }), 'unavailable');
});
