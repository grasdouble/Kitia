import assert from 'node:assert/strict';
import test from 'node:test';

import { validateContributionRequest, contributionMessageProblem, mayContainSecret } from '../index.js';

test('standalone contribution permits project/user skills and agents but project-only instructions', () => {
  for (const kind of ['skill', 'agent']) {
    for (const scope of ['project', 'user']) {
      assert.deepEqual(validateContributionRequest({ kind, scope, mode: 'unmanaged' }), { valid: true });
    }
  }
  assert.deepEqual(validateContributionRequest({ kind: 'instruction', scope: 'project', mode: 'unmanaged' }), {
    valid: true,
  });
  assert.deepEqual(validateContributionRequest({ kind: 'instruction', scope: 'user', mode: 'unmanaged' }), {
    valid: false,
    reason: 'unsupported-scope',
  });
});

test('only skills may exclude safe paths, and a new one keeps its entry', () => {
  assert.deepEqual(
    validateContributionRequest({
      kind: 'skill',
      scope: 'project',
      mode: 'unmanaged',
      exclude: ['README.md', 'docs/notes.txt'],
    }),
    { valid: true },
  );
  for (const request of [
    { kind: 'agent', scope: 'project', mode: 'unmanaged', exclude: ['README.md'] },
    { kind: 'skill', scope: 'project', mode: 'installed', exclude: ['../outside'] },
    { kind: 'skill', scope: 'project', mode: 'unmanaged', exclude: ['../outside'] },
    { kind: 'skill', scope: 'project', mode: 'unmanaged', exclude: ['SKILL.md'] },
  ]) {
    assert.deepEqual(validateContributionRequest(request), { valid: false, reason: 'invalid-exclusions' });
  }
});

test('installed changes and native plugin add/update require their matching proposal identities', () => {
  assert.deepEqual(
    validateContributionRequest({
      kind: 'skill',
      scope: 'user',
      mode: 'installed',
      installation: { verified: true, changed: true },
    }),
    { valid: true },
  );
  assert.deepEqual(
    validateContributionRequest({
      kind: 'skill',
      scope: 'project',
      mode: 'installed',
      installation: { verified: false, changed: true },
    }),
    {
      valid: false,
      reason: 'unverified-installation',
    },
  );
  assert.deepEqual(validateContributionRequest({ kind: 'plugin', mode: 'add', packagePath: 'plugins/new' }), {
    valid: true,
  });
  assert.deepEqual(
    validateContributionRequest({
      kind: 'plugin',
      mode: 'update',
      packagePath: 'plugins/existing',
      plugin: { verified: true, packagePath: 'plugins/existing' },
    }),
    { valid: true },
  );
  assert.deepEqual(
    validateContributionRequest({
      kind: 'plugin',
      mode: 'update',
      packagePath: 'plugins/other',
      plugin: { verified: true, packagePath: 'plugins/existing' },
    }),
    {
      valid: false,
      reason: 'plugin-path-mismatch',
    },
  );
  assert.deepEqual(
    validateContributionRequest({
      kind: 'plugin',
      mode: 'update',
      packagePath: '../outside',
      plugin: { verified: true },
    }),
    {
      valid: false,
      reason: 'unsafe-path',
    },
  );
});

test('a sentence can name a token, and only a quoted value or a known secret blocks it', () => {
  const title = 'fix(skill): token: authentication-rework';
  assert.equal(contributionMessageProblem({ title, body: 'Uses password: correct-horse-battery.' }), undefined);
  assert.equal(contributionMessageProblem({ title, body: "token = 'abcdefghijklmnop'" }).reason, 'secret-message');
  assert.ok(mayContainSecret('token: authentication-rework'), 'files keep the wider rule');
});

const withUserInfo = (userInfo, scheme = 'https') => `Clone ${scheme}://${userInfo}@host.example/repo.git first.`;
const quotedAsMessage = (text) => contributionMessageProblem({ title: 'docs(skill): clone', body: text })?.reason;

test('a password in a URL is a secret in files and in pull request texts, whatever the scheme', () => {
  for (const text of [
    withUserInfo('bob:hunter2hunter2'),
    withUserInfo('bob:short'),
    withUserInfo(':hunter2'),
    withUserInfo('bob@corp.example:hunter2'),
    withUserInfo('bob:hunter@2'),
    withUserInfo('bob:hunter:2'),
    withUserInfo('bob:12345678'),
    withUserInfo('bob:password1234'),
    withUserInfo('bob:$ecret9'),
    ...['2024,abc', '2024)abc', '2024]abc', '2024}abc', '2024abc', '2024', '123456;abc', 'a2024;abc', ';2024'].map(
      (password) => withUserInfo(`bob:${password}`),
    ),
    '<http://localhost:3000>,<https://bob:hunter2@host.example>',
    withUserInfo('bob:${DB_PASSWORD:-hunter2}'),
    withUserInfo('bob:hunter2', 'postgresql+psycopg2'),
    withUserInfo('bob:hunter2', 'FTP'),
    'redis://:hunter2@cache.example:6379/0',
    'mysql://bob:hunter2@/orders',
    '{"registry":"https://bob:hunter2@host.example"}',
    `${withUserInfo('bob:password')} ${withUserInfo('bob:hunter2')}`,
  ]) {
    assert.equal(mayContainSecret(text), true, text);
    assert.equal(quotedAsMessage(text), 'secret-message', text);
  }
  assert.equal(
    contributionMessageProblem({ title: 'docs: clone https://bob:hunter2@host.example' }).reason,
    'secret-message',
  );
});

test('a placeholder in a URL, or a URL without a password, is not a secret', () => {
  for (const text of [
    ...[
      'password',
      'PASS',
      'pwd',
      'secret',
      'token',
      'your-password',
      'my_token',
      'your_api_key_here',
      'changeme',
      'x-oauth-basic',
      '<password>',
      '[REDACTED]',
      '{password}',
      '{{password}}',
      '${DB_PASSWORD}',
      '${process.env.DB_PASSWORD}',
      '$DB_PASSWORD',
      '$password',
      '%s',
      '***',
      'xxx',
      'XXXXXXXX',
      '...',
    ].map((password) => withUserInfo(`bob:${password}`)),
    withUserInfo('bob'),
    withUserInfo('bob:'),
    'ssh://git@host.example:22/team/repo.git',
    'http://localhost:3000',
    'http://localhost:3000/@scope/package',
    'https://host.example:8443?to=bob@corp.example',
    'https://host.example:8443#bob@corp.example',
    'https://host.example/a:b@c',
    'http://localhost:3000 and bob@corp.example',
    '<http://localhost:3000>,<mailto:bob@corp.example>',
    '|http://host.example:3000|bob@corp.example|',
    'jdbc:sqlserver://h:1433;user=admin@srv;',
    'jdbc:sqlserver://h:65535;user=admin@srv;',
    'http://h:1|bob@corp.example',
    '{"url":"http://localhost:3000","mail":"bob@corp.example"}',
    '"http://localhost:3000\\nbob@corp.example"',
    'git@host.example:team/repo.git',
    'bob:hunter2@host.example',
  ]) {
    assert.equal(mayContainSecret(text), false, text);
    assert.equal(quotedAsMessage(text), undefined, text);
  }
});

test('a Google key is a secret, also with a dash or an underscore', () => {
  for (const key of ['AIzaSyD-9tSrke72PouQMnMX-a7eZSW0jkFMBWY', 'AIzaSyD_9tSrke72PouQMnMX_a7eZSW0jkFMBWY'])
    assert.equal(mayContainSecret(`The key is ${key}.`), true, key);
  assert.equal(mayContainSecret('AIzaSyD-9tSrke72'), false);
});
