import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { createStandaloneInstallations } from '@grasdouble/kitia-node-adapters/installations';

import { createInstallationRoute } from '../index.js';

function routeRequest(route, body, method = 'POST') {
  return route(
    new Request('http://kitia.local/api/installations', {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}

function standaloneSource(
  contents = 'reviewed bytes',
  audit = { complete: true, findings: [] },
  sourcePath = 'agents/reviewer/reviewer.agent.md',
) {
  return {
    async inspect() {
      return {
        ref: 'pinned',
        files: [{ path: sourcePath, contents }],
        audit,
      };
    },
  };
}

function standaloneResource() {
  return {
    catalog: 'team',
    kind: 'agent',
    id: 'reviewer',
    sourceRepository: 'example/team',
    sourceRef: 'pinned',
    path: 'agents/reviewer',
    entry: 'reviewer.agent.md',
  };
}

function standaloneRoute(root, source = standaloneSource()) {
  return createInstallationRoute({
    standalone: createStandaloneInstallations({ source }),
    resourceLookup: {
      async get() {
        return standaloneResource();
      },
    },
    resolveRoot: (scope) => (scope === 'project' ? root : '/not-the-client-root'),
  });
}

test('same-origin lifecycle route reviews then applies to the server-resolved project root', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-web-install-'));
  const route = standaloneRoute(root);
  try {
    const reviewed = await routeRequest(route, {
      operation: 'install',
      resourceId: 'resource-1',
      resourceKind: 'agent',
      scope: 'project',
      root: '/attacker',
    });
    assert.equal(reviewed.status, 200);
    const snapshot = await reviewed.json();
    assert.equal(snapshot.audit.complete, true);
    const applied = await routeRequest(route, { phase: 'apply', token: snapshot.token, consent: true });
    assert.equal(applied.status, 200);
    assert.equal(await readFile(join(root, '.agents/agents/reviewer/reviewer.agent.md'), 'utf8'), 'reviewed bytes');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('same-origin lifecycle route consumes stale reviews and preserves changed target bytes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-web-install-'));
  const target = join(root, '.agents/agents/reviewer/reviewer.agent.md');
  const route = standaloneRoute(root);
  try {
    const reviewed = await routeRequest(route, {
      operation: 'install',
      resourceId: 'resource-1',
      resourceKind: 'agent',
      scope: 'project',
    });
    const { token } = await reviewed.json();
    await mkdir(join(root, '.agents/agents/reviewer'), { recursive: true });
    await writeFile(target, 'user bytes');
    const applied = await routeRequest(route, { phase: 'apply', token, consent: true });
    assert.equal(applied.status, 409);
    assert.equal(await readFile(target, 'utf8'), 'user bytes');
    assert.equal((await routeRequest(route, { phase: 'apply', token, consent: true })).status, 404);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('Web lifecycle forces mandatory audit and rejects an incomplete standalone source', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-web-audit-'));
  const route = createInstallationRoute({
    standalone: createStandaloneInstallations({
      source: standaloneSource(
        'unsafe',
        {
          complete: false,
          findings: [{ path: 'skills/unsafe/SKILL.md', line: 1, message: 'blocked' }],
        },
        'skills/unsafe/SKILL.md',
      ),
    }),
    resourceLookup: {
      async get() {
        return { ...standaloneResource(), kind: 'skill', id: 'unsafe', path: 'skills/unsafe', entry: 'SKILL.md' };
      },
    },
    resolveRoot: () => root,
  });
  try {
    const reviewed = await routeRequest(route, {
      operation: 'install',
      resourceId: 'resource-unsafe',
      resourceKind: 'skill',
      scope: 'project',
      audit: false,
    });
    assert.equal(reviewed.status, 200);
    const snapshot = await reviewed.json();
    assert.equal(snapshot.audit.complete, false);
    assert.equal(snapshot.audit.findings[0].message, 'blocked');
    const applied = await routeRequest(route, { phase: 'apply', token: snapshot.token, consent: true });
    assert.equal(applied.status, 400);
    assert.match((await applied.json()).error, /audit blocks/);
    await assert.rejects(readFile(join(root, '.agents/skills/unsafe/SKILL.md')), { code: 'ENOENT' });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('same-origin lifecycle route rejects unsupported methods and scopes, consent, and tokens', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-web-install-route-'));
  const route = standaloneRoute(root);
  try {
    assert.equal((await routeRequest(route, undefined, 'GET')).status, 405);
    const unsupported = await routeRequest(route, {
      operation: 'install',
      resourceId: 'resource-1',
      resourceKind: 'agent',
      scope: 'local',
    });
    assert.equal(unsupported.status, 400);
    assert.equal((await routeRequest(route, { phase: 'apply', token: 'unknown', consent: false })).status, 400);
    assert.equal((await routeRequest(route, { phase: 'apply', token: 'unknown', consent: true })).status, 404);
    const review = await routeRequest(route, {
      operation: 'install',
      resourceId: 'resource-1',
      resourceKind: 'agent',
      scope: 'project',
    });
    const { token } = await review.json();
    assert.equal((await routeRequest(route, { token }, 'DELETE')).status, 200);
    assert.equal((await routeRequest(route, { phase: 'apply', token, consent: true })).status, 404);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('native route resolves the server catalog pin, preserves supported scopes, and serializes partial results', async () => {
  const calls = [];
  let resource = {
    catalog: 'team',
    kind: 'plugin',
    id: 'review@team',
    client: 'claude',
    sourceRepository: 'example/team',
    sourceRef: 'a'.repeat(40),
    path: 'plugins/review',
    entry: 'plugin.json',
  };
  let inspectedRef;
  const clients = Object.fromEntries(
    ['claude', 'copilot', 'omp'].map((client) => [
      client,
      {
        listMarketplaces: async () => [{ name: 'team', source: 'example/team' }],
        async installPlugin(id, scope, source) {
          calls.push([client, id, scope, source]);
          if (client === 'copilot' && scope === 'project') throw new Error('native operation denied');
          return { installed: true };
        },
        async updatePlugin(id, scope, source) {
          calls.push([client, id, scope, source]);
          return { updated: true };
        },
        async removePlugin(id, scope, source) {
          calls.push([client, id, scope, source]);
          return { removed: true };
        },
      },
    ]),
  );
  const route = createInstallationRoute({
    resourceLookup: {
      async get() {
        return resource;
      },
    },
    sourceInspection: {
      async inspect(_resource, ref) {
        inspectedRef = ref;
        return { ref, files: [], audit: { complete: true, findings: [] } };
      },
    },
    marketplaceClients: clients,
  });
  for (const [client, scopes] of [
    ['claude', ['project', 'user', 'local']],
    ['copilot', ['project', 'user']],
    ['omp', ['project', 'user']],
  ]) {
    resource = { ...resource, client };
    const targets = scopes.map((scope) => ({ client, scope }));
    const reviewed = await routeRequest(route, {
      operation: 'install',
      resourceId: 'server-id',
      resourceKind: 'plugin',
      targets,
      resource: { sourceRef: 'untrusted' },
    });
    assert.equal(reviewed.status, 200);
    const snapshot = await reviewed.json();
    assert.equal(inspectedRef, resource.sourceRef);
    assert.deepEqual(snapshot.targets, targets);
    const applied = await routeRequest(route, { phase: 'apply', token: snapshot.token, consent: true });
    const { result } = await applied.json();
    assert.equal(applied.status, 200);
    assert.equal(result.length, scopes.length);
    assert.ok(
      result.every(({ client: outcomeClient, scope, ok, error }) =>
        outcomeClient === 'copilot' && scope === 'project' ? !ok && error === 'native operation denied' : ok,
      ),
    );
  }
  resource = { ...resource, client: 'copilot' };
  const updated = await routeRequest(route, {
    operation: 'update',
    resourceId: 'server-id',
    resourceKind: 'plugin',
    targets: [{ client: 'copilot', scope: 'project' }],
  });
  const updateSnapshot = await updated.json();
  assert.deepEqual(updateSnapshot.targets, [{ client: 'copilot', scope: 'user' }]);
  const updateResult = await routeRequest(route, { phase: 'apply', token: updateSnapshot.token, consent: true });
  assert.equal((await updateResult.json()).result[0].effectiveScope, 'client-wide');
  assert.equal(calls.length, 8);
});
