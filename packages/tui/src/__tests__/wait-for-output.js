import assert from 'node:assert/strict';
import { setTimeout } from 'node:timers/promises';

export async function waitForOutput(ui, pattern) {
  const deadline = performance.now() + 10_000;
  let output = ui.output();
  while (!pattern.test(output) && performance.now() < deadline) {
    await setTimeout(10);
    output = ui.output();
  }
  assert.match(output, pattern);
  return output;
}
