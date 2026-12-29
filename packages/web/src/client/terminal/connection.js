async function* messages(body) {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = '';
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    const lines = (pending + part.value).split('\n');
    pending = lines.pop();
    yield* lines.map((line) => JSON.parse(line));
  }
}

// The link of the page to the dashboard of the server that printed `secret`.
export function createConnection(secret, fetcher = globalThis.fetch) {
  let waiting = [];
  let viewer;
  let drawn = false;
  let sending = false;

  const post = (operation, body) =>
    fetcher(`/api/terminal/${operation}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  // One request at a time: two could arrive in the other order.
  async function send() {
    if (sending || !viewer) return;
    sending = true;
    while (waiting.length) {
      const { operation, body } = waiting.shift();
      const accepted = await post(operation, { viewer, ...body }).then(
        ({ ok }) => ok,
        () => false,
      );
      // The end of the output tells why, if the session is over. Otherwise, what was typed after keys that are lost was
      // meant for a screen that they did not bring.
      if (!accepted) waiting = waiting.filter((request) => request.operation !== 'input');
    }
    sending = false;
  }

  // What still waits is sent as one request: every key, and only the last size.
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
    attach: (size, show) => follow(size, show).catch(() => 'lost'),
    // A key typed before the page shows the dashboard is not an answer to it, such as to a question left open. An empty
    // paste is nothing to send.
    type(key) {
      if (drawn && key) queue('input', { keys: [key] }, (first, next) => ({ keys: [...first.keys, ...next.keys] }));
    },
    resize: (size) => queue('resize', size, (_first, next) => next),
  };
}
