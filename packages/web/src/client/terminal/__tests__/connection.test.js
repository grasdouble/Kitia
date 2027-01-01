import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as turn } from 'node:timers/promises';

import { createConnection } from '../connection.js';

// A server whose answers the test releases one by one.
function fakeServer() {
  const requests = [];
  let output;
  const fetcher = (url, { method, headers, body }) => {
    const { promise, resolve, reject } = Promise.withResolvers();
    const operation = url.replace('/api/terminal/', '');
    requests.push({ operation, method, headers, body: JSON.parse(body), resolve, reject });
    return promise;
  };
  const accept = () => {
    const { readable, writable } = new TransformStream();
    output = writable.getWriter();
    requests[0].resolve(new Response(readable, { headers: { 'X-Kitia-Viewer': 'page' } }));
  };
  const write = (text) => output.write(new TextEncoder().encode(text));
  return { requests, fetcher, accept, write, close: () => output.close(), lose: () => output.abort(new Error('lost')) };
}

const size = { columns: 160, rows: 50 };
const settle = async () => {
  for (let count = 0; count < 5; count += 1) await turn();
};

const sent = (server) => server.requests.map(({ operation, body }) => [operation, body]);
const output = `${JSON.stringify({ output: 'screen' })}\n`;

async function drawn(server, onInputLost) {
  const connection = createConnection('secret', { fetcher: server.fetcher, onInputLost });
  void connection.attach(size, async () => {});
  server.accept();
  void server.write(output);
  await settle();
  return connection;
}

test('keys and sizes leave one request at a time, in order, and each key stays apart', async () => {
  const server = fakeServer();
  const connection = await drawn(server);
  connection.type('c');
  connection.resize({ columns: 150, rows: 55 });
  connection.resize({ columns: 140, rows: 50 });
  connection.type('d');
  connection.type('\r');
  await settle();
  assert.equal(server.requests.length, 2, 'the first key has no answer yet');
  for (const index of [1, 2, 3]) {
    server.requests[index]?.resolve(new Response(null, { status: 204 }));
    await settle();
  }
  assert.deepEqual(sent(server).slice(1), [
    ['input', { viewer: 'page', keys: ['c'] }],
    ['resize', { viewer: 'page', columns: 140, rows: 50 }],
    // Together, they would be one text that ends with a line break, and not the key Enter.
    ['input', { viewer: 'page', keys: ['d', '\r'] }],
  ]);
  for (const { method, headers } of server.requests) {
    assert.deepEqual([method, headers.Authorization], ['POST', 'Bearer secret']);
  }
});

test('a key typed before the page shows the dashboard is not an answer to it', async () => {
  const server = fakeServer();
  const connection = createConnection('secret', { fetcher: server.fetcher });
  let draw;
  void connection.attach(size, () => new Promise((resolve) => (draw = resolve)));
  connection.type('y');
  connection.resize({ columns: 150, rows: 55 });
  server.accept();
  await settle();
  connection.type('y');
  void server.write(output);
  await settle();
  connection.type('y');
  draw();
  await settle();
  server.requests[1].resolve(new Response(null, { status: 204 }));
  connection.type('n');
  await settle();
  assert.deepEqual(sent(server).slice(1), [
    ['resize', { viewer: 'page', columns: 150, rows: 55 }],
    ['input', { viewer: 'page', keys: ['n'] }],
  ]);
});

test('keys that are lost take the ones typed after them away, but not the size nor the next ones', async () => {
  const lost = {
    unreachable: ({ reject }) => reject(new Error('offline')),
    refused: ({ resolve }) => resolve(new Response('{}', { status: 400 })),
  };
  for (const [name, lose] of Object.entries(lost)) {
    const server = fakeServer();
    const connection = await drawn(server);
    connection.type('\x1b[B');
    connection.type('\r');
    connection.resize({ columns: 150, rows: 55 });
    connection.type('y');
    lose(server.requests[1]);
    await settle();
    server.requests[2]?.resolve(new Response(null, { status: 204 }));
    await settle();
    connection.type('x');
    await settle();
    assert.deepEqual(
      sent(server).slice(2),
      [
        ['resize', { viewer: 'page', columns: 150, rows: 55 }],
        ['input', { viewer: 'page', keys: ['x'] }],
      ],
      name,
    );
  }
});

test('nothing is sent for an empty paste', async () => {
  const server = fakeServer();
  const connection = await drawn(server);
  connection.type('');
  await settle();
  assert.equal(server.requests.length, 1);
});

test('output is drawn in order, one piece after the other, wherever the network cuts it', async () => {
  const server = fakeServer();
  const drawn = [];
  const releases = [];
  const ended = createConnection('secret', { fetcher: server.fetcher }).attach(size, (output) => {
    drawn.push(output);
    return new Promise((resolve) => releases.push(resolve));
  });
  server.accept();
  const lines = `${JSON.stringify({ output: 'one\n🐈' })}\n${JSON.stringify({ output: 'two' })}\n{"end":"closed"}\n`;
  void server.write(lines.slice(0, 9));
  await settle();
  assert.deepEqual(drawn, []);
  void server.write(lines.slice(9));
  await settle();
  assert.deepEqual(drawn, ['one\n🐈']);
  releases[0]();
  await settle();
  assert.deepEqual(drawn, ['one\n🐈', 'two']);
  releases[1]();
  assert.equal(await ended, 'closed');
});

test('a page whose output stops without a reason has lost its connection', async () => {
  const outcomes = {
    refused: (server) => server.requests[0].resolve(new Response('{}', { status: 401 })),
    unreachable: (server) => server.requests[0].reject(new TypeError('Failed to fetch')),
    closed: async (server) => {
      server.accept();
      await server.close();
    },
    broken: async (server) => {
      server.accept();
      await server.lose();
    },
  };
  for (const [name, act] of Object.entries(outcomes)) {
    const server = fakeServer();
    const ended = createConnection('secret', { fetcher: server.fetcher }).attach(size, async () => {});
    await act(server);
    assert.equal(await ended, 'lost', name);
  }
});

const requestLimit = 1024 * 1024;
const inputs = (server) => server.requests.slice(1);

async function answerAll(server) {
  for (let index = 1; index < server.requests.length; index += 1) {
    server.requests[index].resolve(new Response(null, { status: 204 }));
    await settle();
  }
}

test('a large paste is sent whole and in order, in requests that the server accepts', async () => {
  const pastes = {
    // As many bytes as a character can take in a request.
    controls: '\x01'.repeat(3 * requestLimit),
    // Two code units each, from an odd position.
    emojis: `a${'🐈'.repeat(requestLimit)}`,
    lines: 'line\r\n'.repeat(requestLimit / 4),
  };
  for (const [name, paste] of Object.entries(pastes)) {
    const server = fakeServer();
    const connection = await drawn(server);
    connection.type(paste);
    connection.type('\r');
    await settle();
    assert.equal(server.requests.length, 2, 'one request at a time');
    await answerAll(server);
    const keys = inputs(server).flatMap(({ body }) => body.keys);
    assert.equal(keys.at(-1), '\r', name);
    const parts = keys.slice(0, -1);
    assert.ok(parts.length > 1, name);
    assert.equal(parts.join('') === paste, true, name);
    for (const part of parts) {
      // A short part could be read as a key.
      assert.ok(part.length > 1000, name);
      assert.ok(part.isWellFormed(), name);
      assert.doesNotMatch(part, /^\n/, name);
    }
    for (const { body } of inputs(server)) {
      assert.ok(Buffer.byteLength(JSON.stringify(body)) <= requestLimit, name);
    }
  }
});

test('no part of a large paste starts inside an escape sequence', async () => {
  const sequences = ['\x1b[200~', '\x1b[201~', '\x1b[1;3C', '\x1bOP', '\x1b\x1b[A', '\x1bx'];
  const paste = `\x1b[200~${sequences.join('').repeat(60_000)}\x1b[201~`;
  const server = fakeServer();
  const connection = await drawn(server);
  connection.type(paste);
  await settle();
  await answerAll(server);
  const parts = inputs(server).flatMap(({ body }) => body.keys);
  assert.ok(parts.length > 1);
  assert.equal(parts.join('') === paste, true);
  const whole = /^(?:\x1b\[20[01]~|\x1b\[1;3C|\x1bOP|\x1b\x1b\[A|\x1bx)+$/;
  for (const part of parts) assert.match(part.slice(0, 200), /^\x1b/);
  for (const part of parts) assert.ok(whole.test(part));
});

test('a paste that loses a part is ended, so that the next keys are keys again', async () => {
  const server = fakeServer();
  let lost = 0;
  const connection = await drawn(server, () => (lost += 1));
  connection.type(`\x1b[200~${'x'.repeat(3 * requestLimit)}\x1b[201~`);
  await settle();
  server.requests[1].resolve(new Response(null, { status: 204 }));
  await settle();
  server.requests[2].resolve(new Response('{}', { status: 400 }));
  await settle();
  assert.equal(lost, 1);
  assert.deepEqual(server.requests[3]?.body.keys, ['\x1b[201~']);
  // Told once, also when nothing goes through any more.
  server.requests[3].reject(new Error('offline'));
  await settle();
  assert.equal(server.requests.length, 4);
  connection.type('y');
  await settle();
  assert.deepEqual(server.requests[4].body.keys, ['y']);
});

test('input that is refused is told, unless the end of the session already tells why', async () => {
  const outcomes = {
    refused: [({ resolve }) => resolve(new Response('{}', { status: 400 })), 1],
    unreachable: [({ reject }) => reject(new Error('offline')), 1],
    'another page': [({ resolve }) => resolve(new Response('{}', { status: 409 })), 0],
  };
  for (const [name, [answer, told]] of Object.entries(outcomes)) {
    const server = fakeServer();
    let lost = 0;
    const connection = await drawn(server, () => (lost += 1));
    connection.type('x'.repeat(3 * requestLimit));
    await settle();
    answer(server.requests[1]);
    await settle();
    // What was left of the paste goes with it.
    assert.equal(server.requests.length, 2, name);
    assert.equal(lost, told, name);
  }

  const server = fakeServer();
  let lost = 0;
  const connection = await drawn(server, () => (lost += 1));
  connection.type('x');
  await settle();
  void server.write('{"end":"closed"}\n');
  await settle();
  server.requests[1].reject(new Error('closed'));
  await settle();
  assert.equal(lost, 0);
});
