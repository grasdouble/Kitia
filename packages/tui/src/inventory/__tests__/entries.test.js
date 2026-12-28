import assert from 'node:assert/strict';
import test from 'node:test';

import { unlabelled } from '../catalog-labels.js';
import { presentInventory } from '../entries.js';

const copy = (root, ...files) => ['SKILL.md', ...files].map((file) => `${root}/skills/tidy/${file}`);
const paths = [...copy('.agents', 'run.sh'), ...copy('.claude', 'run.sh')];
const tidy = { kind: 'skill', id: 'tidy', catalog: 'Team', managed: true, paths };
const shownIssues = (resource) => presentInventory({ resources: [resource] }).resources[0].issues;

test('an issue of a skill names the entry of each copy it is about, and acts on the resource itself', () => {
  const resource = {
    ...tidy,
    issues: [
      { code: 'UPDATE_AVAILABLE', paths },
      { code: 'LOCAL_MODIFICATIONS', paths: ['.claude/skills/tidy/run.sh'] },
      { code: 'REMOVED_FROM_CATALOG' },
    ],
  };
  assert.deepEqual(shownIssues(resource), [
    { code: 'UPDATE_AVAILABLE', paths: ['.agents/skills/tidy/SKILL.md', '.claude/skills/tidy/SKILL.md'] },
    { code: 'LOCAL_MODIFICATIONS', paths: ['.claude/skills/tidy/SKILL.md'] },
    { code: 'REMOVED_FROM_CATALOG' },
  ]);
  const [shown] = presentInventory({ resources: [resource] }).resources;
  assert.equal(unlabelled(shown), resource);
});

test('an issue of another kind keeps its paths', () => {
  const issues = [{ code: 'MISSING_FILES', paths: ['.claude/agents/tidy.md'] }];
  assert.deepEqual(shownIssues({ ...tidy, kind: 'agent', paths: ['.claude/agents/tidy.md'], issues }), issues);
});
