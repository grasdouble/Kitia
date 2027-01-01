import assert from 'node:assert/strict';
import test from 'node:test';

import { scheduleMascot } from '../mascot.js';

// The dashboard also runs in a browser, where a timer is a number.
test('the cat moves and rests on a host whose timers are numbers', (t) => {
  const timers = [];
  const add = (act) => timers.push(act);
  t.mock.method(globalThis, 'setTimeout', add);
  t.mock.method(globalThis, 'setInterval', add);
  t.mock.method(globalThis, 'clearTimeout', () => {});
  t.mock.method(globalThis, 'clearInterval', () => {});
  t.mock.method(Math, 'random', () => 0);
  const shown = [];
  const stop = scheduleMascot((pose) => shown.push(pose[2].trim()));
  timers.shift()();
  const [turn, rest] = timers.splice(0);
  turn();
  rest();
  stop();
  assert.deepEqual(shown, ['/: v( )   )', '/: -( )   )', '/:>^<:\\    )']);
});
