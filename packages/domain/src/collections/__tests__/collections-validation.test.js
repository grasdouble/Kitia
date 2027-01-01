import assert from 'node:assert/strict';
import test from 'node:test';

import { canonicalizeCollection, validateCollection } from '../index.js';

function collection() {
  return {
    collection_version: 1,
    catalogs: [
      {
        name: 'Team Tools',
        repository: 'https://github.com/acme/tools.git',
        source_ref: 'a'.repeat(40),
        resources: [
          {
            kind: 'skill',
            id: 'review',
            source_path: 'skills/review',
            description: 'Review PRs',
            license_status: 'permissive',
          },
        ],
      },
    ],
  };
}

test('validates custom entries, all standalone resource kinds, and signed envelopes', () => {
  const value = collection();
  value.catalogs[0].mode = 'custom';
  value.catalogs[0].entries = [
    { kind: 'skill', id: 'review', path: 'skills/review/' },
    { kind: 'agent', path: 'agents/release.agent.md' },
    { kind: 'instruction', id: 'guidance', path: 'instructions/guide.instructions.md' },
  ];
  value.catalogs[0].resources.push(
    {
      kind: 'agent',
      id: 'release',
      source_path: 'agents/release.agent.md',
      description: 'Release helper',
      license_status: 'permissive',
    },
    {
      kind: 'instruction',
      id: 'guide',
      source_path: 'instructions/guide.instructions.md',
      description: 'Repository guidance',
      license_status: 'permissive',
      apply_to: ['**/*.js'],
    },
  );
  value.signature = {
    signature_version: 1,
    algorithm: 'Ed25519',
    key_id: `sha256:${'b'.repeat(64)}`,
    value: Buffer.alloc(64).toString('base64'),
  };
  assert.equal(validateCollection(value), value);
});

test('rejects invalid collection identities, paths, references, and signatures', () => {
  const cases = [
    [
      'wrong version',
      (value) => {
        value.collection_version = 2;
      },
      /collection_version/,
    ],
    [
      'empty catalogs',
      (value) => {
        value.catalogs = [];
      },
      /non-empty catalogs/,
    ],
    [
      'unknown collection field',
      (value) => {
        value.extra = true;
      },
      /non-empty catalogs/,
    ],
    [
      'invalid catalog name',
      (value) => {
        value.catalogs[0].name = 'Team/Tools';
      },
      /catalog name/,
    ],
    [
      'invalid repository URL',
      (value) => {
        value.catalogs[0].repository = 'http://github.com/acme/tools';
      },
      /repository URL/,
    ],
    [
      'unparseable repository URL',
      (value) => {
        value.catalogs[0].repository = 'not a URL';
      },
      /repository URL/,
    ],
    [
      'repository credentials',
      (value) => {
        value.catalogs[0].repository = 'https://user@github.com/acme/tools';
      },
      /repository URL/,
    ],
    [
      'repository custom port',
      (value) => {
        value.catalogs[0].repository = 'https://github.com:444/acme/tools';
      },
      /repository URL/,
    ],
    [
      'repository query',
      (value) => {
        value.catalogs[0].repository = 'https://github.com/acme/tools?q=1';
      },
      /repository URL/,
    ],
    [
      'repository fragment',
      (value) => {
        value.catalogs[0].repository = 'https://github.com/acme/tools#readme';
      },
      /repository URL/,
    ],
    [
      'repository path with extra segment',
      (value) => {
        value.catalogs[0].repository = 'https://github.com/acme/tools/extra';
      },
      /repository URL/,
    ],
    [
      'duplicate catalog name',
      (value) => {
        value.catalogs.push({ ...value.catalogs[0], name: 'team tools', repository: 'https://github.com/acme/other' });
      },
      /Duplicate catalog/,
    ],
    [
      'duplicate repository',
      (value) => {
        value.catalogs.push({ ...value.catalogs[0], name: 'Other Tools' });
      },
      /Duplicate catalog/,
    ],
    [
      'unsupported catalog mode',
      (value) => {
        value.catalogs[0].mode = 'remote';
      },
      /catalog mode/,
    ],
    [
      'custom catalog without entries',
      (value) => {
        value.catalogs[0].mode = 'custom';
      },
      /entries/,
    ],
    [
      'basic catalog with entries',
      (value) => {
        value.catalogs[0].entries = [{ kind: 'skill', path: 'skills' }];
      },
      /Basic catalogs/,
    ],
    [
      'unsafe custom entry path',
      (value) => {
        value.catalogs[0].mode = 'custom';
        value.catalogs[0].entries = [{ kind: 'skill', path: '../outside' }];
      },
      /entry path/,
    ],
    [
      'backslash custom entry path',
      (value) => {
        value.catalogs[0].mode = 'custom';
        value.catalogs[0].entries = [{ kind: 'skill', path: 'skills\\\\review' }];
      },
      /entry path/,
    ],
    [
      'absolute custom entry path',
      (value) => {
        value.catalogs[0].mode = 'custom';
        value.catalogs[0].entries = [{ kind: 'skill', path: '/skills/review' }];
      },
      /entry path/,
    ],
    [
      'empty custom entry path segment',
      (value) => {
        value.catalogs[0].mode = 'custom';
        value.catalogs[0].entries = [{ kind: 'skill', path: 'skills//review' }];
      },
      /entry path/,
    ],
    [
      'dot custom entry path segment',
      (value) => {
        value.catalogs[0].mode = 'custom';
        value.catalogs[0].entries = [{ kind: 'skill', path: 'skills/./review' }];
      },
      /entry path/,
    ],
    [
      'custom entry with unknown field',
      (value) => {
        value.catalogs[0].mode = 'custom';
        value.catalogs[0].entries = [{ kind: 'skill', path: 'skills', extra: true }];
      },
      /Invalid catalog entry/,
    ],
    [
      'unsupported custom entry kind',
      (value) => {
        value.catalogs[0].mode = 'custom';
        value.catalogs[0].entries = [{ kind: 'plugin', path: 'plugins/review' }];
      },
      /Invalid catalog entry/,
    ],
    [
      'invalid custom entry ID',
      (value) => {
        value.catalogs[0].mode = 'custom';
        value.catalogs[0].entries = [{ kind: 'skill', id: 'bad id', path: 'skills' }];
      },
      /entry id/,
    ],
    [
      'duplicate custom entry',
      (value) => {
        value.catalogs[0].mode = 'custom';
        value.catalogs[0].entries = [
          { kind: 'skill', id: 'review', path: 'skills/review' },
          { kind: 'skill', id: 'review', path: 'skills/other' },
        ];
      },
      /Duplicate catalog entry/,
    ],
    [
      'invalid source revision',
      (value) => {
        value.catalogs[0].source_ref = 'main';
      },
      /source_ref/,
    ],
    [
      'empty catalog name',
      (value) => {
        value.catalogs[0].name = ' ';
      },
      /catalog name/,
    ],
    [
      'invalid catalog name separator',
      (value) => {
        value.catalogs[0].name = 'bad/name';
      },
      /catalog name/,
    ],
    [
      'empty resources',
      (value) => {
        value.catalogs[0].resources = [];
      },
      /resources/,
    ],
    [
      'resource ID mismatch',
      (value) => {
        value.catalogs[0].resources[0].source_path = 'skills/other';
      },
      /end with its id/,
    ],
    [
      'resource source path with backslash',
      (value) => {
        value.catalogs[0].resources[0].source_path = 'skills\\\\review';
      },
      /source_path/,
    ],
    [
      'resource source path with NUL',
      (value) => {
        value.catalogs[0].resources[0].source_path = 'skills/\\0review';
      },
      /source_path/,
    ],
    [
      'resource source path with empty segment',
      (value) => {
        value.catalogs[0].resources[0].source_path = 'skills//review';
      },
      /source_path/,
    ],
    [
      'resource source path with dot segment',
      (value) => {
        value.catalogs[0].resources[0].source_path = 'skills/./review';
      },
      /source_path/,
    ],
    [
      'unsupported resource field',
      (value) => {
        value.catalogs[0].resources[0].extra = true;
      },
      /Unexpected resource field/,
    ],
    [
      'invalid agent path identity',
      (value) => {
        value.catalogs[0].resources[0] = {
          kind: 'agent',
          id: 'release',
          source_path: 'agents/other.md',
          description: 'Helper',
          license_status: 'permissive',
        };
      },
      /identify agent/,
    ],
    [
      'invalid resource ID',
      (value) => {
        value.catalogs[0].resources[0].id = 'Bad ID';
      },
      /resource id/,
    ],
    [
      'unsafe resource source path',
      (value) => {
        value.catalogs[0].resources[0].source_path = 'skills/../review';
      },
      /source_path/,
    ],
    [
      'invalid resource description',
      (value) => {
        value.catalogs[0].resources[0].description = ' ';
      },
      /description/,
    ],
    [
      'invalid resource license',
      (value) => {
        value.catalogs[0].resources[0].license_status = '';
      },
      /license_status/,
    ],
    [
      'invalid resource apply_to',
      (value) => {
        value.catalogs[0].resources[0].apply_to = 'src';
      },
      /apply_to/,
    ],
    [
      'invalid resource apply_to value',
      (value) => {
        value.catalogs[0].resources[0].apply_to = [1];
      },
      /apply_to/,
    ],
    [
      'unsupported apply_to kind',
      (value) => {
        value.catalogs[0].resources[0].apply_to = ['**/*.js'];
      },
      /only for instructions/,
    ],
    [
      'duplicate resource reference',
      (value) => {
        value.catalogs[0].resources.push({ ...value.catalogs[0].resources[0] });
      },
      /Duplicate resource/,
    ],
    [
      'invalid signature envelope',
      (value) => {
        value.signature = {
          signature_version: 2,
          algorithm: 'Ed25519',
          key_id: `sha256:${'b'.repeat(64)}`,
          value: Buffer.alloc(64).toString('base64'),
        };
      },
      /signature envelope/,
    ],
    [
      'signature with unknown field',
      (value) => {
        value.signature = {
          signature_version: 1,
          algorithm: 'Ed25519',
          key_id: `sha256:${'b'.repeat(64)}`,
          value: Buffer.alloc(64).toString('base64'),
          extra: true,
        };
      },
      /signature envelope/,
    ],
    [
      'invalid signature bytes',
      (value) => {
        value.signature = {
          signature_version: 1,
          algorithm: 'Ed25519',
          key_id: `sha256:${'b'.repeat(64)}`,
          value: 'bad',
        };
      },
      /signature value/,
    ],
  ];
  for (const [label, mutate, expected] of cases) {
    const value = collection();
    mutate(value);
    assert.throws(() => validateCollection(value), expected, label);
  }
  assert.throws(() => validateCollection(null), /Invalid collection/);
  assert.throws(() => validateCollection({ ...collection(), extra: true }), /non-empty catalogs/);
});

test('canonicalization sorts object keys recursively and preserves array order', () => {
  assert.equal(
    canonicalizeCollection({ z: 1, a: { d: 2, b: 3 }, rows: [{ z: 1, a: 2 }] }),
    '{"a":{"b":3,"d":2},"rows":[{"a":2,"z":1}],"z":1}',
  );
});
