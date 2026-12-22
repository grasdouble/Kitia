import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { createDashboardWorkspace } from '@grasdouble/kitia-node-adapters/dashboard';

import { startDashboardHttp } from '../http.js';

async function isolatedSession(t) {
  const root = await mkdtemp(join(tmpdir(), 'kitia-dashboard-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const project = join(root, 'project');
  const user = join(root, 'user');
  const config = join(root, 'config');
  const agentDir = join(project, '.claude/agents');
  await mkdir(agentDir, { recursive: true });
  await mkdir(user);
  const agent = join(agentDir, 'review.md');
  await writeFile(agent, 'Original project agent\n');
  const create = () => createDashboardWorkspace({ project, user, env: { KITIA_CONFIG_DIR: config }, version: '5.3.3' });
  const { actions } = create();
  const { server, url } = await startDashboardHttp({ clientRoot: root, actions });
  t.after(async () => {
    const closed = once(server, 'close');
    server.close();
    await closed;
  });
  const { origin, hash } = new URL(url);
  const headers = { origin, authorization: `Bearer ${hash.slice(1)}`, 'content-type': 'application/json' };
  async function rpc(action, payload, override) {
    const response = await fetch(`${origin}/api/dashboard`, {
      method: 'POST',
      headers: { ...headers, ...override },
      body: JSON.stringify({ action, payload }),
    });
    return { status: response.status, body: await response.json() };
  }
  return { create, agent, config, rpc, origin, headers };
}

async function projectAgent(rpc) {
  const { status, body } = await rpc('inventory', { scope: 'project' });
  assert.equal(status, 200);
  assert.deepEqual(
    body.resources.map(({ id, managed }) => [id, managed]),
    [['review', false]],
  );
  return body.resources[0].key;
}

test('a local browser session is scoped, authenticated, and shares the first-run marker', async (t) => {
  const { create, config, rpc, origin, headers } = await isolatedSession(t);
  assert.equal((await rpc('session', null, { authorization: 'Bearer invalid' })).status, 401);
  assert.equal((await rpc('session', null, { origin: 'https://other.invalid' })).status, 403);
  const normalized = await fetch(`${origin}/shadow/../api/dashboard`, {
    method: 'POST',
    headers: { ...headers, authorization: 'Bearer invalid' },
    body: JSON.stringify({ action: 'session' }),
  });
  assert.equal(normalized.status, 401);
  const { body } = await rpc('session');
  assert.equal(body.firstRun, true);
  assert.equal(await readFile(join(config, 'onboarding-complete'), 'utf8'), '1\n');
  assert.equal((await create().actions.session()).firstRun, false);
  await projectAgent(rpc);
  assert.deepEqual((await rpc('inventory', { scope: 'user' })).body.resources, []);
  assert.equal((await rpc('inventory', { scope: 'local' })).status, 400);
});

test('an unmanaged removal cannot bypass the second confirmation or write on cancellation or stale review', async (t) => {
  const { rpc, agent } = await isolatedSession(t);
  const id = await projectAgent(rpc);
  const review = async () => {
    const { status, body } = await rpc('reviewRemoval', { id, scope: 'project' });
    assert.equal(status, 200, body.error);
    assert.deepEqual(body.paths, ['.claude/agents/review.md']);
    return body.token;
  };
  const stage = async () => {
    const { status, body } = await rpc('confirmRemoval', { token: await review(), confirmed: true });
    assert.equal(status, 200, body.error);
    return body.token;
  };
  assert.equal((await rpc('apply', { token: await review(), confirmed: true })).status, 400);
  await rpc('cancel', { token: await stage() });
  assert.equal(await readFile(agent, 'utf8'), 'Original project agent\n');
  const stale = await stage();
  await writeFile(agent, 'Preserve changed content\n');
  assert.equal((await rpc('apply', { token: stale, confirmed: true })).status, 400);
  assert.equal(await readFile(agent, 'utf8'), 'Preserve changed content\n');
  const final = await stage();
  assert.equal((await rpc('apply', { token: final, confirmed: true })).status, 200);
  await assert.rejects(readFile(agent), { code: 'ENOENT' });
});
