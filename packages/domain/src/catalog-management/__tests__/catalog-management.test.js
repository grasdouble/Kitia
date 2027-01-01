import assert from 'node:assert/strict';
import test from 'node:test';

import * as management from '../index.js';

test('catalog presets expose stable identities and basic repository definitions', () => {
  assert.deepEqual(
    management.CATALOG_PRESETS.map(({ id, name, url, setup }) => ({ id, name, url, setup })),
    [
      { id: 'anthropics', name: 'Anthropics', url: 'https://github.com/anthropics/skills', setup: 'basic' },
      { id: 'matt-pocock', name: 'Matt Pocock', url: 'https://github.com/mattpocock/skills', setup: 'basic' },
      {
        id: 'github-awesome-copilot',
        name: 'GitHub Awesome Copilot',
        url: 'https://github.com/github/awesome-copilot',
        setup: 'basic',
      },
      {
        id: 'blender-skills',
        name: 'Blender Skills',
        url: 'https://github.com/EL4CTEO/blender-skills',
        setup: 'basic',
      },
    ],
  );
});

test('catalog definitions can be searched and sorted', () => {
  const definitions = [
    { id: 'zeta', name: 'Zeta', url: 'https://zeta.example/repo', enabled: true },
    { id: 'alpha', name: 'Alpha', url: 'https://alpha.example/repo', enabled: false },
  ];
  assert.deepEqual(
    management.searchCatalogs(definitions, 'TA').map(({ id }) => id),
    ['zeta'],
  );
  assert.deepEqual(
    management.sortCatalogs(definitions).map(({ id }) => id),
    ['alpha', 'zeta'],
  );
  assert.deepEqual(
    definitions.map(({ id }) => id),
    ['zeta', 'alpha'],
  );
});

test('a catalog name or repository is registered once, whatever the identifiers say', () => {
  const definitions = [
    { id: 'sha-team', name: 'Team', url: 'https://github.com/acme/team' },
    { id: 'sha-other', name: 'Other', url: 'https://github.com/acme/other' },
  ];
  const added = { id: 'team-slug', name: 'team ', url: 'https://github.com/acme/new' };
  assert.throws(() => management.assertCatalogAvailable(definitions, added), /Catalog already exists: team/);
  assert.throws(
    () =>
      management.assertCatalogAvailable(definitions, {
        ...added,
        name: 'New',
        url: 'https://GitHub.com/ACME/Team.git/',
      }),
    /Catalog repository is already registered: ACME\/Team/,
  );
  assert.doesNotThrow(() => management.assertCatalogAvailable(definitions, { ...added, name: 'New' }));
});

test('edited mappings replace the entries, keeping the identifier of an unchanged path', () => {
  const custom = {
    setup: 'custom',
    entries: [
      { kind: 'skill', path: 'skills', id: 'team-skills' },
      { kind: 'agent', path: 'agents', id: 'team-agents' },
    ],
  };
  assert.deepEqual(
    management.catalogChanges(custom, { mappings: { skill: ['skills', 'more'], agent: 'bots', instruction: '' } }),
    {
      entries: [
        { kind: 'skill', path: 'skills', id: 'team-skills' },
        { kind: 'skill', path: 'more' },
        { kind: 'agent', path: 'bots' },
      ],
    },
  );
  assert.deepEqual(management.catalogChanges(custom, { setup: 'basic' }), { setup: 'basic', entries: [] });
  assert.deepEqual(management.catalogChanges(custom, { name: 'Renamed' }), { name: 'Renamed' });
});
