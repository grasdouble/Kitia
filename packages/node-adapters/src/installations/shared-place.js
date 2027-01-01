import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { managedPath, missing, pathParts } from './paths.js';

// The directory of a skill, or the one of any other path that is as deep.
const destinationOf = (path) => path.split('/').slice(0, 3).join('/');

function infoOf(path) {
  try {
    return statSync(path);
  } catch (error) {
    return missing(error);
  }
}

function nearestDirectory(path) {
  for (let current = path; ; current = dirname(current)) if (infoOf(current)?.isDirectory()) return current;
}

function filesBelow(directory) {
  const items = readdirSync(directory, { recursive: true, withFileTypes: true });
  return items.filter((item) => item.isFile()).map((item) => join(item.parentPath, item.name));
}

function filesInPlaceOf(trial, name) {
  let place = join(trial, name);
  if (infoOf(place)?.isDirectory()) return filesBelow(place);
  // A file can also be in the place of one of its directories.
  while (!infoOf(place)) place = dirname(place);
  return infoOf(place).isFile() ? [place] : [];
}

// The name that is already in the place of this one. Each file of the trial holds its own name, except the `._` ones that
// macOS adds on some disks.
function occupantOf(trial, name, names) {
  const contents = filesInPlaceOf(trial, name).map((file) => readFileSync(file, 'utf8'));
  return contents.find((other) => other !== name && names.includes(other));
}

function writeFailure(trial, name) {
  try {
    mkdirSync(dirname(join(trial, name)), { recursive: true });
    writeFileSync(join(trial, name), name, { flag: 'wx' });
    return undefined;
  } catch (error) {
    return error;
  }
}

function firstSharedPair(trial, names) {
  for (const name of names) {
    const failure = writeFailure(trial, name);
    const occupant = failure && occupantOf(trial, name, names);
    if (occupant) return [occupant, name];
    if (failure) throw failure;
  }
  return undefined;
}

function removeWritten(path) {
  try {
    rmSync(path, { recursive: true, force: true });
  } catch {
    // It holds another name, which is removed next. What stays makes the removal of the whole directory fail.
  }
}

// Each name goes as it was written, then its directories: macOS does not remove those of an exFAT disk as it lists them.
function removeTrial(trial, names) {
  for (const name of names) for (let path = name; path !== '.'; path = dirname(path)) removeWritten(join(trial, path));
  rmSync(trial, { recursive: true, force: true });
}

// Synchronous, so that nothing else of the process runs before the directory is removed: neither what it does at a
// signal nor its exit.
function tryNames(parent, names) {
  const trial = join(parent, `.kitia-names-${randomUUID()}`);
  mkdirSync(trial);
  try {
    return firstSharedPair(trial, names);
  } finally {
    removeTrial(trial, names);
  }
}

function sharedPairIn(directory, names, [first, second]) {
  try {
    return tryNames(directory, names);
  } catch (error) {
    const message = `Cannot check whether this disk can hold files with names as close as ${first} and ${second}: ${error.message}`;
    throw Object.assign(new Error(message, { cause: error }), { code: error.code });
  }
}

/**
 * Two of the paths that the disk of their destination cannot both hold, or undefined when it holds them all.
 *
 * Only the disk knows: the rule depends on its format, on the options of the volume and even on the directory. The names
 * are tried in a directory of their own, beside the files they would become, which is removed before this returns.
 */
export async function findSharedPlace(root, paths) {
  // A name is part of a path below: none may lead out of the trial.
  for (const path of paths) pathParts(path);
  for (const [destination, group] of Map.groupBy(paths, destinationOf)) {
    const directory = nearestDirectory(await managedPath(root, destination));
    const names = group.map((path) => path.slice(destination.length + 1));
    const pair = sharedPairIn(directory, names, group);
    if (pair) return pair.map((name) => `${destination}/${name}`);
  }
  return undefined;
}
