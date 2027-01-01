import { isDeepStrictEqual } from 'node:util';

import { isMap, parseDocument } from 'yaml';

const NATIVE_FIELDS = [
  'github-owner',
  'github-repo',
  'github-repo-id',
  'github-ref',
  'github-sha',
  'github-tree-sha',
  'github-pinned',
  'github-path',
  'local-path',
];
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function skillEntry(bytes) {
  const text = utf8.decode(bytes);
  const header = /^---\r?\n([\s\S]*?)^---(?:\r?\n|$)/m.exec(text);
  if (!header || header.index !== 0) throw new Error('Cannot verify native skill entry frontmatter');
  const document = parseDocument(header[1]);
  if (document.errors.length || !isMap(document.contents))
    throw new Error('Cannot verify native skill entry frontmatter');
  return { document, header: header[0], body: text.slice(header[0].length) };
}

function restoreMetadata(edited, original) {
  for (const key of NATIVE_FIELDS) {
    const path = ['metadata', key];
    const prior = original.getIn(path, true);
    if (prior === undefined) edited.deleteIn(path);
    else edited.setIn(path, prior);
  }
  const metadata = edited.get('metadata', true);
  if (isMap(metadata) && !metadata.items.length && !original.has('metadata')) edited.delete('metadata');
}

// The GitHub CLI writes the address of the repository, and older versions its name.
function repositoryName(value) {
  return String(value)
    .toLowerCase()
    .replace(/^https:\/\/github\.com\//, '')
    .replace(/(?:\.git)?\/?$/, '');
}

// Installing removes the blank lines before the text and ends its last line.
function restoredBody(body, original) {
  const installed = original.replace(/^[\r\n]+/, '').replace(/([^\n])$/, '$1\n');
  return body === installed ? original : body;
}

export function normalizeNativeSkillEntry(contents, { source, repository, path, pin, tree }) {
  const original = skillEntry(source);
  const edited = skillEntry(contents);
  const metadata = edited.document.get('metadata', true);
  if (
    !isMap(metadata) ||
    metadata.get('github-path') !== path ||
    repositoryName(metadata.get('github-repo')) !== repository ||
    (metadata.get('github-pinned') !== pin && (!tree || metadata.get('github-tree-sha') !== tree))
  ) {
    throw new Error('Native skill entry provenance does not match the pinned catalog source');
  }
  restoreMetadata(edited.document, original.document);
  const header = isDeepStrictEqual(edited.document.toJS(), original.document.toJS())
    ? original.header
    : `---\n${edited.document.toString()}---\n`;
  return Buffer.from(header + restoredBody(edited.body, original.body));
}
