import assert from 'node:assert/strict';
import test from 'node:test';

import { createInstallationInspector } from '../index.js';

test('doctor defaults installation inspection to project scope', async () => {
  const scopes = [];
  const inspector = createInstallationInspector({
    rootForScope(scope) {
      scopes.push(scope);
      return '/tmp/kitia-doctor-project';
    },
  });
  await inspector.inspect();
  assert.deepEqual(scopes, ['project']);
});
test('doctor inspection honors an explicit user scope', async () => {
  const scopes = [];
  const inspector = createInstallationInspector({
    rootForScope(scope) {
      scopes.push(scope);
      return '/tmp/kitia-doctor-user';
    },
  });
  await inspector.inspect({ scope: 'user' });
  assert.deepEqual(scopes, ['user']);
});
