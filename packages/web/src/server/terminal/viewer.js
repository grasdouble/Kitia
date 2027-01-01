import { randomUUID } from 'node:crypto';

// Output that a page has not read yet, in bytes, before the server stops adding to it.
const backlog = 256 * 1024;
// How long a page can take to read the end of the session, in milliseconds.
const farewell = 1000;

// A page that shows the dashboard, through the response it reads. A page that is too slow misses frames, and gets the
// current screen from `repaint` once it has caught up.
export function createViewer(response, repaint) {
  const id = randomUUID();
  let behind = false;
  const send = (message) => response.write(`${JSON.stringify(message)}\n`);
  response.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'X-Kitia-Viewer': id });
  response.flushHeaders();
  response.on('drain', () => {
    if (!behind) return;
    behind = false;
    send({ output: repaint() });
  });
  return {
    id,
    show(output) {
      behind ||= response.writableLength > backlog;
      if (!behind) send({ output });
    },
    // Resolves when the page has been told why it stops showing the dashboard, or is not listening.
    end(reason) {
      return new Promise((resolve) => {
        response.once('close', resolve);
        setTimeout(resolve, farewell).unref();
        response.end(`${JSON.stringify({ end: reason })}\n`, resolve);
      });
    },
  };
}
