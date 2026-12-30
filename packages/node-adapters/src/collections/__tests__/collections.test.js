import assert from 'node:assert/strict';
import { verify } from 'node:crypto';
import fs, { mkdtemp, readFile, readdir, mkdir, rm, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { createCollectionAdapter } from '../index.js';

test('signs the versioned domain-separated canonical manifest payload', () => {
  const adapter = createCollectionAdapter({
    catalogDefinitionsFile: '/tmp/not-used.json',
    indexDirectory: '/tmp/not-used',
  });
  const keys = adapter.signature.generateKeyPair();
  const canonical = '{"catalogs":[],"collection_version":1}';
  const envelope = adapter.signature.sign(canonical, keys.privateKey);
  const payload = Buffer.concat([
    Buffer.from('Kitia resource collection signature v1\0', 'utf8'),
    Buffer.from(canonical, 'utf8'),
  ]);
  assert.equal(envelope.signature_version, 1);
  assert.equal(verify(null, payload, keys.publicKey, Buffer.from(envelope.value, 'base64')), true);
  assert.equal(adapter.signature.verify(canonical, envelope, keys.publicKey), true);
  assert.equal(adapter.signature.verify(`${canonical} `, envelope, keys.publicKey), false);
  assert.equal(adapter.signature.verify(canonical, envelope, adapter.signature.generateKeyPair().publicKey), false);
  assert.equal(adapter.signature.verify(canonical, envelope, keys.privateKey), false);
});

test('rolls back catalog definitions when a staged pinned index cannot publish', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-collection-'));
  try {
    const definitionsFile = join(root, 'catalogs.json');
    const indexDirectory = join(root, 'indexes');
    await writeFile(definitionsFile, '[{"id":"old"}]');
    await mkdir(join(indexDirectory, 'team-tools.json'), { recursive: true });
    const adapter = createCollectionAdapter({ catalogDefinitionsFile: definitionsFile, indexDirectory });
    await assert.rejects(
      adapter.collectionPublisher.publish({
        definitions: [{ id: 'team-tools', name: 'Team Tools', url: 'https://github.com/acme/tools', setup: 'basic' }],
        indexes: [
          {
            id: 'team-tools',
            index: {
              catalog_version: 1,
              catalog_name: 'Team Tools',
              source_repository: 'acme/tools',
              source_ref: 'a'.repeat(40),
              resources: [],
            },
          },
        ],
      }),
    );
    assert.equal(await readFile(definitionsFile, 'utf8'), '[{"id":"old"}]');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a publication that cannot be rolled back keeps the previous registry and says where', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-collection-recovery-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const definitionsFile = join(root, 'catalogs.json');
  const original = '[{"id":"old","name":"Old","url":"https://github.com/acme/old"}]\r\n';
  await writeFile(definitionsFile, original);
  const { rename } = fs;
  t.mock.method(fs, 'rename', async (from, to) => {
    if (from.endsWith('.backup')) throw new Error('injected restoration failure');
    if (to.endsWith('team-tools.json')) throw new Error('injected publication failure');
    return rename(from, to);
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
  const adapter = createCollectionAdapter({ catalogDefinitionsFile: definitionsFile, indexDirectory: root });
  let backup;
  await assert.rejects(
    adapter.collectionPublisher.publish({
      definitions: [{ id: 'team-tools', name: 'Team Tools', url: 'https://github.com/acme/tools' }],
      indexes: [{ id: 'team-tools', index: { catalog_name: 'Team Tools', resources: [] } }],
    }),
    ({ message }) => {
      assert.match(message, /injected publication failure.*injected restoration failure/);
      backup = message.match(/backup: (.+)$/)?.[1];
      return true;
    },
  );
  assert.equal(await readFile(backup, 'utf8'), original);
  assert.deepEqual((await readdir(root)).map((name) => join(root, name)).sort(), [backup, definitionsFile].sort());
});
