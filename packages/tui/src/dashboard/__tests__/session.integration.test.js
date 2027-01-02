import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

import { fakeClients } from '../../__tests__/fake-clients.js';

// Without colors, the title that changes color would draw nothing new.
const { FORCE_COLOR } = process.env;
process.env.FORCE_COLOR = '3';
const { runDashboardSession } = await import('../launch.js');
if (FORCE_COLOR === undefined) delete process.env.FORCE_COLOR;
else process.env.FORCE_COLOR = FORCE_COLOR;

async function session(t, options) {
  const root = await mkdtemp(join(tmpdir(), 'kitia-tui-session-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const directory of ['project', 'user', 'config']) await mkdir(join(root, directory));
  await writeFile(join(root, 'config', 'onboarding-complete'), '1\n');
  const stdin = Object.assign(new PassThrough(), { isTTY: true, setRawMode() {} });
  const chunks = [];
  const stdout = new Writable({
    write(chunk, _encoding, done) {
      chunks.push(chunk.toString());
      done();
    },
  });
  Object.assign(stdout, { isTTY: true, columns: 140, rows: 50 });
  const completion = runDashboardSession({
    stdin,
    stdout,
    project: join(root, 'project'),
    user: join(root, 'user'),
    env: { ...(await fakeClients(t, {})), KITIA_CONFIG_DIR: join(root, 'config') },
    version: '1.0.0',
    fetch: async () => ({ ok: true, json: async () => ({ version: '1.0.0' }) }),
    ...options,
  });
  const drawn = async () => {
    const deadline = performance.now() + 10_000;
    while (!chunks.join('').includes('INSTALLED RESOURCES') && performance.now() < deadline) await delay(10);
    assert.match(chunks.join(''), /INSTALLED RESOURCES/);
  };
  return { stdin, chunks, completion, drawn };
}

const within = (completion) => Promise.race([completion, delay(2_000, 'still running', { ref: false })]);

test('a host stops the session from outside, and no update is handed back', async (t) => {
  const controller = new AbortController();
  const { stdin, completion, drawn } = await session(t, { signal: controller.signal });
  await drawn();
  controller.abort();
  const outcome = await within(completion);
  if (outcome === 'still running') stdin.write('\x03');
  assert.equal(outcome, undefined);
});

test('a session that is stopped before its first frame ends too', async (t) => {
  const { stdin, completion } = await session(t, { signal: AbortSignal.abort() });
  const outcome = await within(completion);
  if (outcome === 'still running') stdin.write('\x03');
  assert.equal(outcome, undefined);
});

test('a session leaves the console and the environment of its host as they were', async (t) => {
  const previous = process.env.GIT_TERMINAL_PROMPT;
  t.after(() => {
    if (previous === undefined) delete process.env.GIT_TERMINAL_PROMPT;
    else process.env.GIT_TERMINAL_PROMPT = previous;
  });
  for (const value of [undefined, 'host']) {
    if (value === undefined) delete process.env.GIT_TERMINAL_PROMPT;
    else process.env.GIT_TERMINAL_PROMPT = value;
    const before = { ...console };
    const { stdin, completion, drawn } = await session(t);
    await drawn();
    const during = { ...console };
    assert.equal(process.env.GIT_TERMINAL_PROMPT, '0');
    stdin.write('\x03');
    await completion;
    assert.deepEqual(during, before, 'the dashboard is not drawn on the terminal of the console');
    assert.deepEqual({ ...console }, before);
    assert.equal(process.env.GIT_TERMINAL_PROMPT, value);
  }
});

test('a host slows the title down', async (t) => {
  const frames = async (options) => {
    const { stdin, chunks, completion, drawn } = await session(t, options);
    await drawn();
    await delay(300);
    const start = chunks.length;
    await delay(600);
    const count = chunks.slice(start).filter((chunk) => chunk.includes('\n')).length;
    stdin.write('\x03');
    await completion;
    return count;
  };
  // On a slow machine, the title could stop before the frames are counted.
  const usual = await frames({ titleRest: 60_000 });
  const slow = await frames({ titleInterval: 10_000 });
  // The mascot can move once or twice meanwhile.
  assert.ok(usual >= 5 && slow <= 3, `${usual} frames, then ${slow}`);
});
