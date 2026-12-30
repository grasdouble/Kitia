import { createHash, generateKeyPairSync, sign, verify, createPublicKey } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { assertCatalogAvailable } from '@grasdouble/kitia-domain/catalog-management';

import { readImportText } from '../catalog-management/import-file.js';
import { writtenFile } from '../catalog-management/registry-file.js';

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
function publicKey(key) {
  return key?.type === 'public' ? key : createPublicKey(key);
}
function publicDer(key) {
  return publicKey(key).export({ type: 'spki', format: 'der' });
}
function fingerprint(key) {
  return `sha256:${createHash('sha256').update(publicDer(key)).digest('hex')}`;
}
function signaturePayload(canonical) {
  return Buffer.concat([
    Buffer.from('Kitia resource collection signature v1\0', 'utf8'),
    Buffer.from(canonical, 'utf8'),
  ]);
}
function isPrivateKey(key) {
  return key?.type === 'private' || (typeof key === 'string' && /-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(key));
}

function isSupportedEnvelope(envelope) {
  return envelope.signature_version === 1 && envelope.algorithm === 'Ed25519';
}

function trustedPublicKey(key) {
  try {
    return publicKey(key);
  } catch {
    return null;
  }
}

function verifySignature(canonical, envelope, key) {
  try {
    return verify(null, signaturePayload(canonical), key, Buffer.from(envelope.value, 'base64'));
  } catch {
    return false;
  }
}

async function readPrevious(destination) {
  try {
    return await readFile(destination);
  } catch (error) {
    return missingFile(error) ? undefined : throwError(error);
  }
}

function missingFile(error) {
  return error.code === 'ENOENT';
}

function throwError(error) {
  throw error;
}

async function stageFile(path, contents) {
  await mkdir(dirname(path), { recursive: true });
  const destination = await writtenFile(path);
  const temp = join(
    dirname(destination),
    `.${basename(destination)}.${process.pid}.${Math.random().toString(16).slice(2)}.stage`,
  );
  const backup = `${temp}.backup`;
  const previous = await readPrevious(destination);
  const mode = previous === undefined ? 0o600 : (await stat(destination)).mode & 0o777;
  await writeFile(temp, contents, { flag: 'wx', mode });
  if (previous !== undefined) await writeFile(backup, previous, { flag: 'wx', mode });
  return { destination, temp, backup, hadPrevious: previous !== undefined };
}

async function restorePublished(item) {
  if (item.hadPrevious) return rename(item.backup, item.destination);
  return rm(item.destination, { force: true });
}

async function restoreOne(item) {
  try {
    await restorePublished(item);
    return null;
  } catch (restoreError) {
    return `${item.destination}: ${restoreError.message}; backup: ${item.backup}`;
  }
}

async function restoreAll(published) {
  const failures = [];
  for (const item of published.reverse()) {
    const failure = await restoreOne(item);
    if (failure) failures.push(failure);
  }
  return failures;
}

async function cleanStaged(staged, published) {
  for (const item of staged) {
    await rm(item.temp, { force: true }).catch(() => {});
    if (!published.includes(item)) await rm(item.backup, { force: true }).catch(() => {});
  }
}

async function rollbackPublished(error, staged, published) {
  const failures = await restoreAll(published);
  await cleanStaged(staged, published);
  if (failures.length) throw new Error(`${error.message}; rollback failed: ${failures.join('; ')}`, { cause: error });
  throw error;
}
function createSignaturePort() {
  return {
    generateKeyPair: () => generateKeyPairSync('ed25519'),
    sign(canonical, privateKey) {
      const publicKey = createPublicKey(privateKey);
      return {
        signature_version: 1,
        algorithm: 'Ed25519',
        key_id: fingerprint(publicKey),
        value: sign(null, signaturePayload(canonical), privateKey).toString('base64'),
      };
    },
    verify(canonical, envelope, trustedKey) {
      if (isPrivateKey(trustedKey) || !isSupportedEnvelope(envelope)) return false;
      const key = trustedPublicKey(trustedKey);
      if (!key || envelope.key_id !== fingerprint(key)) return false;
      return verifySignature(canonical, envelope, key);
    },
  };
}

function handleJsonReadError(error, fallback) {
  if (error.code === 'ENOENT') return fallback;
  throw error;
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    return handleJsonReadError(error, fallback);
  }
}

function parseCollection(text) {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error('Resource collection is not valid JSON', { cause: error });
  }
}

async function stageAndPublish(files, staged, published) {
  for (const [destination, contents] of files) staged.push(await stageFile(destination, contents));
  for (const item of staged) {
    await rename(item.temp, item.destination);
    published.push(item);
  }
}

async function publishAtomically(files) {
  const staged = [];
  const published = [];
  try {
    await stageAndPublish(files, staged, published);
  } catch (error) {
    await rollbackPublished(error, staged, published);
  }
  for (const item of staged) await rm(item.backup, { force: true });
}

export function createCollectionAdapter({
  catalogDefinitionsFile,
  indexDirectory,
  indexFileFor = ({ id }) => join(indexDirectory, `${id}.json`),
  indexWriteFileFor = indexFileFor,
  catalogDefinitions = { list: () => readJson(catalogDefinitionsFile, []) },
  encodeDefinitions = (definitions) => definitions,
  exclusively = (apply) => apply(),
}) {
  const signature = createSignaturePort();
  return {
    signature,
    collectionFiles: {
      async read(filePath) {
        return parseCollection(await readImportText(filePath, 'Resource collection'));
      },
      async write(filePath, manifest) {
        await mkdir(dirname(filePath), { recursive: true });
        await writeFile(filePath, json(manifest), 'utf8');
      },
      async readKey(filePath) {
        return readFile(filePath, 'utf8');
      },
    },
    catalogIndex: {
      async read(id) {
        const definitions = await catalogDefinitions.list();
        const definition = definitions.find((item) => item.id === id) ?? { id };
        return readJson(indexFileFor(definition), null);
      },
    },
    collectionPublisher: {
      publish: ({ definitions: additions, indexes }) =>
        exclusively(async () => {
          const existing = await catalogDefinitions.list();
          // Another change can have registered one since the collection was checked.
          for (const addition of additions) assertCatalogAvailable(existing, addition);
          const nextDefinitions = [...existing, ...additions];
          const files = [
            [catalogDefinitionsFile, json(await encodeDefinitions(nextDefinitions))],
            ...indexes.map(({ id, index }) => [indexWriteFileFor({ id, name: index.catalog_name }), json(index)]),
          ];
          await publishAtomically(files);
        }),
    },
  };
}
