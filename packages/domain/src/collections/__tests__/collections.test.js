import assert from 'node:assert/strict';
import test from 'node:test';

import { validateCollection } from '../index.js';

test('accepts the documented collection_version catalog-grouped wire format', () => {
  const collection = {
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
  assert.deepEqual(validateCollection(collection), collection);
  assert.throws(
    () =>
      validateCollection({
        ...collection,
        catalogs: [
          { ...collection.catalogs[0], resources: [{ ...collection.catalogs[0].resources[0], kind: 'plugin' }] },
        ],
      }),
    /unsupported resource kind/i,
  );
});
