import assert from 'node:assert/strict';
import test from 'node:test';

import * as onboarding from '../index.js';

function prepare(ports) {
  assert.equal(typeof onboarding.prepareFirstRunGuide, 'function', 'application exports the first-run guide decision');
  return onboarding.prepareFirstRunGuide({ onboarding: ports });
}

test('first launch marks the guide before presenting it', async () => {
  const calls = [];
  const showGuide = await prepare({
    async hasSeenOnboarding() {
      calls.push('read');
      return false;
    },
    async markOnboardingComplete() {
      calls.push('mark');
    },
  });

  assert.equal(showGuide, true);
  assert.deepEqual(calls, ['read', 'mark']);
});

test('subsequent launch does not re-mark the guide and propagates marker errors', async () => {
  let marks = 0;
  assert.equal(
    await prepare({
      async hasSeenOnboarding() {
        return true;
      },
      async markOnboardingComplete() {
        marks++;
      },
    }),
    false,
  );
  assert.equal(marks, 0);

  const readFailure = new Error('marker read failed');
  await assert.rejects(
    prepare({ hasSeenOnboarding: async () => Promise.reject(readFailure) }),
    (error) => error === readFailure,
  );
  const writeFailure = new Error('marker write failed');
  await assert.rejects(
    prepare({ hasSeenOnboarding: async () => false, markOnboardingComplete: async () => Promise.reject(writeFailure) }),
    (error) => error === writeFailure,
  );
});
