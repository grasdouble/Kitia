import { Writable } from 'node:stream';

const synchronizedUpdate = '2026';
const privateModes = /\x1b\[\?(\d+)([hl])/g;
const endUpdate = `\x1b[?${synchronizedUpdate}l`;
const clear = '\x1b[H\x1b[2J';

// The terminal of the dashboard: a stream that Ink draws on. `show` receives what is written. Ink writes each frame
// whole and in one piece, so the last one and the modes set around it are all that a page needs to show the screen.
export function createScreen({ columns, rows }, show) {
  const modes = new Map();
  let frame = '';
  let resized = false;

  function draw(text) {
    frame = text;
    // Ink erases the previous frame line by line, which misses some where another size has wrapped them.
    show(resized ? clear + text : text);
    resized = false;
  }

  function control(text) {
    for (const [, mode, state] of text.matchAll(privateModes)) if (mode !== synchronizedUpdate) modes.set(mode, state);
    show(text);
  }

  const stdout = new Writable({
    decodeStrings: false,
    write(chunk, _encoding, done) {
      const text = String(chunk);
      if (text.includes('\n')) draw(text);
      else control(text);
      done();
    },
  });
  Object.assign(stdout, { isTTY: true, columns, rows });

  return {
    stdout,
    // What brings any terminal, whatever it shows, to the current screen.
    repaint() {
      const settings = Array.from(modes, ([mode, state]) => `\x1b[?${mode}${state}`);
      return [endUpdate, ...settings, clear, frame].join('');
    },
    resize(size) {
      if (size.columns === stdout.columns && size.rows === stdout.rows) return;
      resized = true;
      Object.assign(stdout, size);
      stdout.emit('resize');
    },
  };
}
