import { PassThrough } from 'node:stream';

import { createScreen } from './screen.js';
import { createViewer } from './viewer.js';

const escape = '\x1b';
// The same key in the kitty keyboard protocol. Alone, the first byte could start the sequence of another key, so a
// terminal application takes it for Alt when the next key follows at once.
const wholeEscape = '\x1b[27u';

function createKeyboard() {
  const stdin = new PassThrough();
  return Object.assign(stdin, { isTTY: true, setRawMode: () => stdin });
}

// The dashboard of one `kitia web`, and the page that shows it. `run` draws a dashboard on the streams it receives, and
// returns the update the user asked for, if any. It starts with the first page, whose size it needs, and keeps running
// without a page. `ended` settles as `run` does, once the page knows why.
export function createTerminalSession(run) {
  const controller = new AbortController();
  const { promise: ended, resolve, reject } = Promise.withResolvers();
  let dashboard;
  let viewer;
  let over = false;

  async function leave(reason) {
    over = true;
    await viewer?.end(reason);
  }

  async function follow(running) {
    try {
      const update = await running;
      const left = controller.signal.aborted ? 'stopped' : 'closed';
      await leave(update ? 'updating' : left);
      resolve(update);
    } catch (error) {
      await leave('failed');
      reject(error);
    }
  }

  function start(size) {
    const stdin = createKeyboard();
    const screen = createScreen(size, (output) => viewer?.show(output));
    dashboard = { stdin, screen };
    void follow(run({ stdin, stdout: screen.stdout, signal: controller.signal }));
  }

  function resume(size) {
    viewer.show(dashboard.screen.repaint());
    dashboard.screen.resize(size);
  }

  const shows = (id) => !over && viewer?.id === id;
  return {
    ended,
    // Gives the dashboard to the page behind `response`, and takes it from the previous one.
    attach(size, response) {
      if (over) return false;
      void viewer?.end('taken-over');
      const current = createViewer(response, () => dashboard.screen.repaint());
      viewer = current;
      response.once('close', () => {
        if (viewer === current) viewer = undefined;
      });
      if (dashboard) resume(size);
      else start(size);
      return true;
    },
    // False when the page that sends this does not show the dashboard any more.
    type(id, keys) {
      if (!shows(id)) return false;
      // One by one: together, a letter and Enter are a text with a line break.
      for (const key of keys) dashboard.stdin.write(key === escape ? wholeEscape : key);
      return true;
    },
    resize(id, size) {
      if (!shows(id)) return false;
      dashboard.screen.resize(size);
      return true;
    },
    stop() {
      controller.abort();
      if (dashboard) return;
      over = true;
      resolve();
    },
  };
}
