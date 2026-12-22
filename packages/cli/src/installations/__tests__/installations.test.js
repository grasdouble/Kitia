import assert from 'node:assert/strict';
import test from 'node:test';

import { runInstallationLifecycleCommand } from '../index.js';

const request = {
  operation: 'update',
  resource: { catalog: 'Team', kind: 'skill', id: 'formatter', sourceRepository: 'example/team', sourceRef: 'pin' },
  scope: 'project',
};

test('CLI reviews exact operation and requires consent before applying it', async () => {
  const calls = [];
  const review = { operation: 'update', paths: ['.agents/skills/formatter/SKILL.md'], sourceRef: 'pin' };
  const result = await runInstallationLifecycleCommand(request, {
    installations: {
      async review(value) {
        calls.push(['review', value]);
        return review;
      },
      async applyReview(value) {
        calls.push(['apply', value]);
        return { updated: review.paths };
      },
    },
    async confirm(value) {
      calls.push(['confirm', value]);
      return true;
    },
  });

  assert.deepEqual(result, { updated: review.paths });
  assert.deepEqual(
    calls.map(([type]) => type),
    ['review', 'confirm', 'apply'],
  );
  assert.equal(calls[1][1], review);
  assert.equal(calls[2][1], review);
});

test('CLI cancellation leaves a reviewed lifecycle operation unapplied', async () => {
  let applied = false;
  const result = await runInstallationLifecycleCommand(request, {
    installations: {
      async review() {
        return { operation: 'update' };
      },
      async applyReview() {
        applied = true;
      },
    },
    async confirm() {
      return false;
    },
  });

  assert.deepEqual(result, { cancelled: true });
  assert.equal(applied, false);
});
