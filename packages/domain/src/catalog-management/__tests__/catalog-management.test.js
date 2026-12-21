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

test('catalog definitions can be searched and sorted, then added, edited, and removed', () => {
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
  const added = management.addCatalog(definitions, { id: 'beta', name: 'Beta', url: 'https://beta.example/repo' });
  const edited = management.editCatalog(added, 'beta', { name: 'Beta Team' });
  assert.equal(edited.find(({ id }) => id === 'beta').name, 'Beta Team');
  const removed = management.removeCatalog(edited, 'beta');
  assert.deepEqual(
    removed.map(({ id }) => id),
    ['zeta', 'alpha'],
  );
  assert.deepEqual(
    definitions.map(({ id }) => id),
    ['zeta', 'alpha'],
  );
});
