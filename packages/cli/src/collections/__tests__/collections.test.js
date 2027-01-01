import assert from 'node:assert/strict';
import test from 'node:test';

import { exportResourceCollection, importResourceCollection } from '../index.js';

const manifest = {
  collection_version: 1,
  catalogs: [
    {
      name: 'Team Tools',
      repository: 'https://github.com/acme/tools',
      mode: 'basic',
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
  signature: {
    signature_version: 1,
    algorithm: 'Ed25519',
    key_id: `sha256:${'a'.repeat(64)}`,
    value: `${'A'.repeat(86)}==`,
  },
};

test('CLI collection commands read compatibility JSON and keys, then write compatibility JSON', async () => {
  const calls = [];
  const ports = {
    collectionFiles: {
      async read(path) {
        calls.push(['read', path]);
        return manifest;
      },
      async readKey(path) {
        calls.push(['key', path]);
        return 'approved';
      },
      async write(path, value) {
        calls.push(['write', path, value.collection_version, Object.keys(value.catalogs[0])]);
      },
    },
    catalogDefinitions: {
      async list() {
        return [];
      },
    },
    collectionPublisher: { async publish() {} },
    signature: {
      async verify() {
        return true;
      },
      async sign() {
        return {
          signature_version: 1,
          algorithm: 'Ed25519',
          key_id: `sha256:${'a'.repeat(64)}`,
          value: `${'A'.repeat(86)}==`,
        };
      },
    },
  };
  await importResourceCollection('input.json', { trustedKeyPath: 'approved.pem' }, ports);
  await exportResourceCollection(
    'out.json',
    { selectors: ['team:skill:review'], signingKeyPath: 'private.pem' },
    {
      ...ports,
      catalogDefinitions: {
        async list() {
          return [{ id: 'team', name: 'Team Tools', url: 'https://github.com/acme/tools' }];
        },
      },
      catalogIndex: {
        async read() {
          return {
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
          };
        },
      },
    },
  );
  assert.deepEqual(calls, [
    ['read', 'input.json'],
    ['key', 'approved.pem'],
    ['key', 'private.pem'],
    ['write', 'out.json', 1, ['name', 'repository', 'mode', 'source_ref', 'resources']],
  ]);
});
