import assert from 'node:assert/strict';
import test from 'node:test';

import { importCollection } from '../index.js';

function collection(name = 'New Tools') {
  return {
    collection_version: 1,
    catalogs: [
      {
        name,
        repository: 'https://github.com/acme/new-tools.git',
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

function publisherPort(record) {
  return {
    async publish(value) {
      record.push(value);
    },
  };
}

test('imports a new basic catalog with validated pinned references and no resource payloads', async () => {
  const published = [];
  const result = await importCollection(collection(), {
    catalogDefinitions: {
      async list() {
        return [];
      },
    },
    collectionPublisher: publisherPort(published),
  });
  assert.deepEqual(result, { imported: ['New Tools'], resources: 1 });
  assert.equal(published[0].definitions[0].id, 'new-tools');
  assert.equal(published[0].definitions[0].setup, 'basic');
  assert.equal('entries' in published[0].definitions[0], false);
  assert.equal(published[0].indexes[0].index.source_repository, 'acme/new-tools');
  assert.equal(published[0].indexes[0].index.resources[0].source_path, 'skills/review');
  assert.equal('content' in published[0].indexes[0].index.resources[0], false);
});

test('reuses an identical custom catalog and publishes only the new pinned snapshot', async () => {
  const source = collection('Team Tools');
  source.catalogs[0].mode = 'custom';
  source.catalogs[0].entries = [{ kind: 'skill', id: 'review', path: 'skills/review' }];
  const published = [];
  await importCollection(source, {
    catalogDefinitions: {
      async list() {
        return [
          {
            id: 'team-tools',
            name: 'Team Tools',
            url: 'https://github.com/acme/new-tools',
            setup: 'custom',
            entries: source.catalogs[0].entries,
          },
        ];
      },
    },
    collectionPublisher: publisherPort(published),
  });
  assert.deepEqual(published[0].definitions, []);
  assert.equal(published[0].indexes.length, 1);
});

test('rejects import identity, configuration, and generated ID conflicts before publication', async () => {
  let published = false;
  const ports = {
    catalogDefinitions: {
      async list() {
        return [{ id: 'new-tools', name: 'Other Tools', url: 'https://github.com/acme/other' }];
      },
    },
    collectionPublisher: {
      async publish() {
        published = true;
      },
    },
  };
  await assert.rejects(importCollection(collection(), ports), /identifier conflict/);
  const conflict = collection('Team Tools');
  conflict.catalogs[0].mode = 'custom';
  conflict.catalogs[0].entries = [{ kind: 'skill', id: 'review', path: 'skills/review' }];
  await assert.rejects(
    importCollection(conflict, {
      ...ports,
      catalogDefinitions: {
        async list() {
          return [
            {
              id: 'team-tools',
              name: 'Team Tools',
              url: 'https://github.com/acme/new-tools',
              setup: 'custom',
              entries: [{ kind: 'skill', id: 'other', path: 'skills/other' }],
            },
          ];
        },
      },
    }),
    /configuration conflict/,
  );
  assert.equal(published, false);
});

test('requires explicit trust and a working verifier for signed collections', async () => {
  const signed = {
    ...collection(),
    signature: {
      signature_version: 1,
      algorithm: 'Ed25519',
      key_id: `sha256:${'b'.repeat(64)}`,
      value: `${'A'.repeat(86)}==`,
    },
  };
  const ports = {
    catalogDefinitions: {
      async list() {
        return [];
      },
    },
    collectionPublisher: { async publish() {} },
  };
  await assert.rejects(
    importCollection(collection(), { ...ports, trustedKey: 'trusted.pem' }),
    /collection is unsigned/,
  );
  await assert.rejects(importCollection(signed, ports), /approved out of band/);
  await assert.rejects(
    importCollection(signed, {
      ...ports,
      trustedKey: 'trusted.pem',
      signature: {
        async verify() {
          return false;
        },
      },
    }),
    /verification failed/,
  );
  await assert.rejects(
    importCollection(collection(), { catalogDefinitions: ports.catalogDefinitions }),
    /publisher is unavailable/,
  );
});
