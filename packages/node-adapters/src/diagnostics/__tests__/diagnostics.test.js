import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { createEnvironmentInspector, createInstallationInspector, createStrictCatalogValidator } from '../index.js';

test('strict catalog validation reports every invalid configured index instead of retaining healthy catalogs only', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'kitia-doctor-'));
  try {
    const definitions = [
      { id: 'good', name: 'Good' },
      { id: 'bad', name: 'Bad' },
    ];
    await writeFile(
      join(directory, 'good.json'),
      JSON.stringify({
        catalog_version: 1,
        catalog_name: 'Good',
        source_repository: 'team/repo',
        source_ref: 'a'.repeat(40),
        resources: [],
      }),
    );
    await writeFile(
      join(directory, 'bad.json'),
      JSON.stringify({
        catalog_version: 1,
        catalog_name: 'Wrong',
        source_repository: 'team/repo',
        source_ref: 'floating',
        resources: [],
      }),
    );
    const checks = await createStrictCatalogValidator({
      catalogDefinitions: { list: async () => definitions },
      indexDirectory: directory,
    }).validateAll();
    assert.deepEqual(
      checks.map(({ id, status, code }) => ({ id, status, code })),
      [
        { id: 'catalog:good', status: 'ok', code: undefined },
        { id: 'catalog:bad', status: 'error', code: 'CATALOG_INVALID' },
      ],
    );
    assert.match(checks[1].message, /Bad/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('environment inspection only probes GitHub authentication when network is opted in', async () => {
  const calls = [];
  const inspector = createEnvironmentInspector({
    nodeVersion: '26.2.0',
    run: (program, args) => {
      calls.push([program, args]);
      return { status: args[0] === 'auth' ? 1 : 0, stdout: 'gh version 2.0' };
    },
  });
  const offline = await inspector.inspect({ network: false });
  assert.deepEqual(calls, [['gh', ['--version']]]);
  assert.ok(offline.every(({ status }) => status !== 'error'));
  calls.length = 0;
  const online = await inspector.inspect({ network: true });
  assert.deepEqual(calls, [
    ['gh', ['--version']],
    ['gh', ['auth', 'status']],
  ]);
  assert.ok(
    online.some(({ id, status, code }) => id === 'github-auth' && status === 'warning' && code === 'GH_AUTH_REQUIRED'),
  );
});

test('installation inspection is read-only and reports changed managed files under the requested target', async () => {
  const target = await mkdtemp(join(tmpdir(), 'kitia-install-check-'));
  try {
    const file = '.agents/skills/review/SKILL.md';
    const absolute = join(target, file);
    await mkdir(join(target, '.agents/skills/review'), { recursive: true });
    await writeFile(absolute, 'edited locally');
    await writeFile(
      join(target, '.agents/kitia-lock.json'),
      JSON.stringify({
        lock_version: 1,
        catalog: 'grasdouble/Kitia',
        sources: {
          Alpha: {
            skills: {
              review: {
                source_repository: 'acme/tools',
                source_path: 'skills/review',
                files: { [file]: { sha256: '0'.repeat(64), executable: false } },
              },
            },
          },
        },
      }),
    );
    const checks = await createInstallationInspector().inspect({ scope: 'project', target });
    assert.equal(checks.length, 1);
    assert.equal(checks[0].status, 'warning');
    assert.equal(checks[0].code, 'LOCAL_MODIFICATIONS');
    assert.match(checks[0].message, /review/);
    assert.equal(await readFile(absolute, 'utf8'), 'edited locally');
  } finally {
    await rm(target, { recursive: true, force: true });
  }
});
