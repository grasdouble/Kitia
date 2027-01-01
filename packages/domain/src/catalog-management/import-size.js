const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

/** Refuses an import of more than 2 MiB. `document` names what is imported, for the message. */
export function assertImportSize(document, bytes) {
  if (bytes > MAX_IMPORT_BYTES) throw new Error(`${document} must be a JSON file no larger than 2 MiB`);
}
