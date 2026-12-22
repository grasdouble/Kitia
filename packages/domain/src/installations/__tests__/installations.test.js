import assert from 'node:assert/strict';
import test from 'node:test';

import { validateInstallationTarget } from '../index.js';

test('standalone scopes allow Project and User for skills and agents but only Project for instructions', () => {
  for (const kind of ['skill', 'agent']) {
    assert.deepEqual(validateInstallationTarget({ kind, scope: 'project' }), { kind, scope: 'project' });
    assert.deepEqual(validateInstallationTarget({ kind, scope: 'user' }), { kind, scope: 'user' });
  }
  assert.deepEqual(validateInstallationTarget({ kind: 'instruction', scope: 'project' }), {
    kind: 'instruction',
    scope: 'project',
  });
  assert.throws(() => validateInstallationTarget({ kind: 'instruction', scope: 'user' }), /Project-only/);
});

test('native plugin scopes match the selected client and reject unsupported local scope', () => {
  for (const client of ['claude', 'copilot', 'omp']) {
    assert.deepEqual(validateInstallationTarget({ kind: 'plugin', client, scope: 'user' }), {
      kind: 'plugin',
      client,
      scope: 'user',
    });
    assert.deepEqual(validateInstallationTarget({ kind: 'plugin', client, scope: 'project' }), {
      kind: 'plugin',
      client,
      scope: 'project',
    });
  }
  assert.deepEqual(validateInstallationTarget({ kind: 'plugin', client: 'claude', scope: 'local' }), {
    kind: 'plugin',
    client: 'claude',
    scope: 'local',
  });
  assert.throws(() => validateInstallationTarget({ kind: 'plugin', client: 'copilot', scope: 'local' }), /Unsupported/);
  assert.throws(() => validateInstallationTarget({ kind: 'plugin', client: 'omp', scope: 'local' }), /Unsupported/);
});

test('unsupported resource kind and native client are rejected', () => {
  assert.throws(() => validateInstallationTarget({ kind: 'collection', scope: 'project' }), /Unsupported/);
  assert.throws(() => validateInstallationTarget({ kind: 'plugin', client: 'unknown', scope: 'user' }), /Unsupported/);
});
