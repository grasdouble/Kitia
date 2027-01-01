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
  for (const key of [
    'AIzaSyD-9tSrke72PouQMnMX-a7eZSW0jkFMBWY',
    'AIzaSyD_9tSrke72PouQMnMX_a7eZSW0jkFMBWY',
    'AIzaSyD-9tSrke72PouQMnMX-a7eZSW0jkFMBW-',
  ])
    assert.equal(mayContainSecret(`The key is ${key}.`), true, key);
  assert.equal(mayContainSecret('AIzaSyD-9tSrke72'), false);
});

const assigned = (value) => [
  `password = ${value}`,
  `"api_key": "${value}",`,
  `TOKEN=${value}`,
  `client_secret: '${value}'`,
];

test('an assignment blocks what looks like a real value, also beside the words of a placeholder', () => {
  for (const value of [
    'hunter2hunter2',
    'correct-horse-battery',
    'my-kubernetes-secret-name',
    'your-api-key-9f8Ab27cQe',
    'changeme-7Hq29xLpQ',
    'example-hunter2hunter2',
    'placeholder9f8Ab27cQe',
    'your-api-key-goes-here-9f8Ab27cQe',
    '***9f8Ab27cQe***',
    'xxxx9f8Ab27cQe',
    'process.env.DB_PASSWORD||hunter2hunter2',
    'process.envhunter2hunter2',
    'os.environ-hunter2hunter2',
    '%hunter2-hunter2%',
    '[hunter2hunter2]',
  ])
    for (const text of assigned(value)) assert.equal(mayContainSecret(text), true, text);
  for (const text of [
    "password = process.env.DB_PASSWORD || 'hunter2hunter2'",
    'password = process.env.DB_PASSWORD ?? "hunter2hunter2"',
    'password = process.env.DB_PASSWORD || hunter2hunter2',
    'password = os.environ.get("DB_PASSWORD", "hunter2hunter2")',
    "password = os.getenv('DB_PASSWORD') or 'hunter2hunter2'",
    'password = process.env.DB_PASSWORD + "hunter2hunter2"',
    'password: ${DB_PASSWORD:-hunter2hunter2}',
    "password = process.env.DB_PASS ? process.env.DB_PASS : 'hunter2hunter2'",
    "password = os.getenv('DB_PASSWORD', None) or 'hunter2hunter2'",
    "password = process.env.DB_PASSWORD as string || 'hunter2hunter2'",
    "password = (process.env.DB_PASSWORD || 'hunter2hunter2')",
    "password = process.env.DB_PASSWORD!.concat('hunter2hunter2')",
    'password = process.env.DB_PASS ? process.env.DB_PASS : `hunter2hunter2`',
    "password = (os.getenv('DB_PASSWORD', None)) or 'hunter2hunter2'",
    "password = process.env.DB_PASS\n  ? process.env.DB_PASS\n  : 'hunter2hunter2'",
    "password = process.env.DB_PASS ?\n  process.env.DB_PASS :\n  'hunter2hunter2'",
    "password = os.getenv('DB_PASSWORD', None)\n  or 'hunter2hunter2'",
    `password = process.env.DB_PASSWORD /* ${'why '.repeat(100)} */ || 'hunter2hunter2'`,
    'token = your-api-key-goes-here\npassword = hunter2hunter2',
    'url?token=process.env.API_TOKEN&password=hunter2hunter2',
  ])
    assert.equal(mayContainSecret(text), true, text);
});

test('an assignment accepts an obvious placeholder and a reference to a variable', () => {
  for (const value of [
    'your-api-key-goes-here',
    'YOUR_API_KEY_HERE',
    'yourApiKeyGoesHere',
    'your_github_token',
    'replace-with-your-token',
    'insert-your-password-here',
    'changeme-please',
    'change_me_in_production',
    'example-password',
    'placeholder-token',
    '[REDACTED_PASSWORD]',
    '<your-api-key-goes-here>',
    '<hidden by the administrator>',
    '************',
    'xxxxxxxxxxxxxxxx',
    'xxxx-xxxx-xxxx-xxxx',
    '................',
    '${DATABASE_PASSWORD}',
    '${{ secrets.DATABASE_PASSWORD }}',
    '{{ database_password }}',
    '$DATABASE_PASSWORD',
    '%DATABASE_PASSWORD%',
  ])
    for (const text of assigned(value)) {
      assert.equal(mayContainSecret(text), false, text);
      assert.equal(quotedAsMessage(text), undefined, text);
    }
  for (const text of [
    'const password = process.env.DB_PASSWORD;',
    'connect({ user, password: process.env.DB_PASSWORD })',
    "password = process.env['DB_PASSWORD']",
    'password = os.environ["DB_PASSWORD"]',
    "password = os.environ['DB_PASSWORD']  # from the vault",
    'password = os.environ.get("DB_PASSWORD")',
    'password = os.environ.get("DB_PASSWORD", "")',
    'password = os.environ.get("DB_PASSWORD", "changeme-please")',
    "password = os.getenv('DB_PASSWORD')",
    'String password = System.getenv("DB_PASSWORD");',
    "password = Deno.env.get('DB_PASSWORD')",
    'password: import.meta.env.VITE_PASSWORD,',
    "password = process.env.DB_PASSWORD || ''",
    "password = process.env.DB_PASSWORD ?? 'your-password-here'",
    'password = process.env.DB_PASSWORD || process.env.DATABASE_PASSWORD',
    "password = process.env.DB_PASSWORD ? process.env.DATABASE_PASSWORD : 'your-password-here'",
    "password = os.getenv('DATABASE_PASSWORD', None) or os.environ['FALLBACK_PASSWORD_1']",
    "connect({ password: process.env.DB_PASSWORD, host: 'database.example' })",
    "connect({ password: process.env.DB_PASSWORD }, 'database.example')",
    "password = process.env.DB_PASSWORD; host = 'database.example'",
    "password = process.env.DB_PASSWORD\nhost = 'database.example'",
    "password: process.env.DB_PASSWORD,\n  host: 'database.example'",
    "password = os.environ['DB_PASSWORD']  # from 'vault.example/kv'",
    "password = process.env.DB_PASSWORD ?? fail('DATABASE_PASSWORD is not set')",
    'password: ${DB_PASSWORD:-changeme}',
    'password: ${DB_PASSWORD:-your-password-here}',
  ])
    assert.equal(mayContainSecret(text), false, text);
  assert.equal(mayContainSecret(withUserInfo('bob:your-api-key-goes-here')), false, 'as in a URL');
});

test('looking for secrets takes a time that grows with the text, whatever it repeats', () => {
  const long = 200_000;
  const texts = [
    'token'.repeat(long / 5),
    'token='.repeat(long / 6),
    `token=${'your-'.repeat(long / 5)}!`,
    `token=${'*'.repeat(long)}a`,
    'token=process.env.X||'.repeat(long / 21),
    'token = process.env.API_TOKEN || '.repeat(long / 33),
    `token${' '.repeat(long)}x`,
    'token=${A:-'.repeat(long / 11),
    `token=process.env.X ? "'\`\\`.repeat(long / 25),
    `token=process.env.X ${'('.repeat(long)}`,
    `token=[${'['.repeat(long)}`,
  ];
  for (const text of texts) {
    const start = performance.now();
    mayContainSecret(text);
    assert.ok(performance.now() - start < 1000, text.slice(0, 30));
  }
});
