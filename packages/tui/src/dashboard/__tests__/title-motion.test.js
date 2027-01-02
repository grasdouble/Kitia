import assert from 'node:assert/strict';
import test from 'node:test';

import { createTitleMotion } from '../title-motion.js';

// A title that moves, with a clock that only the test moves.
function title(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const motion = createTitleMotion();
  let colors = 0;
  motion.follow(() => (colors += 1));
  motion.wake();
  return {
    motion,
    // How many times the colors change meanwhile.
    during(time) {
      const before = colors;
      t.mock.timers.tick(time);
      return colors - before;
    },
  };
}

test('the title takes a new color every 60 ms and stops 5 seconds after the last activity', (t) => {
  const { motion, during } = title(t);
  assert.equal(during(4980), 83);
  motion.wake();
  assert.equal(during(4980), 83);
  during(20);
  assert.equal(during(60_000), 0);
  motion.wake();
  assert.equal(during(600), 10);
});

test('a dashboard that ends leaves no timer of the title', (t) => {
  const { motion, during } = title(t);
  motion.stop();
  assert.equal(during(60_000), 0);
});
