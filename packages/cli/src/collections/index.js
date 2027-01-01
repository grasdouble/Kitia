import { exportCollection, importCollection } from '@grasdouble/kitia-application/collections';

export async function exportResourceCollection(filePath, { selectors, signingKeyPath } = {}, ports) {
  const signingKey = signingKeyPath ? await ports.collectionFiles.readKey(signingKeyPath) : undefined;
  const manifest = await exportCollection({ selectors, signingKey }, ports);
  await ports.collectionFiles.write(filePath, manifest);
  return manifest;
}

export async function importResourceCollection(filePath, { trustedKeyPath } = {}, ports) {
  const manifest = await ports.collectionFiles.read(filePath);
  const trustedKey = trustedKeyPath ? await ports.collectionFiles.readKey(trustedKeyPath) : undefined;
  return importCollection(manifest, { ...ports, trustedKey });
}
