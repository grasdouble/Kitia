import assert from 'node:assert/strict';
import test from 'node:test';

import { reportCursorOnceShown } from '../shown.js';

function terminalAt(cursorX, cursorY) {
  const frames = [];
  const typed = [];
  let handler;
  const terminal = {
    buffer: { active: { cursorX, cursorY } },
    input: (...input) => typed.push(input),
    parser: { registerCsiHandler: (id, callback) => void (handler = { id, callback }) },
  };
  reportCursorOnceShown(terminal, (callback) => frames.push(callback));
  const paint = () => frames.splice(0).forEach((callback) => callback());
  return { terminal, typed, paint, ask: (...params) => handler.callback(params), id: () => handler.id };
}

test('the place of the cursor is only reported once the page has painted', () => {
  const { terminal, typed, paint, ask, id } = terminalAt(6, 43);
  assert.deepEqual(id(), { final: 'n' });
  assert.equal(ask(6), true);
  // The cursor goes back before the report is sent.
  Object.assign(terminal.buffer.active, { cursorX: 0, cursorY: 49 });
  paint();
  assert.deepEqual(typed, []);
  paint();
  assert.deepEqual(typed, [['\x1b[44;7R', false]]);
});

test('any other question about the terminal is left to it', () => {
  const { typed, paint, ask } = terminalAt(0, 0);
  assert.equal(ask(5), false);
  paint();
  paint();
  assert.deepEqual(typed, []);
});
