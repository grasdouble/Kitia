import { PassThrough, Writable } from 'node:stream';

import { Box, render } from 'ink';
import { createElement as h } from 'react';

import { createTerminalPointer, PointerProvider } from '../dashboard/pointer.js';
import { Frame } from '../dashboard/primitives.js';
import { createShownFrames, ShownFrames } from '../dashboard/shown-frames.js';
import { cursorReports } from './cursor-reports.js';

const sink = (write) => new Writable({ write: (chunk, _encoding, done) => done(void write(chunk.toString())) });

// Draws a page alone, in a terminal, with the mouse and the questions of the dashboard. `page` gives its element, again
// at each `rerender`.
export function openPage(t, page) {
  const stdin = Object.assign(new PassThrough(), { isTTY: true, setRawMode: () => {} });
  const chunks = [];
  const stdout = sink((text) => {
    chunks.push(text);
    for (const report of cursorReports(text)) stdin.write(report);
  });
  Object.assign(stdout, { columns: 160, rows: 50, isTTY: true });
  const root = { current: null };
  const pointer = createTerminalPointer(stdin, stdout, root, (column) => frames.reported(column));
  const frames = createShownFrames({ write: (text) => stdout.write(text), received: pointer.received });
  const tree = () =>
    h(
      PointerProvider,
      { value: pointer.regions },
      h(ShownFrames, { value: frames }, h(Box, { ref: root, flexDirection: 'column' }, h(Frame, {}, page()))),
    );
  const instance = render(tree(), {
    stdin: pointer.input,
    stdout,
    stderr: sink(() => {}),
    interactive: true,
    patchConsole: false,
    exitOnCtrlC: false,
    onRender: frames.drawn,
  });
  t.after(() => {
    instance.unmount();
    frames.close();
    pointer.close();
  });
  return { stdin, stdout, chunks, unanswered: 0, rerender: () => instance.rerender(tree()) };
}
