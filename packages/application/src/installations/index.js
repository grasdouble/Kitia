import { standaloneInstallPaths, validateInstallationTarget } from '@grasdouble/kitia-domain/installations';

export async function reviewUpdate({ root, paths, kind, scope, client }, { files }) {
  const target = validateInstallationTarget({ kind, scope, client });
  return { ...target, paths, expected: await files.fingerprint(root, paths) };
}

export async function applyReviewedUpdate({ root, review, replacements }, { files }) {
  await files.replace(root, review.expected, replacements);
  return { updated: Object.keys(replacements) };
}

export async function installReviewedFiles({ root, review, replacements }, { files }) {
  if (Object.values(review.expected).some(Boolean)) throw new Error('Installation destination already exists.');
  await files.replace(root, review.expected, replacements);
  return { installed: Object.keys(replacements) };
}

export async function reviewRemoval(request, ports) {
  return reviewUpdate(request, ports);
}

export async function removeReviewedFiles({ root, review }, { files }) {
  await files.remove(root, review.expected);
  return { removed: Object.keys(review.expected) };
}

function lockResource(lock, resource) {
  return lock.sources?.[resource.catalog]?.[`${resource.kind}s`]?.[resource.id];
}

function provenanceMatches(record, resource) {
  return record && record.source_repository === resource.sourceRepository && record.source_path === resource.path;
}

function ensureLockShape(lock) {
  lock.lock_version ??= 1;
  lock.catalog ??= 'kitia';
  lock.sources ??= {};
  return lock;
}

function setOwnership(lock, resource, sourceRef, fingerprints, previous = {}, replacements = {}) {
  const catalogs = (lock.sources[resource.catalog] ??= {});
  const entries = (catalogs[`${resource.kind}s`] ??= {});
  entries[resource.id] = {
    source_repository: resource.sourceRepository,
    source_path: resource.path,
    source_ref: sourceRef,
    files: Object.fromEntries(
      Object.entries(fingerprints).map(([path, sha256]) => [
        path,
        {
          sha256,
          executable: replacements[path]?.executable ?? previous.files?.[path]?.executable ?? false,
        },
      ]),
    ),
  };
}

async function resourcePayload(resource, scope, source, operation, auditRequested) {
  validateResourceRequest(resource, scope);
  const sourceRef = await latestSkillRef(resource, source, operation);
  const inspection = await inspectResource(resource, source, sourceRef);
  const replacements = buildReplacements(resource, inspection.files);
  return {
    sourceRef,
    replacements,
    audit: inspection.audit,
    auditBlocked: auditBlocksInstallation(resource, inspection.audit, auditRequested),
  };
}

function validateResourceRequest(resource, scope) {
  validateInstallationTarget({ kind: resource.kind, scope });
  if (
    !resource.catalog ||
    !resource.id ||
    !resource.sourceRepository ||
    !resource.sourceRef ||
    !resource.path ||
    !resource.entry
  ) {
    throw new Error('Incomplete pinned catalog resource.');
  }
}

async function inspectResource(resource, source, sourceRef) {
  const inspection = await source.inspect(resource, sourceRef);
  if (!inspection || inspection.ref !== sourceRef || !Array.isArray(inspection.files)) {
    throw new Error('Catalog source did not return the requested revision.');
  }
  return inspection;
}

function buildReplacements(resource, files) {
  const targets = standaloneInstallPaths(resource, files);
  return Object.fromEntries(
    targets.map(([sourcePath, target]) => [target, replacementFor(resource, files, sourcePath)]),
  );
}

function replacementFor(resource, files, sourcePath) {
  const file = files.find(({ path }) => path === sourcePath);
  const contents = file?.contentsBytes ?? file?.contents;
  if (!file || (typeof contents !== 'string' && !Buffer.isBuffer(contents))) {
    throw new Error(`Invalid catalog file: ${sourcePath}`);
  }
  return {
    contents: Buffer.isBuffer(contents) ? contents : Buffer.from(contents),
    executable: resource.kind === 'skill' && Boolean(file.executable),
  };
}

function auditBlocksInstallation(resource, audit, auditRequested) {
  return auditRequested && resource.kind !== 'plugin' && (!audit?.complete || audit.findings?.length > 0);
}

async function latestSkillRef(resource, source, operation) {
  if (resource.kind !== 'skill' || operation !== 'update') return resource.sourceRef;
  const latest = await source.latest(resource);
  if (!latest?.ref) throw new Error('No upstream skill revision is available.');
  return latest.ref;
}

function ownedPaths(operation, replacements, previous) {
  const paths = operation === 'install' ? Object.keys(replacements) : Object.keys(previous.files ?? {});
  if (!paths.length) throw new Error('Installed resource has no owned files.');
  return paths;
}

function verifyOwnedFiles(expected, expectedExecutable, previous) {
  for (const [path, fingerprint] of Object.entries(expected)) {
    if (
      fingerprint !== previous.files?.[path]?.sha256 ||
      (expectedExecutable[path] !== undefined && expectedExecutable[path] !== previous.files?.[path]?.executable)
    ) {
      throw new Error(`Installed file was modified: ${path}`);
    }
  }
}

async function applyLifecycle(
  operation,
  request,
  files,
  lock,
  previous,
  paths,
  expected,
  expectedExecutable,
  replacements,
  sourceRef,
) {
  if (operation === 'uninstall') {
    return uninstallResource(request, files, lock, paths, expected, expectedExecutable);
  }
  validateDestinations(operation, previous, replacements, expected);
  const fingerprints = await files.replace(request.root, expected, replacements, expectedExecutable);
  const removed = await removeStaleFiles(
    operation,
    request.root,
    files,
    paths,
    replacements,
    expected,
    expectedExecutable,
  );
  setOwnership(lock, request.resource, sourceRef, fingerprints, previous, replacements);
  await files.writeLock(request.root, lock);
  return installationResult(operation, replacements, removed);
}

async function uninstallResource(request, files, lock, paths, expected, expectedExecutable) {
  const { root, resource } = request;
  await files.remove(root, expected, expectedExecutable);
  delete lock.sources[resource.catalog][`${resource.kind}s`][resource.id];
  await files.writeLock(root, lock);
  return { removed: paths };
}

function validateDestinations(operation, previous, replacements, expected) {
  if (operation === 'install' && Object.values(expected).some(Boolean)) {
    throw new Error('Installation destination already exists.');
  }
  if (operation !== 'update') return;
  for (const path of Object.keys(replacements)) {
    if (!Object.hasOwn(previous.files, path) && expected[path] !== null) {
      throw new Error(`Installation destination already exists: ${path}`);
    }
  }
}

async function removeStaleFiles(operation, root, files, paths, replacements, expected, expectedExecutable) {
  const removed = operation === 'update' ? paths.filter((path) => !Object.hasOwn(replacements, path)) : [];
  if (removed.length) {
    await files.remove(
      root,
      Object.fromEntries(removed.map((path) => [path, expected[path]])),
      Object.fromEntries(removed.map((path) => [path, expectedExecutable[path]])),
    );
  }
  return removed;
}

function installationResult(operation, replacements, removed) {
  return { [operation === 'install' ? 'installed' : 'updated']: [...Object.keys(replacements), ...removed] };
}

export async function reviewCatalogResourceLifecycle({ operation, ...request }, { source, files }) {
  validateOperation(operation);
  const payload =
    operation === 'uninstall'
      ? null
      : await resourcePayload(request.resource, request.scope, source, operation, request.audit);
  const { lock, previous } = await readResourceLock(request, files);
  validateResourceOwnership(operation, previous, request.resource);
  const replacements = payload?.replacements;
  const paths = ownedPaths(operation, replacements, previous);
  const reviewPaths = lifecycleReviewPaths(operation, paths, replacements);
  const expected = await files.fingerprint(request.root, reviewPaths);
  const expectedExecutable = files.executable ? await files.executable(request.root, reviewPaths) : {};
  verifyReviewOwnership(operation, paths, expected, expectedExecutable, previous);
  return createLifecycleReview(
    operation,
    request,
    payload,
    lock,
    previous,
    reviewPaths,
    expected,
    expectedExecutable,
    replacements,
  );
}

function validateOperation(operation) {
  if (!['install', 'update', 'uninstall'].includes(operation)) throw new Error(`Unsupported operation: ${operation}`);
}

async function readResourceLock(request, files) {
  const lock = ensureLockShape((await files.readLock(request.root)) ?? {});
  return { lock, previous: lockResource(lock, request.resource) };
}

function validateResourceOwnership(operation, previous, resource) {
  if (operation === 'install' && previous) throw new Error('Resource is already installed.');
  if (operation !== 'install' && !provenanceMatches(previous, resource)) {
    throw new Error('Installed resource provenance does not match the catalog resource.');
  }
}

function lifecycleReviewPaths(operation, paths, replacements) {
  return operation === 'update' ? [...new Set([...paths, ...Object.keys(replacements)])] : paths;
}

function verifyReviewOwnership(operation, paths, expected, expectedExecutable, previous) {
  if (operation === 'install') return;
  verifyOwnedFiles(
    Object.fromEntries(paths.map((path) => [path, expected[path]])),
    Object.fromEntries(paths.map((path) => [path, expectedExecutable[path]])),
    previous,
  );
}

function createLifecycleReview(
  operation,
  request,
  payload,
  lock,
  previous,
  paths,
  expected,
  expectedExecutable,
  replacements,
) {
  return {
    operation,
    request,
    sourceRef: payload?.sourceRef ?? request.resource.sourceRef,
    lockSnapshot: JSON.stringify(lock),
    previous,
    paths,
    expected,
    expectedExecutable,
    replacements,
    audit: payload?.audit,
    auditBlocked: payload?.auditBlocked ?? false,
  };
}

export async function applyReviewedCatalogResourceLifecycle(review, { files }) {
  if (review.auditBlocked) throw new Error('Standalone resource audit blocks this installation.');
  const { operation, request, sourceRef, previous, paths, expected, expectedExecutable, replacements } = review;
  const lock = ensureLockShape((await files.readLock(request.root)) ?? {});
  if (JSON.stringify(lock) !== review.lockSnapshot) throw new Error('Installation lock changed since review.');
  return applyLifecycle(
    operation,
    request,
    files,
    lock,
    previous,
    paths,
    expected,
    expectedExecutable,
    replacements,
    sourceRef,
  );
}

async function lifecycle(request, ports, operation) {
  const review = await reviewCatalogResourceLifecycle({ ...request, operation }, ports);
  return applyReviewedCatalogResourceLifecycle(review, ports);
}

export function installCatalogResource(request, ports) {
  return lifecycle(request, ports, 'install');
}

export function updateCatalogResource(request, ports) {
  return lifecycle(request, ports, 'update');
}

export function uninstallCatalogResource(request, ports) {
  return lifecycle(request, ports, 'uninstall');
}
