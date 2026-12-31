import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { setImmediate as turn } from 'node:timers/promises';

import { createTerminalPointer } from '../pointer.js';

const start = '\x1b[200~';
const end = '\x1b[201~';
// How long the rest of a paste is waited for, then how long it is still discarded.
const patience = 5000;

// What reaches the dashboard, with a clock that only the test moves.
function decoder(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const stdin = Object.assign(new PassThrough(), { setRawMode() {} });
  const stdout = Object.assign(new PassThrough(), { columns: 140, rows: 50 });
  let read = [];
  const pointer = createTerminalPointer(stdin, stdout, { current: null }, (column) => read.push(column));
  t.after(() => pointer.close());
  pointer.input.on('data', (chunk) => read.push(String(chunk)));
  const settle = async () => {
    for (let count = 0; count < 20; count += 1) await turn();
  };
  return {
    async write(...chunks) {
      for (const chunk of chunks) {
        stdin.write(chunk);
        await settle();
      }
    },
    async pass(time) {
      t.mock.timers.tick(time);
      await settle();
    },
    // Takes what was read since the last time.
    read: () => {
      const taken = read;
      read = [];
      return taken;
    },
  };
}

test('a paste is read whole, wherever its marks and its text are cut', async (t) => {
  const { write, read, pass } = decoder(t);
  const whole = `${start}one${end}`;
  for (let cut = 2; cut < whole.length; cut += 1) {
    await write(whole.slice(0, cut), whole.slice(cut), 'k');
    assert.deepEqual(read(), [whole, 'k'], `cut at ${cut}`);
  }
  await write(
    ...whole
      .slice(2)
      .split('')
      .reduce((parts, letter) => [...parts, letter], [whole.slice(0, 2)]),
  );
  assert.deepEqual(read(), [whole]);
  await pass(3 * patience);
  assert.deepEqual(read(), []);
});

for (const answer of ['y', '\r', ' ']) {
  test(`a late rest that is only ${JSON.stringify(answer)} is not a key`, async (t) => {
    const { write, read, pass } = decoder(t);
    await write(`${start}text`);
    await pass(patience);
    await write(`${answer}${end}`);
    assert.deepEqual(read(), []);
    // What follows the end mark is typed.
    await write(answer);
    assert.deepEqual(read(), [answer]);
  });

  test(`a late ${JSON.stringify(answer)} without an end mark is not a key, and a pause gives the keys back`, async (t) => {
    const { write, read, pass } = decoder(t);
    await write(`${start}text`);
    await pass(patience);
    await pass(patience - 1);
    await write(answer);
    // The rest can still come in more parts: the pause counts from the last one.
    await pass(patience - 1);
    await write(answer);
    assert.deepEqual(read(), []);
    await pass(patience);
    await pass(patience);
    await write(answer);
    assert.deepEqual(read(), [answer]);
  });
}

test('an end mark that is cut by the pause still ends the paste', async (t) => {
  for (let cut = 1; cut < end.length; cut += 1) {
    const { write, read, pass } = decoder(t);
    await write(`${start}text${end.slice(0, cut)}`);
    await pass(patience);
    await write(end.slice(cut), 'y');
    assert.deepEqual(read(), ['y'], `cut at ${cut}`);
    t.mock.timers.reset();
  }
});

test('a paste after one that lost its end is read whole', async (t) => {
  const { write, read, pass } = decoder(t);
  const second = `${start}second${end}`;
  // At once, while the rest is waited for, and once the keys are back.
  await write(`${start}first`, second, 'k');
  assert.deepEqual(read(), [second, 'k']);
  await write(`${start}first`);
  await pass(patience);
  await write('late', second.slice(0, 3), second.slice(3), 'k');
  assert.deepEqual(read(), [second, 'k']);
  await write(`${start}first`);
  await pass(patience);
  await pass(patience);
  await write(second, 'k');
  assert.deepEqual(read(), [second, 'k']);
});

test('Escape and Ctrl+C act at once, during a paste and while its rest is discarded', async (t) => {
  const { write, read, pass } = decoder(t);
  for (const late of [false, true])
    for (const key of ['\x1b', '\x1b[27u', '\x03']) {
      await write(`${start}text`);
      if (late) await pass(patience);
      await write(key);
      // As for any Escape: it can be the start of a sequence for a moment.
      if (key === '\x1b') await pass(25);
      await write('k');
      assert.deepEqual(read(), [key, 'k'], `${JSON.stringify(key)} ${late}`);
    }
});

const report = '\x1b[44;7R';

test('a report of the cursor is no key, wherever it is cut, and keeps its place among the keys', async (t) => {
  const { write, read, pass } = decoder(t);
  await write(`a${report}b${report}${report}\x1b[C`);
  assert.deepEqual(read(), ['a', 7, 'b', 7, 7, '\x1b[C']);
  for (let cut = 1; cut < report.length; cut += 1) {
    await write(`a${report.slice(0, cut)}`, `${report.slice(cut)}b`);
    assert.deepEqual(read(), ['a', 7, 'b'], `cut at ${cut}`);
  }
  // Escape is not the start of the report that follows it.
  await write(`\x1b${report}`);
  assert.deepEqual(read(), ['\x1b', 7]);
  // The rest never comes.
  await write('\x1b[44;');
  await pass(patience);
  await write('b');
  assert.deepEqual(read(), ['b']);
});

test('F3 with a modifier, End and the other keys that look like a report are still keys', async (t) => {
  const { write, read } = decoder(t);
  const keys = ['\x1b[1;2R', '\x1b[1;5R', '\x1b[4~', '\x1b[44;5u', '\x1b[3;5~', '\x1b[24;2~'];
  await write(...keys);
  assert.deepEqual(read(), keys);
});

test('a report that comes during a paste is told, and does not keep the paste open', async (t) => {
  const { write, read, pass } = decoder(t);
  await write(`${start}one${report}two${end}`);
  assert.deepEqual(read(), [7, `${start}onetwo${end}`]);
  await write(`${start}lost`);
  for (let count = 0; count < 10; count += 1) {
    await pass(patience / 5);
    await write(report);
  }
  assert.deepEqual(read(), Array(10).fill(7));
  // The end of the paste did not come in time.
  await pass(patience / 5);
  await write('y');
  assert.deepEqual(read(), ['y']);
});
