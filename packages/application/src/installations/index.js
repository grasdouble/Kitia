import {
  installationDestinations,
  localConflict,
  possiblySharedPaths,
  standaloneInstallPaths,
  validateInstallationTarget,
} from '@grasdouble/kitia-domain/installations';
import { assertSupportedInventory } from '@grasdouble/kitia-domain/inventory';

import { ownedRecord, verifiedCopies } from './ownership.js';

export async function reviewUpdate({ root, paths, kind, scope, client }, { files }) {
  const target = validateInstallationTarget({ kind, scope, client });
  return { ...target, paths, expected: await files.fingerprint(root, paths) };
}

export async function applyReviewedUpdate({ root, review, replacements }, { files }) {
  await files.replace(root, review.expected, replacements);
  return { updated: Object.keys(replacements) };
}

export async function installReviewedFiles({ root, review, replacements }, { files }) {
  if (Object.values(review.expected).some(Boolean)) throw localConflict('Installation destination already exists.');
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

export { inferDestinations, installedLockResource, standaloneDestinations } from './destinations.js';

function lockResource(lock, resource) {
  const own = (object, key) => (object && Object.hasOwn(object, key) ? object[key] : undefined);
  return own(own(own(lock.sources, resource.catalog), `${resource.kind}s`), resource.id);
}

function sourcePath(resource) {
  if (resource.kind === 'skill' || !resource.entry) return resource.path;
  return resource.path === '.' ? resource.entry : `${resource.path}/${resource.entry}`;
}

// The repository as its catalog names it. GitHub does not tell names apart by their case, and Kitia 5 does.
function repositoryName(value) {
  return /^(?:https:\/\/github\.com\/)?([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i.exec(value ?? '')?.[1] ?? value;
}

const sameRepository = (left, right) => repositoryName(left)?.toLowerCase() === repositoryName(right)?.toLowerCase();

function provenanceMatches(record, resource) {
  return (
    record &&
    sameRepository(record.source_repository, resource.sourceRepository) &&
    (record.source_path === resource.path || record.source_path === sourcePath(resource))
  );
}

function ensureLockShape(lock) {
  lock.lock_version ??= 1;
  if (lock.catalog == null || lock.catalog === 'kitia') lock.catalog = 'grasdouble/Kitia';
  lock.sources ??= {};
  return lock;
}

async function readSupportedLock(root, files) {
  const lock = ensureLockShape((await files.readLock(root)) ?? {});
  assertSupportedInventory(lock);
  return lock;
}

function setOwnership(lock, resource, source, fingerprints, previous = {}, replacements = {}) {
  const catalogs = (lock.sources[resource.catalog] ??= {});
  const entries = (catalogs[`${resource.kind}s`] ??= {});
  entries[resource.id] = {
    source_repository: repositoryName(resource.sourceRepository),
    source_path: sourcePath(resource),
    source_ref: source.sourceRef,
    ...ownershipMetadata(resource.kind, source, fingerprints, replacements, previous),
    ...licenseMetadata(resource, previous),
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

// Kept with the copies, which can outlive their catalog. A record written without it takes it from the next change.
function licenseMetadata({ licenseStatus }, { license_status: recorded }) {
  const license = licenseStatus ?? recorded;
  return license === undefined ? {} : { license_status: license };
}

// An empty collection is not kept: it says nothing.
function forgetRecord(lock, { catalog, kind, id }) {
  const collections = lock.sources[catalog];
  delete collections[`${kind}s`][id];
  if (!Object.keys(collections[`${kind}s`]).length) delete collections[`${kind}s`];
  if (!Object.keys(collections).length) delete lock.sources[catalog];
}

function keepTree(trees, path, tree) {
  if (tree) trees[path] = tree;
}

function skillTreeMetadata({ sourceTree, checkedTree }, fingerprints, replacements, previous) {
  const installed = {};
  const checked = {};
  for (const path of Object.keys(fingerprints)) {
    if (!/^[^/]+\/skills\/[^/]+\/SKILL\.md$/.test(path)) continue;
    const replaced = Object.hasOwn(replacements, path);
    keepTree(installed, path, replaced ? sourceTree : previous.installed_skill_trees?.[path]);
    keepTree(checked, path, replaced ? checkedTree : previous.checked_catalog_trees?.[path]);
  }
  return {
    ...(Object.keys(installed).length && { installed_skill_trees: installed }),
    ...(Object.keys(checked).length && { checked_catalog_trees: checked }),
    ...verifiedCopies('skill', fingerprints, replacements, previous),
  };
}

function ownershipMetadata(kind, source, fingerprints, replacements, previous) {
  if (kind === 'skill') return skillTreeMetadata(source, fingerprints, replacements, previous);
  if (kind !== 'instruction') return {};
  const applyTo = Object.values(replacements).find(({ applyTo }) => applyTo)?.applyTo ?? previous.apply_to;
  return applyTo === undefined ? {} : { apply_to: applyTo };
}

async function resourcePayload({ resource, scope, audit, ref }, operation, { source, files }) {
  validateResourceRequest(resource, scope);
  const sourceRef = ref ?? (await latestSkillRef(resource, source, operation));
  const inspection = await inspectResource(resource, source, sourceRef);
  // A symbolic link or a submodule has no content of its own to install.
  const installable = inspection.files.filter(({ skippedReason }) => !skippedReason);
  const replacements = buildReplacements(resource, installable, scope, files.prepareInstruction);
  return {
    sourceRef,
    sourceTree: inspection.sourceTree,
    replacements,
    audit: inspection.audit,
    auditBlocked: auditBlocksInstallation(resource, inspection.audit, audit),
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

function buildReplacements(resource, files, scope, prepareInstruction) {
  const targets = standaloneInstallPaths(resource, files, scope);
  if (resource.kind === 'instruction' && prepareInstruction) {
    const [[path]] = targets;
    const { contents } = replacementFor(resource, files, path);
    const { applyTo, render } = prepareInstruction(contents, path);
    return Object.fromEntries(
      targets.map(([, target]) => [target, { contents: render(target), executable: false, applyTo }]),
    );
  }
  return Object.fromEntries(targets.map(([path, target]) => [target, replacementFor(resource, files, path)]));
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

// The files that an operation can change without asking.
function ownedPaths(operation, replacements, previous) {
  if (operation === 'install') return Object.keys(replacements);
  const paths = Object.keys(previous.files ?? {});
  if (!paths.length) throw new Error('Installed resource has no owned files.');
  return paths;
}

// The tracked files whose content or permissions are not the installed ones.
function modifiedFiles(paths, expected, expectedExecutable, previous) {
  return paths.filter((path) => {
    const { sha256, executable } = previous.files?.[path] ?? {};
    const permissions = expectedExecutable[path];
    // A missing file is restored, or already removed.
    if (expected[path] === null) return false;
    return expected[path] !== sha256 || (permissions !== undefined && permissions !== executable);
  });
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
  source,
) {
  if (operation === 'uninstall') {
    return uninstallResource(request, files, lock, paths, expected, expectedExecutable);
  }
  const fingerprints = await files.replace(request.root, expected, replacements, expectedExecutable);
  const ownedFingerprints =
    operation === 'install' && previous
      ? {
          ...Object.fromEntries(otherCopies(request.resource, previous, replacements)),
          ...fingerprints,
        }
      : fingerprints;
  const removed = await removeStaleFiles(
    operation,
    request.root,
    files,
    paths,
    replacements,
    expected,
    expectedExecutable,
  );
  setOwnership(lock, request.resource, source, ownedFingerprints, previous, replacements);
  await files.writeLock(request.root, lock);
  return installationResult(operation, replacements, removed);
}

async function uninstallResource(request, files, lock, paths, expected, expectedExecutable) {
  const { root, resource } = request;
  await files.remove(root, expected, expectedExecutable);
  forgetRecord(lock, resource);
  await files.writeLock(root, lock);
  return { removed: paths };
}

const directoryOfSkill = (path) => path.split('/').slice(0, 3).join('/');

// The recorded files that an installation leaves alone: those of the copies that it does not write.
function otherCopies({ kind }, previous, replacements) {
  const written = new Set(Object.keys(replacements).map(kind === 'skill' ? directoryOfSkill : (path) => path));
  return Object.entries(previous.files ?? {})
    .filter(([path]) => !written.has(kind === 'skill' ? directoryOfSkill(path) : path))
    .map(([path, { sha256 }]) => [path, sha256]);
}

// An agent or an instruction that is already there as the catalog has it: it only has to be recorded. So is a file of a
// skill that an older inventory holds without a proof.
function identicalFiles({ kind }, { replacements, expected, expectedExecutable, unproven }, files) {
  if (!files.digest) return [];
  return Object.entries(replacements)
    .filter(([path]) => kind !== 'skill' || unproven.includes(path))
    .filter(
      ([path, { contents, executable }]) =>
        expected[path] === files.digest(contents) && [undefined, executable].includes(expectedExecutable[path]),
    )
    .map(([path]) => path);
}

// The local files that an operation would replace without having installed them as they are.
function occupiedDestinations(
  operation,
  { kind },
  { previous, replacements, expected, expectedExecutable, identical },
) {
  const occupied = Object.keys(replacements).filter((path) => expected[path] !== null && !identical.includes(path));
  const isTracked = (path) => Object.hasOwn(previous?.files ?? {}, path);
  if (operation === 'update') return occupied.filter((path) => !isTracked(path));
  // A skill is a directory, which is never adopted.
  if (kind === 'skill') return occupied;
  const modified = modifiedFiles(occupied.filter(isTracked), expected, expectedExecutable, previous);
  return occupied.filter((path) => !isTracked(path) || modified.includes(path));
}

function reviewDestinations(operation, { resource, force }, state, files) {
  if (operation === 'uninstall') return { identical: [], occupied: [] };
  const identical = identicalFiles(resource, state, files);
  const occupied = occupiedDestinations(operation, resource, { ...state, identical });
  validateDestinations(operation, occupied, force);
  return { identical, occupied };
}

function validateDestinations(operation, paths, force) {
  if (!paths.length || force) return;
  throw localConflict(
    `Installation destination already exists: ${paths[0]}. Review it and pass --force to replace it.`,
    operation === 'update' ? { reviewConflict: true, paths } : { paths },
  );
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

// Installing again every tracked copy of a resource at another revision is an update to that revision. A skill needs
// `--force`, as its directory exists.
function installsOtherRevision(record, { resource, scope, force, ref }) {
  if (!record || !resource.destinations || !provenanceMatches(record, resource)) return false;
  if (resource.kind === 'skill' && !force) return false;
  if (record.source_ref?.toLowerCase() === (ref ?? resource.sourceRef)?.toLowerCase()) return false;
  return selectsEveryCopy(record, resource, scope);
}

function selectsEveryCopy(record, resource, scope) {
  const selected = installationDestinations(resource, scope).filter(({ id }) => resource.destinations.includes(id));
  const isSelected = (file) =>
    selected.some(({ path }) =>
      resource.kind === 'skill' ? file.startsWith(path.slice(0, -'SKILL.md'.length)) : file === path,
    );
  return Object.keys(record.files).every(isSelected);
}

export async function reviewCatalogResourceLifecycle({ operation, ...request }, ports) {
  validateOperation(operation);
  const { lock, previous: recorded } = await readResourceLock(request, ports.files);
  if (operation !== 'install' || !installsOtherRevision(recorded, request))
    return reviewOperation(operation, request, { lock, recorded }, ports);
  const ref = request.ref ?? request.resource.sourceRef;
  return reviewOperation('update', { ...request, ref }, { lock, recorded }, ports);
}

async function reviewOperation(operation, request, { lock, recorded }, { source, files }) {
  const payload = operation === 'uninstall' ? null : await resourcePayload(request, operation, { source, files });
  validateResourceOwnership(operation, recorded, request);
  if (operation === 'install') validateSingleCatalog(lock, request.resource);
  const { record: previous, ...ownership } = await recordFor(operation, request, recorded, { source, files });
  if (operation === 'install') validateSharedPin(previous, payload.sourceRef);
  const replacements = payload?.replacements;
  await validateDistinctPlaces(request.root, replacements, files);
  const paths = ownedPaths(operation, replacements, previous);
  const reviewPaths = lifecycleReviewPaths(operation, paths, replacements);
  const expected = await files.fingerprint(request.root, reviewPaths);
  const expectedExecutable = files.executable ? await files.executable(request.root, reviewPaths) : {};
  const state = { previous, replacements, expected, expectedExecutable, unproven: ownership.unproven };
  const modified = await verifyReviewOwnership(operation, paths, state, request, files);
  const { identical, occupied } = reviewDestinations(operation, request, state, files);
  modified.push(...occupied);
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
    modified,
    { kept: keptPaths(recorded, { operation, resource: request.resource, paths, replacements }), identical },
  );
}

function validateOperation(operation) {
  if (!['install', 'update', 'uninstall'].includes(operation)) throw new Error(`Unsupported operation: ${operation}`);
}

async function readResourceLock(request, files) {
  const lock = await readSupportedLock(request.root, files);
  return { lock, previous: lockResource(lock, request.resource) };
}

function validateAdditionalInstall(previous, { resource, scope }) {
  if (!previous) return;
  if (!resource.destinations) throw new Error('Resource is already installed.');
  if (provenanceMatches(previous, resource) || replacesOtherSource(previous, resource, scope)) return;
  throw localConflict('Resource is already installed from different source provenance.');
}

// The files of another source are then local ones like any other.
function replacesOtherSource(previous, resource, scope) {
  return resource.kind !== 'skill' && selectsEveryCopy(previous, resource, scope);
}

function validateSharedPin(previous, sourceRef) {
  if (previous?.source_ref && previous.source_ref.toLowerCase() !== sourceRef.toLowerCase()) {
    throw new Error('Cannot add a destination at a different revision; update the tracked copies first.');
  }
}

// A copy of the record that only holds what the catalog shipped, for the operations that replace or remove files.
function recordFor(operation, { resource, root }, record, ports) {
  if (operation === 'install')
    return { record: provenanceMatches(record, resource) ? record : undefined, unproven: [] };
  return ownedRecord({ resource, root, record }, ports);
}

// The recorded files that stay on disk, and leave the lock.
function keptPaths(recorded, { operation, resource, paths, replacements }) {
  const others =
    operation === 'install' && recorded ? otherCopies(resource, recorded, replacements).map(([path]) => path) : [];
  const changed = new Set([...paths, ...Object.keys(replacements ?? {}), ...others]);
  return Object.keys(recorded?.files ?? {}).filter((path) => !changed.has(path));
}

// The same identifier from two catalogs would write to the same places.
function validateSingleCatalog(lock, { catalog, kind, id }) {
  const other = Object.keys(lock.sources).find((name) => name !== catalog && lock.sources[name][`${kind}s`]?.[id]);
  if (other === undefined) return;
  throw localConflict(
    `${kind} ${id} is already installed from catalog ${other}; uninstall it before installing this one.`,
  );
}

function validateResourceOwnership(operation, previous, request) {
  if (operation === 'install') {
    validateAdditionalInstall(previous, request);
    return;
  }
  if (!provenanceMatches(previous, request.resource)) {
    throw localConflict('Installed resource provenance does not match the catalog resource.');
  }
}

function lifecycleReviewPaths(operation, paths, replacements) {
  return operation === 'update' ? [...new Set([...paths, ...Object.keys(replacements)])] : paths;
}

// Two files of the catalog that the disk gives one place: one of them would be lost. This is not a local conflict, as
// `--force` could not keep both either.
async function validateDistinctPlaces(root, replacements, files) {
  const candidates = possiblySharedPaths(Object.keys(replacements ?? {}));
  const pair = candidates.length ? await files.findSharedPlace(root, candidates) : undefined;
  if (!pair) return;
  const [first, second] = pair;
  const sameText = first.normalize() === second.normalize() ? ' Their names only differ by their Unicode form.' : '';
  throw new Error(
    `This disk cannot hold both ${first} and ${second}: one would replace the other.${sameText} The catalog has to rename one of them.`,
  );
}

// Earlier versions installed such names: the file then has the content that was recorded for the other one.
async function isInstalledTwin(root, path, { previous, expected, expectedExecutable }, files) {
  const holdsIt = ([other, { sha256, executable }]) =>
    other !== path &&
    sha256 === expected[path] &&
    [undefined, executable].includes(expectedExecutable[path]) &&
    possiblySharedPaths([path, other]).length > 0;
  for (const [other] of Object.entries(previous.files).filter(holdsIt))
    if (await files.isSameFile(root, path, other)) return true;
  return false;
}

async function verifyReviewOwnership(operation, paths, state, { root, force }, files) {
  if (operation === 'install') return [];
  const modified = [];
  for (const path of modifiedFiles(paths, state.expected, state.expectedExecutable, state.previous))
    if (!(await isInstalledTwin(root, path, state, files))) modified.push(path);
  if (modified.length && !force) {
    throw localConflict(`Installed file was modified: ${modified[0]}`, { reviewConflict: true, paths: modified });
  }
  return modified;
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
  modified,
  { kept, identical },
) {
  return {
    operation,
    request,
    sourceRef: payload?.sourceRef ?? request.resource.sourceRef ?? previous?.source_ref,
    ...(payload?.sourceTree && { sourceTree: payload.sourceTree }),
    ...checkedTreeMetadata(operation, request, payload),
    lockSnapshot: JSON.stringify(lock),
    previous,
    paths,
    expected,
    expectedExecutable,
    replacements,
    modified,
    kept,
    // Already as the catalog has them.
    identical,
    audit: payload?.audit,
    auditBlocked: payload?.auditBlocked ?? false,
  };
}

function checkedTreeMetadata(operation, request, payload) {
  const tree = request.resource.source_tree;
  if (operation === 'update' && !request.ref && payload?.sourceTree && tree !== payload.sourceTree && tree) {
    return { checkedTree: tree };
  }
  return {};
}

export async function applyReviewedCatalogResourceLifecycle(review, { files }) {
  if (review.auditBlocked) throw new Error('Standalone resource audit blocks this installation.');
  const { operation, request, previous, paths, expected, expectedExecutable, replacements } = review;
  const lock = await readSupportedLock(request.root, files);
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
    review,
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
