import assert from 'node:assert/strict';
import test from 'node:test';

import { canonicalizeCollection } from '@grasdouble/kitia-domain/collections';

import { exportCollection } from '../index.js';

const signatureEnvelope = {
  signature_version: 1,
  algorithm: 'Ed25519',
  key_id: `sha256:${'b'.repeat(64)}`,
  value: `${'A'.repeat(86)}==`,
};

function resource(kind, id, source_path, extra = {}) {
  return { kind, id, source_path, description: `${id} description`, license_status: 'permissive', ...extra };
}

test('exports selected pinned resources once and signs the canonical catalog-grouped manifest', async () => {
  const resources = [
    resource('agent', 'reviewer', 'agents/reviewer.agent.md'),
    resource('instruction', 'guide', 'instructions/guide.instructions.md', { applyTo: ['**/*.md'] }),
  ];
  let reads = 0;
  let signed;
  const unsigned = {
    collection_version: 1,
    catalogs: [
      {
        name: 'Team Tools',
        repository: 'https://github.com/acme/tools.git',
        mode: 'custom',
        entries: [
          { kind: 'skill', path: 'skills' },
          { kind: 'agent', path: 'agents' },
          { kind: 'instruction', path: 'instructions' },
        ],
        source_ref: 'a'.repeat(40),
        resources: [
          {
            kind: 'agent',
            id: 'reviewer',
            source_path: 'agents/reviewer.agent.md',
            description: 'reviewer description',
            license_status: 'permissive',
          },
          {
            kind: 'instruction',
            id: 'guide',
            source_path: 'instructions/guide.instructions.md',
            description: 'guide description',
            license_status: 'permissive',
            apply_to: ['**/*.md'],
          },
        ],
      },
    ],
  };
  const result = await exportCollection(
    { selectors: ['team:agent:reviewer', 'team:instruction:guide'], signingKey: 'approved-private.pem' },
    {
      catalogDefinitions: {
        async list() {
          return [
            {
              id: 'team',
              name: 'Team Tools',
              url: 'https://github.com/acme/tools.git',
              setup: 'custom',
              mappings: { skill: 'skills', agent: 'agents', instruction: 'instructions' },
            },
          ];
        },
      },
      catalogIndex: {
        async read(id) {
          reads += 1;
          assert.equal(id, 'team');
          return { source_ref: 'A'.repeat(40), resources };
        },
      },
      signature: {
        async sign(payload, key) {
          signed = { payload, key };
          return signatureEnvelope;
        },
      },
    },
  );
  assert.equal(reads, 1);
  assert.deepEqual(result.catalogs[0].entries, unsigned.catalogs[0].entries);
  assert.equal(result.catalogs[0].source_ref, 'a'.repeat(40));
  assert.deepEqual(result.catalogs[0].resources, unsigned.catalogs[0].resources);
  assert.equal(signed.payload, canonicalizeCollection(unsigned));
  assert.equal(signed.key, 'approved-private.pem');
  assert.deepEqual(result.signature, signatureEnvelope);
});

test('rejects invalid selectors, unavailable catalog pins, and missing selected resources', async () => {
  await assert.rejects(exportCollection({ selectors: [] }, {}), /select at least one resource/);
  const ports = {
    catalogDefinitions: {
      async list() {
        return [{ id: 'team', name: 'Team', url: 'https://github.com/acme/tools' }];
      },
    },
    catalogIndex: {
      async read() {
        return { source_ref: 'main', resources: [] };
      },
    },
  };
  await assert.rejects(exportCollection({ selectors: ['invalid'] }, ports), /Invalid resource selector/);
  await assert.rejects(exportCollection({ selectors: ['missing:skill:review'] }, ports), /Unknown catalog/);
  await assert.rejects(exportCollection({ selectors: ['team:skill:review'] }, ports), /full commit pin/);
  const pinned = {
    ...ports,
    catalogIndex: {
      async read() {
        return { source_ref: 'a'.repeat(40), resources: [] };
      },
    },
  };
  await assert.rejects(exportCollection({ selectors: ['team:skill:review'] }, pinned), /not available/);
  const valid = {
    catalogDefinitions: {
      async list() {
        return [{ id: 'team', name: 'Team Tools', url: 'https://github.com/acme/tools' }];
      },
    },
    catalogIndex: {
      async read() {
        return { source_ref: 'a'.repeat(40), resources: [resource('skill', 'review', 'skills/review')] };
      },
    },
    signature: {},
  };
  await assert.rejects(
    exportCollection({ selectors: ['team:skill:review'], signingKey: 'private.pem' }, valid),
    /Signing is unavailable/,
  );
});
