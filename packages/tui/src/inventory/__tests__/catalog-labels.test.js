import assert from 'node:assert/strict';
import test from 'node:test';

import { labelInventory } from '../catalog-labels.js';

const resource = (kind, id, sourcePath, rest = {}) => ({
  catalog: 'Team',
  kind,
  id,
  sourcePath,
  managed: true,
  ...rest,
});

const labels = (entries, resources) =>
  labelInventory({ catalogs: [{ name: 'Team', entries }], resources }).resources.map(({ catalog }) => catalog);

test('a custom resource is labelled with the folder of its most specific mapping', () => {
  const entries = [
    { kind: 'skill', path: 'skills' },
    { kind: 'skill', path: 'packs/review/SKILL.md' },
    { kind: 'agent', path: 'agents/reviewer.md' },
  ];
  assert.deepEqual(
    labels(entries, [
      resource('skill', 'plan', 'skills/plan'),
      resource('skill', 'deep', 'skills/group/deep'),
      resource('skill', 'review', 'packs/review'),
      resource('agent', 'reviewer', 'agents/reviewer.md'),
    ]),
    ['Team[skills]', 'Team[group]', 'Team[review]', 'Team[agents]'],
  );
});

test('folders sharing a name are told apart by their parents', () => {
  const entries = [
    { kind: 'skill', path: 'a/skills' },
    { kind: 'skill', path: 'b/skills' },
  ];
  assert.deepEqual(
    labels(entries, [resource('skill', 'one', 'a/skills/one'), resource('skill', 'two', 'b/skills/two')]),
    ['Team[a/skills]', 'Team[b/skills]'],
  );
});

test('unmanaged, uncovered and other catalogs keep their catalog name', () => {
  const entries = [{ kind: 'skill', path: 'skills', id: 'plan' }];
  assert.deepEqual(
    labels(entries, [
      resource('skill', 'other', 'skills/other'),
      resource('skill', 'plan', 'elsewhere/plan'),
      resource('skill', 'plan', undefined, { managed: false, catalog: '-' }),
      resource('skill', 'plan', 'skills/plan', { catalog: 'Else' }),
    ]),
    ['Team', 'Team', '-', 'Else'],
  );
});

test('same-named folders installed in different scopes are told apart', () => {
  const catalogs = [
    {
      name: 'Team',
      entries: [
        { kind: 'skill', path: 'web/review' },
        { kind: 'skill', path: 'api/review' },
      ],
    },
  ];
  const current = { catalogs, resources: [resource('skill', 'lint', 'web/review/lint')] };
  const other = { catalogs, resources: [resource('skill', 'audit', 'api/review/audit')] };
  assert.equal(labelInventory(current, other).resources[0].catalog, 'Team[web/review]');
  assert.equal(labelInventory(other, current).resources[0].catalog, 'Team[api/review]');
});
