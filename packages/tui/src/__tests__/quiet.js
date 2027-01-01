import { setTimeout as delay } from 'node:timers/promises';

// Ink draws up to 34 ms after a change, and starts that wait again when something else changes meanwhile.
const drawing = 70;
const step = 20;
const redrawn = 3;
const limit = 10_000;

// The `titleInterval` of a dashboard whose title does not move: the longest one that a timer takes. The whole page is
// drawn again for each color of the title. That can take all the time of a slow machine, and without colors nothing that
// `quiet` could count is then written.
export const stillTitle = 2 ** 31 - 1;

// Waits until what was asked for is drawn: this process was idle long enough to draw it, or it has drawn several times
// since. On a busy machine, or under coverage, the work itself can use up a fixed wait, and two animated dashboards may
// leave no idle time at all. A process that the machine does not run is idle too, with its timers late: they get as many
// turns as the drawing needs. `drawings` counts what is drawn, when the caller can tell.
export async function quiet(drawings = () => 0) {
  const start = performance.now();
  const before = performance.eventLoopUtilization();
  const first = drawings();
  for (let waited = step; performance.now() - start < limit; waited += step) {
    await delay(step);
    const idle = waited >= drawing && performance.eventLoopUtilization(before).idle >= drawing;
    if (idle || drawings() - first >= redrawn) return;
  }
  throw new Error(`Nothing was settled in ${limit} ms: the process is busy and does not draw.`);
}
