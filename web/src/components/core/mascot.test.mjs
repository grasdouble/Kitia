import assert from 'node:assert/strict';
import { test } from 'node:test';

import { scheduleMascot } from './mascot.ts';

test('the mascot sits, moves for a moment, and stops on request', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  // The shortest waits, and the first activity.
  t.mock.method(Math, 'random', () => 0);
  const shown = [];
  const stop = scheduleMascot((drawing) => shown.push(drawing));
  t.mock.timers.tick(9_999);
  assert.deepEqual(shown, ['idle']);
  t.mock.timers.tick(1);
  t.mock.timers.tick(600);
  assert.deepEqual(shown, ['idle', 'lick-0', 'lick-1', 'lick-0']);
  t.mock.timers.tick(1_400);
  assert.equal(shown.at(-1), 'idle');
  stop();
  const count = shown.length;
  t.mock.timers.tick(60_000);
  assert.equal(shown.length, count);
});
