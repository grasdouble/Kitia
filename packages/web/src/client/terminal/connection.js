import { inputParts, leavesPasteOpen, pasteEnd, takeRequest } from './input.js';

async function* messages(body) {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = '';
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    const lines = (pending + part.value).split('\n');
    pending = lines.pop();
    yield* lines.map((line) => JSON.parse(line));
  }
}

// The server refuses with it what comes from a page that does not show the dashboard any more.
const replaced = 409;

// The link of the page to the dashboard of the server that printed `secret`. `onInputLost` is told when the server did
// not take something that was typed or pasted, while the page still shows the dashboard.
export function createConnection(secret, { fetcher = globalThis.fetch, onInputLost = () => {} } = {}) {
  let waiting = [];
  let viewer;
  let drawn = false;
  let sending = false;
  let over = false;
  let pasting = false;

  const post = (operation, body) =>
    fetcher(`/api/terminal/${operation}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  // The next request, with as many keys as it can hold.
  function next() {
    const [{ operation, body }] = waiting;
    if (operation !== 'input') return waiting.shift();
    const keys = takeRequest(body.keys);
    if (!body.keys.length) waiting.shift();
    return { operation, body: { keys } };
  }

  // What was typed after keys that are lost was meant for a screen that they did not bring. The end of the output tells
  // why, if the session is over.
  function refuse(operation, status) {
    const kept = waiting.filter((request) => request.operation !== 'input');
    const lost = operation === 'input' || kept.length < waiting.length;
    waiting = kept;
    if (!lost || over || status === replaced) return;
    // The dashboard would take the next keys for the rest of the paste.
    if (pasting) waiting.push({ operation: 'input', body: { keys: [pasteEnd] } });
    pasting = false;
    onInputLost();
  }

  function accept({ keys = [] }) {
    pasting = leavesPasteOpen(keys, pasting);
  }

  // One request at a time: two could arrive in the other order.
  async function send() {
    if (sending || !viewer) return;
    sending = true;
    while (waiting.length) {
      const { operation, body } = next();
      const { ok, status } = await post(operation, { viewer, ...body }).catch(() => ({ ok: false }));
      if (ok) accept(body);
      else refuse(operation, status);
    }
    sending = false;
  }

  // What still waits is sent together: every key, and only the last size.
  function queue(operation, body, merge) {
    const last = waiting.at(-1);
    if (last?.operation === operation) last.body = merge(last.body, body);
    else waiting.push({ operation, body });
    void send();
  }

  async function follow(size, show) {
    const response = await post('attach', size);
    if (!response.ok) return 'lost';
    viewer = response.headers.get('X-Kitia-Viewer');
    void send();
    for await (const { output, end } of messages(response.body)) {
      if (end) return end;
      // Waits until it is drawn, so that a page that is too slow lets the server skip frames.
      await show(output);
      drawn = true;
    }
    return 'lost';
  }

  return {
    // Shows the dashboard until the server ends it. Returns why it did, or `lost` when it did not say.
    attach: (size, show) =>
      follow(size, show)
        .catch(() => 'lost')
        .finally(() => (over = true)),
    // A key typed before the page shows the dashboard is not an answer to it, such as to a question left open. An empty
    // paste is nothing to send.
    type(key) {
      if (drawn && key)
        queue('input', { keys: inputParts(key) }, (first, last) => ({ keys: [...first.keys, ...last.keys] }));
    },
    resize: (size) => queue('resize', size, (_first, last) => last),
  };
}
