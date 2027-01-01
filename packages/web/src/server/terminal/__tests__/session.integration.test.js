import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

import { startDashboardHttp } from '../../dashboard/http.js';
import { createTerminalRoute } from '../route.js';
import { createTerminalSession } from '../session.js';

const size = { columns: 160, rows: 50 };
const frame = (text) => `\x1b[2K\x1b[1A${text}\n`;

// A dashboard that records what it receives, and draws when the test asks.
function fakeDashboard() {
  const { promise, resolve, reject } = Promise.withResolvers();
  const keys = [];
  const sizes = [];
  const dashboard = { keys, sizes, starts: 0, leave: resolve, fail: reject };
  dashboard.run = ({ stdin, stdout, signal }) => {
    dashboard.starts += 1;
    dashboard.draw = (text) => stdout.write(text);
    sizes.push([stdout.columns, stdout.rows]);
    stdin.setRawMode(true).on('data', (data) => keys.push(data.toString()));
    stdout.on('resize', () => sizes.push([stdout.columns, stdout.rows]));
    signal.addEventListener('abort', () => resolve());
    stdout.write('\x1b[?1049h\x1b[?25l');
    stdout.write(frame('first'));
    return promise;
  };
  return dashboard;
}

async function serve(t) {
  const dashboard = fakeDashboard();
  const session = createTerminalSession(dashboard.run);
  const { server, url } = await startDashboardHttp({ clientRoot: '/', routes: [createTerminalRoute(session)] });
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const { origin, hash } = new URL(url);
  const headers = { origin, authorization: `Bearer ${hash.slice(1)}`, 'content-type': 'application/json' };
  const post = (operation, body, override) =>
    fetch(`${origin}/api/terminal/${operation}`, {
      method: 'POST',
      headers: { ...headers, ...override },
      body: JSON.stringify(body),
    });
  async function attach(dimensions = size) {
    const response = await post('attach', dimensions);
    assert.equal(response.status, 200);
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    const page = { viewer: response.headers.get('x-kitia-viewer'), output: '', close: () => reader.cancel() };
    let pending = '';
    page.ended = (async () => {
      for (let part = await reader.read(); !part.done; part = await reader.read()) {
        const lines = (pending + part.value).split('\n');
        pending = lines.pop();
        for (const line of lines.map(JSON.parse)) {
          page.output += line.output ?? '';
          if (line.end) return line.end;
        }
      }
    })().catch(() => 'lost');
    page.shows = async (text) => {
      const deadline = performance.now() + 2_000;
      while (!page.output.includes(text) && performance.now() < deadline) await delay(5);
      assert.ok(page.output.includes(text), `${JSON.stringify(text)} is not in ${JSON.stringify(page.output)}`);
    };
    return page;
  }
  return { dashboard, session, origin, headers, post, attach };
}

test('every request of the page needs the token, the host and the origin of the session', async (t) => {
  const { dashboard, origin, headers, post } = await serve(t);
  const bodies = { attach: size, input: { viewer: 'any', keys: ['q'] }, resize: { viewer: 'any', ...size } };
  for (const [operation, body] of Object.entries(bodies)) {
    assert.equal((await post(operation, body, { authorization: 'Bearer invalid' })).status, 401);
    assert.equal((await post(operation, body, { authorization: '' })).status, 401);
    assert.equal((await post(operation, body, { origin: 'https://other.invalid' })).status, 403);
    // `fetch` does not let a test leave the origin out or change the host.
    const raw = async (override, path = `/api/terminal/${operation}`) => {
      const { origin: _origin, ...rest } = headers;
      const request = httpRequest(origin, {
        path,
        method: 'POST',
        headers: { ...rest, ...override },
      });
      request.end(JSON.stringify(body));
      const [response] = await once(request, 'response');
      response.resume();
      return response.statusCode;
    };
    assert.equal(await raw({}), 403);
    assert.equal(await raw({ origin, host: 'other.invalid' }), 403);
    assert.equal(await raw({ origin, 'sec-fetch-site': 'cross-site' }), 403);
    // The path is checked as the server reads it.
    const hidden = `/shadow/../api/terminal/${operation}`;
    assert.equal(await raw({ origin, authorization: 'Bearer invalid' }, hidden), 401);
    const read = await fetch(`${origin}/api/terminal/${operation}`, { headers });
    assert.equal(read.status, 405);
  }
  assert.equal((await post('unknown', {})).status, 404);
  assert.equal(dashboard.starts, 0);
});

test('a page shows the dashboard at its size, types and resizes it', async (t) => {
  const { dashboard, post, attach } = await serve(t);
  const page = await attach();
  await page.shows('first');
  for (const keys of ['a', '\x1b[B', 'é🐈']) {
    assert.equal((await post('input', { viewer: page.viewer, keys: [keys] })).status, 204);
  }
  // Each key reaches the dashboard alone, also when several come together: `x` and Enter are not a text of two lines.
  assert.equal((await post('input', { viewer: page.viewer, keys: ['x', '\r'] })).status, 204);
  assert.deepEqual(dashboard.keys, ['a', '\x1b[B', 'é🐈', 'x', '\r']);
  // Escape then Y, typed quickly, is not Alt+Y, which would accept the question that Escape closes.
  assert.equal((await post('input', { viewer: page.viewer, keys: ['\x1b', 'y'] })).status, 204);
  assert.deepEqual(dashboard.keys.slice(-2), ['\x1b[27u', 'y']);
  assert.equal((await post('resize', { viewer: page.viewer, columns: 120, rows: 40 })).status, 204);
  assert.deepEqual(dashboard.sizes, [
    [160, 50],
    [120, 40],
  ]);
  // A frame drawn for another size leaves lines behind, so the next one starts from an empty screen.
  dashboard.draw(frame('narrow'));
  await page.shows(`\x1b[H\x1b[2J${frame('narrow')}`);
});

test('sizes and keys that a page cannot have are refused', async (t) => {
  const { dashboard, post, attach } = await serve(t);
  for (const columns of [0, -1, 1.5, 1001, '160', null, undefined])
    assert.equal((await post('attach', { ...size, columns })).status, 400);
  assert.equal(dashboard.starts, 0);
  const { viewer } = await attach();
  for (const keys of ['a', [], [''], ['a', 7], 7, undefined])
    assert.equal((await post('input', { viewer, keys })).status, 400);
  assert.equal((await post('resize', { viewer, columns: 160 })).status, 400);
  assert.deepEqual([dashboard.keys, dashboard.sizes.length], [[], 1]);
});

test('the dashboard survives its page, and the next one gets the modes and the current frame', async (t) => {
  const { dashboard, post, attach } = await serve(t);
  const first = await attach();
  await first.shows('first');
  await first.close();
  // The server learns of the lost page on its own, and the dashboard keeps drawing without one.
  await delay(50);
  dashboard.draw('\x1b[?1000h');
  dashboard.draw('\x1b[?2026h');
  dashboard.draw(frame('second'));
  const page = await attach();
  await page.shows('second');
  assert.equal(page.output, `\x1b[?2026l\x1b[?1049h\x1b[?25l\x1b[?1000h\x1b[H\x1b[2J${frame('second')}`);
  assert.equal(dashboard.starts, 1);
  assert.equal(dashboard.sizes.length, 1, 'the same size is not a resize');
  assert.equal((await post('input', { viewer: page.viewer, keys: ['x'] })).status, 204);
  assert.deepEqual(dashboard.keys, ['x']);
});

test('the latest page takes over, and the previous one is told and refused', async (t) => {
  const { dashboard, post, attach } = await serve(t);
  const first = await attach();
  await first.shows('first');
  const second = await attach({ columns: 200, rows: 60 });
  assert.equal(await first.ended, 'taken-over');
  assert.equal((await post('input', { viewer: first.viewer, keys: ['q'] })).status, 409);
  assert.equal((await post('resize', { viewer: first.viewer, ...size })).status, 409);
  assert.equal((await post('input', { viewer: second.viewer, keys: ['z'] })).status, 204);
  assert.deepEqual(dashboard.keys, ['z']);
  assert.deepEqual(dashboard.sizes.at(-1), [200, 60]);
  dashboard.draw(frame('after'));
  await second.shows('after');
  assert.doesNotMatch(first.output, /after/);
});

test('a page learns why the session ends, and the update goes to the host', async (t) => {
  const update = async () => 'entry';
  const failure = new Error('drawing failed');
  for (const [reason, act, outcome] of [
    ['closed', ({ dashboard }) => dashboard.leave(), undefined],
    ['updating', ({ dashboard }) => dashboard.leave(update), update],
    ['stopped', ({ session }) => session.stop(), undefined],
    ['failed', ({ dashboard }) => dashboard.fail(failure), failure],
  ]) {
    const running = await serve(t);
    const { session, attach, post } = running;
    const ended = session.ended.catch((error) => error);
    const page = await attach();
    act(running);
    assert.equal(await page.ended, reason);
    assert.equal(await ended, outcome);
    assert.equal((await post('attach', size)).status, 409);
    assert.equal((await post('input', { viewer: page.viewer, keys: ['q'] })).status, 409);
  }
});

test('a session without a page ends when the server is stopped', async (t) => {
  const { session, dashboard, attach } = await serve(t);
  const page = await attach();
  await page.close();
  await delay(50);
  session.stop();
  assert.equal(await session.ended, undefined);
  const unopened = createTerminalSession(dashboard.run);
  unopened.stop();
  assert.equal(await unopened.ended, undefined);
  assert.equal(dashboard.starts, 1);
});

test('a page that stops reading costs a bounded amount of memory, then shows the current screen', async (t) => {
  const { dashboard, origin, headers, session } = await serve(t);
  // The size of what waits is only visible from the server.
  let response;
  const { attach } = session;
  session.attach = (dimensions, target) => {
    response = target;
    return attach(dimensions, target);
  };
  const request = httpRequest(`${origin}/api/terminal/attach`, { method: 'POST', headers });
  request.end(JSON.stringify(size));
  const [incoming] = await once(request, 'response');
  incoming.pause();
  const large = 'x'.repeat(50_000);
  let waiting = 0;
  for (let count = 0; count < 400; count += 1) {
    dashboard.draw(frame(`${count} ${large}`));
    if (count % 20 === 0) await delay(1);
    waiting = Math.max(waiting, response.writableLength);
  }
  dashboard.draw(frame('latest'));
  assert.ok(waiting < 1024 * 1024, `${waiting} bytes are waiting`);
  let received = '';
  incoming
    .setEncoding('utf8')
    .on('data', (text) => (received += text))
    .resume();
  const deadline = performance.now() + 3_000;
  while (!received.endsWith('latest\\n"}\n') && performance.now() < deadline) await delay(10);
  const last = JSON.parse(received.trimEnd().split('\n').at(-1)).output;
  assert.ok(last.endsWith(`\x1b[H\x1b[2J${frame('latest')}`), last.slice(0, 200));
  assert.ok(received.length < 400 * large.length);
  request.destroy();
});
