import assert from 'node:assert/strict';
import test from 'node:test';

import { groupNativeMarketplaces } from '../index.js';

test('recognized registrations and catalog declarations share a row with every origin and registration status', () => {
  const groups = groupNativeMarketplaces({
    registrations: [{ client: 'claude', registrationId: 'reg-1', recognizedId: 'vendor:tools', name: 'Tools' }],
    discovered: [
      { catalog: 'team', recognizedId: 'vendor:tools', name: 'Tools' },
      { catalog: 'public', recognizedId: 'vendor:tools', name: 'Tools' },
      { catalog: 'team', name: 'Unrecognized' },
      { catalog: 'public', name: 'Unrecognized' },
    ],
  });

  assert.equal(groups.length, 3);
  assert.deepEqual(groups[0], {
    id: 'recognized:vendor:tools',
    recognizedId: 'vendor:tools',
    name: 'Tools',
    registrations: [{ client: 'claude', registrationId: 'reg-1' }],
    catalogOrigins: ['team', 'public'],
    registrationStatus: 'registered',
  });
  assert.deepEqual(
    groups.slice(1).map(({ registrationStatus, catalogOrigins }) => ({ registrationStatus, catalogOrigins })),
    [
      { registrationStatus: 'unregistered', catalogOrigins: ['team'] },
      { registrationStatus: 'unregistered', catalogOrigins: ['public'] },
    ],
  );
});
