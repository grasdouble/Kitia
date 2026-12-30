import { readFile, stat } from 'node:fs/promises';

import { assertImportSize } from '@grasdouble/kitia-domain/catalog-management';

/** The text of a file to import. A file over the size limit is refused before it is read. */
export async function readImportText(file, document) {
  assertImportSize(document, (await stat(file)).size);
  const contents = await readFile(file);
  // A pipe only has a size once it is read.
  assertImportSize(document, contents.byteLength);
  return contents.toString('utf8');
}
