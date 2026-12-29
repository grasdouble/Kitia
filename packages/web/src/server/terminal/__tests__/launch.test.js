import assert from 'node:assert/strict';
import test from 'node:test';

import { runLocalWeb } from '../launch.js';

async function start(runSession) {
  let printed = '';
  const { promise: opened, resolve } = Promise.withResolvers();
  const stdout = {
    write(text) {
      printed += text;
      const match = /^Kitia web: (\S+)$/m.exec(printed);
      if (match) resolve(new URL(match[1]));
    },
  };
  const outcome = runLocalWeb({ clientRoot: '/', openBrowser: false, runSession, stdout });
  const url = await opened;
  const attached = fetch(new URL('/api/terminal/attach', url), {
    method: 'POST',
    headers: { origin: url.origin, authorization: `Bearer ${url.hash.slice(1)}` },
    body: JSON.stringify({ columns: 160, rows: 50 }),
  });
  return { outcome, url, page: attached.then((response) => response.text()), printed: () => printed };
}

const signals = () => ['SIGINT', 'SIGTERM'].map((signal) => process.listenerCount(signal));

test('leaving the dashboard closes the server and gives the signals back', async () => {
  const before = signals();
  const { outcome, url, page } = await start(async () => undefined);
  assert.equal(await page, '{"end":"closed"}\n');
  assert.equal(await outcome, 0);
  await assert.rejects(fetch(url));
  assert.deepEqual(signals(), before);
});

test('an update is applied once the server is closed, and its failure is not hidden', async () => {
  const refused = [];
  let address;
  const { outcome, url, page, printed } = await start(async () => async () => {
    await fetch(address).catch(() => refused.push('closed'));
    throw new Error('npm could not update Kitia (exit 7).');
  });
  address = url;
  const failed = assert.rejects(outcome, /npm could not update Kitia/);
  assert.equal(await page, '{"end":"updating"}\n');
  await failed;
  assert.deepEqual(refused, ['closed']);
  assert.doesNotMatch(printed(), /up to date/);
});

test('an error of the dashboard reaches the page and the launch terminal', async () => {
  const { outcome, page } = await start(async () => {
    throw new Error('drawing failed');
  });
  const failed = assert.rejects(outcome, /drawing failed/);
  assert.equal(await page, '{"end":"failed"}\n');
  await failed;
});
