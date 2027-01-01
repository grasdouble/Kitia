import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { createCliEnvironmentInspector, withCliTargetChecks } from '../index.js';

test(
  'CLI doctor probes configured repository only with explicit network consent',
  { skip: process.platform === 'win32' },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'kitia-doctor-probe-'));
    t.after(() => rm(root, { force: true, recursive: true }));
    const trace = join(root, 'trace');
    const bin = join(root, 'bin');
    await mkdir(bin);
    await writeFile(join(bin, 'git'), '#!/bin/sh\nprintf "git version fixture\\n"\n', { mode: 0o755 });
    await writeFile(join(bin, 'gh'), '#!/bin/sh\nprintf "%s\\n" "$*" >> "$TRACE_PATH"\n', { mode: 0o755 });
    const inspector = createCliEnvironmentInspector({
      env: { ...process.env, PATH: bin, TRACE_PATH: trace },
      catalogDefinitions: { list: async () => [{ url: 'https://github.com/acme/catalog' }] },
    });
    const offline = await inspector.inspect({ network: false });
    assert.equal(offline.find(({ id }) => id === 'network').status, 'skipped');
    assert.equal(offline.find(({ id }) => id === 'git').status, 'ok');
    assert.equal(await readFile(trace, 'utf8'), '--version\n');
    const online = await inspector.inspect({ network: true });
    assert.equal(online.find(({ id }) => id === 'access:acme/catalog').status, 'ok');
    assert.match(
      await readFile(trace, 'utf8'),
      /auth status --active\napi --hostname github.com repos\/acme\/catalog --silent\n$/,
    );
  },
);

test('CLI doctor does not remove a pending operation lock', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-doctor-lock-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const lock = join(root, '.kitia-operation.lock');
  const inspect = withCliTargetChecks({ inspect: async () => [] }, root);
  assert.equal((await inspect.inspect({})).find(({ id }) => id === 'operation-lock').status, 'ok');
  await writeFile(lock, 'existing operation');
  assert.equal((await inspect.inspect({})).find(({ id }) => id === 'operation-lock').status, 'warning');
  assert.equal(await readFile(lock, 'utf8'), 'existing operation');
});
