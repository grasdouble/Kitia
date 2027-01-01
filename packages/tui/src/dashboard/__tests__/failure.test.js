import assert from 'node:assert/strict';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';

import { render } from 'ink';
import { createElement } from 'react';

import { quiet } from '../../__tests__/quiet.js';
import { FailureDialog } from '../failure.js';

async function open(t, props) {
  const stdin = Object.assign(new PassThrough(), { isTTY: true, setRawMode() {} });
  const chunks = [];
  const stdout = new Writable({
    write(chunk, _encoding, done) {
      chunks.push(chunk.toString());
      done();
    },
  });
  Object.assign(stdout, { columns: 140, rows: 50, isTTY: true });
  const instance = render(createElement(FailureDialog, { title: 'INSTALL FAILED', ...props }), {
    stdin,
    stdout,
    interactive: true,
    patchConsole: false,
    exitOnCtrlC: false,
  });
  t.after(() => instance.unmount());
  // Until nothing more is drawn: the dialog counts its pages once it is measured.
  const settled = async () => {
    let drawn;
    while (drawn !== chunks.length) {
      drawn = chunks.length;
      await quiet();
    }
  };
  await settled();
  return {
    frame: () => chunks.findLast((chunk) => chunk.includes('INSTALL FAILED')).replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, ''),
    async press(input) {
      stdin.write(input);
      await settled();
    },
  };
}

test('a long failure is read on numbered pages, and Space closes it', async (t) => {
  let closed = 0;
  const details = Array.from({ length: 100 }, (_value, index) => `finding ${index + 1}`);
  const { frame, press } = await open(t, { message: 'Blocked.', details, onClose: () => (closed += 1) });
  assert.match(frame(), /AUDIT REPORT[\s\S]*finding 1 [\s\S]*Page 1\/3 [\s\S]*PgUp\/PgDn · Esc/);
  assert.doesNotMatch(frame(), /SHORTCUTS/);
  for (let page = 0; page < 5; page += 1) await press('\x1b[6~');
  assert.match(frame(), /finding 100 [\s\S]*Page 3\/3/);
  await press('\x1b[5~');
  assert.match(frame(), /Page 2\/3/);
  assert.equal(closed, 0);
  await press(' ');
  assert.equal(closed, 1);
});

test('a short failure has the keys under it instead of pages', async (t) => {
  const { frame } = await open(t, { message: '', onClose() {} });
  assert.match(frame(), /No error details were provided\.[\s\S]*SHORTCUTS[\s\S]*ENTER \/ ESC CLOSE/);
  assert.doesNotMatch(frame(), /Page |AUDIT REPORT/);
});
