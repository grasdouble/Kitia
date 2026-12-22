import assert from 'node:assert/strict';
import test from 'node:test';

import { importCollection } from '../index.js';

const manifest = {
  collection_version: 1,
  catalogs: [
    {
      name: 'Team Tools',
      repository: 'https://github.com/acme/tools',
      mode: 'custom',
      entries: [{ kind: 'skill', id: 'review', path: 'skills/review' }],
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
const envelope = {
  signature_version: 1,
  algorithm: 'Ed25519',
  key_id: `sha256:${'a'.repeat(64)}`,
  value: `${'A'.repeat(86)}==`,
};

test('requires an approved key for signed imports and publishes references only after validation', async () => {
  const signed = { ...manifest, signature: envelope };
  let published;
  const ports = {
    catalogDefinitions: {
      async list() {
        return [];
      },
    },
    signature: {
      async verify() {
        return true;
      },
    },
    collectionPublisher: {
      async publish(value) {
        published = value;
      },
    },
  };
  await assert.rejects(importCollection(signed, ports), /approved out of band/i);
  assert.equal(published, undefined);
  const result = await importCollection(signed, { ...ports, trustedKey: 'approved.pem' });
  assert.deepEqual(result.imported, ['Team Tools']);
  assert.equal(published.indexes[0].index.resources[0].source_path, 'skills/review');
  assert.equal('content' in published.indexes[0].index.resources[0], false);
  assert.deepEqual(published.definitions[0].entries, manifest.catalogs[0].entries);
});

test('rejects a configured catalog identity conflict before atomic publication', async () => {
  let published = false;
  await assert.rejects(
    importCollection(manifest, {
      catalogDefinitions: {
        async list() {
          return [{ id: 'team-tools', name: 'Team Tools', url: 'https://github.com/other/repo' }];
        },
      },
      collectionPublisher: {
        async publish() {
          published = true;
        },
      },
    }),
    /catalog name or repository conflict/i,
  );
  assert.equal(published, false);
});
