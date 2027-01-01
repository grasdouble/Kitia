import assert from 'node:assert/strict';
import test from 'node:test';

import { confirmation } from '../texts.js';

const directory = '.agents/skills/review';

function question(operation, paths) {
  const resource = { kind: 'skill', id: 'review', catalog: 'Team', paths };
  return confirmation({ operation, resource, payload: { scope: 'user' } }).lines;
}

test('an update or an uninstall of a skill counts the tracked files it does not name', () => {
  const entry = `${directory}/SKILL.md`;
  const files = [entry, `${directory}/references/list.md`, `${directory}/scripts/run.sh`];
  for (const operation of ['update', 'uninstall']) {
    const named = ['Tracked paths:', `• ${entry}`];
    assert.deepEqual(question(operation, files).slice(1, 4), [...named, '…and 2 more tracked file(s)']);
    assert.deepEqual(question(operation, [entry]).slice(1, 3), named);
    assert.doesNotMatch(question(operation, [entry]).join('\n'), /more tracked/);
  }
});
