import { constants } from 'node:fs';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';

import { managedPath } from '../installations/paths.js';

const FILE_LIMIT = 500;
const BYTE_LIMIT = 1024 * 1024;
export const INSTALLED_TOTAL_BYTE_LIMIT = 2 * 1024 * 1024;
const CONTROL_CHARACTERS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u;

function safeRelativePath(value) {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    !value.startsWith('/') &&
    !value.includes('\\') &&
    value.split('/').every((segment) => segment && segment !== '.' && segment !== '..')
  );
}

function containedPath(root, value) {
  if (!safeRelativePath(value)) throw new Error(`Unsafe installed inspection path: ${value}`);
  const absolute = resolve(root, ...value.split('/'));
  const relativePath = relative(root, absolute);
  if (!relativePath || relativePath.startsWith(`..${sep}`) || relativePath === '..') {
    throw new Error(`Installed inspection path escapes its root: ${value}`);
  }
  return absolute;
}

function validateFinalSegment(stat, value, expectedType) {
  if (expectedType === 'directory' && !stat.isDirectory()) {
    throw new Error(`Installed inspection path is not a directory: ${value}`);
  }
  if (expectedType === 'file' && !stat.isFile()) {
    throw new Error(`Installed inspection path is not a regular file: ${value}`);
  }
}

function validatePathSegment(stat, value, isFinal, expectedType) {
  if (stat.isSymbolicLink()) throw new Error(`Refusing symbolic link in installed inspection path: ${value}`);
  if (isFinal) return validateFinalSegment(stat, value, expectedType);
  if (!stat.isDirectory()) throw new Error(`Installed inspection path is blocked by a non-directory: ${value}`);
}

// With `bigint`, as the number of a file does not always fit a JavaScript number: it tells whether the file is the same.
const exactStat = (path) => lstat(path, { bigint: true });

async function checkedPath(root, value, expectedType) {
  const absolute = containedPath(root, value);
  let current = root;
  let stat;
  const segments = value.split('/');
  for (const [index, segment] of segments.entries()) {
    current = join(current, segment);
    stat = await exactStat(current);
    validatePathSegment(stat, value, index === segments.length - 1, expectedType);
  }
  return { absolute, stat };
}

async function collectEntry(root, directory, entry, files) {
  const child = `${directory}/${entry.name}`;
  if (entry.isSymbolicLink()) throw new Error(`Refusing symbolic link in installed inspection path: ${child}`);
  if (entry.isDirectory()) {
    await collectDirectoryFiles(root, child, files);
    return;
  }
  if (entry.isFile()) {
    files.push(child);
    return;
  }
  throw new Error(`Installed inspection path is not a regular file: ${child}`);
}

async function collectDirectoryFiles(root, directory, files) {
  const { absolute } = await checkedPath(root, directory, 'directory');
  const entries = (await readdir(absolute, { withFileTypes: true })).sort((left, right) =>
    left.name.localeCompare(right.name),
  );
  for (const entry of entries) await collectEntry(root, directory, entry, files);
}

function explicitLocalPaths(resource) {
  if (!Array.isArray(resource.localPaths)) return null;
  if (!resource.localPaths.length || resource.localPaths.some((path) => !safeRelativePath(path))) {
    throw new Error(`No safe local installation paths are available for ${resource.kind}:${resource.id}`);
  }
  return [...new Set(resource.localPaths)].sort();
}

async function skillLocalPaths(resource, root) {
  await checkedPath(root, defaultLocalPath(resource), 'file');
  const files = [];
  await collectDirectoryFiles(root, resource.path, files);
  return files.sort();
}

function defaultLocalPath(resource) {
  if (safeRelativePath(resource.localEntry)) return resource.localEntry;
  if (!safeRelativePath(resource.path) || !safeRelativePath(resource.entry)) {
    throw new Error(`No safe local entry path is available for ${resource.kind}:${resource.id}`);
  }
  return `${resource.path}/${resource.entry}`;
}

async function inventoryPaths(resource, root) {
  if (resource.kind !== 'skill' || resource.managed)
    return explicitLocalPaths({ ...resource, localPaths: resource.paths });
  const files = [];
  for (const localEntry of resource.paths) {
    const path = localEntry.slice(0, -'/SKILL.md'.length);
    files.push(...(await skillLocalPaths({ ...resource, path, localEntry }, root)));
  }
  return [...new Set(files)].sort();
}

async function installedPaths(resource, root) {
  const explicitPaths = explicitLocalPaths(resource);
  if (explicitPaths) return explicitPaths;
  if (Array.isArray(resource.paths) && resource.paths.length) return inventoryPaths(resource, root);
  if (resource.kind === 'skill' && safeRelativePath(resource.path)) {
    return skillLocalPaths(resource, root);
  }
  return [defaultLocalPath(resource)];
}

function skippedFile(path, contents, reason) {
  return { path, contents, skippedReason: reason, utf8Valid: false };
}

async function readFileBytes(handle, size) {
  const bytes = Buffer.alloc(size);
  let offset = 0;
  while (offset < size) {
    const result = await handle.read(bytes, offset, size - offset, offset);
    if (!result.bytesRead) break;
    offset += result.bytesRead;
  }
  return bytes.subarray(0, offset);
}

async function readBoundedBytes(absolute, observed, size) {
  const handle = await open(absolute, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const opened = await handle.stat({ bigint: true });
    if (!opened.isFile() || opened.dev !== observed.dev || opened.ino !== observed.ino) {
      throw new Error(`Installed file changed before reading: ${absolute}`);
    }
    return await readFileBytes(handle, size);
  } finally {
    await handle.close();
  }
}

async function readInstalledFile(root, path, index, remainingBytes) {
  const { absolute, stat } = await checkedPath(root, path, 'file');
  const size = Number(stat.size);
  if (index >= FILE_LIMIT)
    return [
      skippedFile(path, '[File is beyond the local inspection limit.]', `exceeds the ${FILE_LIMIT} file audit limit`),
      0,
    ];
  if (size > BYTE_LIMIT) {
    return [skippedFile(path, '[File is too large to display.]', `exceeds the ${BYTE_LIMIT} byte per-file limit`), 0];
  }
  if (size > remainingBytes) {
    return [
      skippedFile(
        path,
        '[File is beyond the local inspection budget.]',
        `exceeds the ${INSTALLED_TOTAL_BYTE_LIMIT} byte total audit limit`,
      ),
      0,
    ];
  }
  const bytes = await readBoundedBytes(absolute, stat, size);
  let contents;
  try {
    contents = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return [skippedFile(path, '[Non-text file omitted.]', 'is not valid UTF-8 text'), bytes.byteLength];
  }
  if (CONTROL_CHARACTERS.test(contents)) {
    return [
      skippedFile(path, '[Unsupported terminal control characters omitted.]', 'contains terminal control characters'),
      bytes.byteLength,
    ];
  }
  return [{ path, contents, utf8Valid: true }, bytes.byteLength];
}

export async function readInstalledEntryHeader(root, path) {
  const absolute = await managedPath(root, path);
  const stat = await exactStat(absolute);
  const size = Number(stat.size);
  const bytes = await readBoundedBytes(absolute, stat, Math.min(size, 16 * 1024));
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: bytes.length < size });
}

export async function readInstalledFiles(resource, root) {
  const canonicalRoot = await realpath(root);
  const paths = await installedPaths(resource, canonicalRoot);
  const files = [];
  let remainingBytes = INSTALLED_TOTAL_BYTE_LIMIT;
  for (const [index, path] of paths.entries()) {
    const [file, bytesRead] = await readInstalledFile(canonicalRoot, path, index, remainingBytes);
    files.push(file);
    remainingBytes -= bytesRead;
  }
  return files;
}
