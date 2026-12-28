import { createHash, randomUUID } from 'node:crypto';

import {
  inferDestinations,
  installedLockResource,
  standaloneDestinations,
} from '@grasdouble/kitia-application/installations';
import {
  applyReviewedUnmanagedArtifactRemoval,
  reviewUnmanagedArtifactRemoval,
} from '@grasdouble/kitia-application/inventory';

import { createStandaloneInstallations } from '../installations/index.js';
import { createInstalledInventoryReader } from '../inventory/index.js';

const reviewLifetime = 5 * 60_000;

function entryForInstallation(source, request) {
  const destinations = request.destinations ?? standaloneDestinations[source.kind]?.slice(0, 1);
  if (
    !Array.isArray(destinations) ||
    destinations.length === 0 ||
    !destinations.every((name) => standaloneDestinations[source.kind]?.includes(name))
  ) {
    throw new Error('Choose a supported installation destination.');
  }
  return { ...source, destinations };
}

function sameIndexedResource(installed, source) {
  return installed.kind === source.kind && installed.id === source.id && installed.catalog === source.catalog;
}

async function selectLifecycleResource(request, resources) {
  const { operation, id, scope, installedId, ref } = request;
  if (operation === 'uninstall')
    return { resource: installedLockResource(await resources.installed(id, scope)), operation };
  const source = await resources.indexed(id);
  if (operation === 'install') {
    const installed = ref ? await resources.installedForSource(source, scope) : undefined;
    if (!installed) return { resource: entryForInstallation(source, request), operation };
    return { resource: { ...source, destinations: inferDestinations(installed) }, operation: 'update' };
  }
  if (operation !== 'update') throw new Error('Unsupported standalone operation.');
  const installed = await resources.installed(installedId, scope);
  if (!installed.managed || !sameIndexedResource(installed, source))
    throw new Error('The selected copy is not managed by this catalog.');
  return { resource: { ...source, destinations: inferDestinations(installed) }, operation };
}

// Whether an update would leave every file as it is.
function changesNothing({ operation, replacements, expected, expectedExecutable }) {
  if (operation !== 'update') return false;
  const files = Object.entries(replacements);
  if (files.length !== Object.values(expected).filter(Boolean).length) return false;
  return files.every(
    ([path, { contents, executable }]) =>
      createHash('sha256').update(contents).digest('hex') === expected[path] &&
      [undefined, executable].includes(expectedExecutable[path]),
  );
}

function publicReview(token, review) {
  const { resource, scope } = review.request;
  return {
    token,
    resource,
    scope,
    ref: review.sourceRef,
    paths: review.paths,
    audit: review.audit,
    auditBlocked: review.auditBlocked,
    // What a forced update replaces.
    modified: review.modified,
    unchanged: changesNothing(review),
  };
}

function takeReview(reviews, token) {
  const entry = reviews.get(token);
  reviews.delete(token);
  if (!entry || entry.expires < Date.now())
    throw new Error('Review expired. Review the current files before confirming again.');
  return entry;
}

function rememberReview(reviews, details) {
  const token = randomUUID();
  for (const [id, entry] of reviews) {
    if (entry.expires < Date.now()) reviews.delete(id);
  }
  if (reviews.size >= 32) throw new Error('Too many active reviews. Cancel a review before retrying.');
  reviews.set(token, { ...details, expires: Date.now() + reviewLifetime });
  return token;
}

function reportingSource(source, report) {
  if (!report) return source;
  return {
    ...source,
    inspect: (resource, ref) =>
      source.inspect(resource, ref, report).catch((error) => {
        // Tells a source that could not be read from the other failures of a review.
        throw Object.assign(error, { unreadSource: true });
      }),
  };
}

const validatingSteps = {
  install: 'Validating resource and installation target...',
  update: 'Validating installed resource and local file state...',
};

async function prepareLifecycle(request, { resources, resolveRoot, sourceFor }, report) {
  const root = resolveRoot(request.scope);
  const validating = validatingSteps[request.operation];
  if (validating) report?.(validating);
  const selected = await selectLifecycleResource(request, resources);
  if (selected.operation !== 'uninstall') report?.('Retrieving the pinned resource...');
  const source = reportingSource(sourceFor(selected.resource), report);
  const lifecycle = createStandaloneInstallations({ source });
  const ref = request.ref;
  if (ref !== undefined && !/^[\da-f]{40,64}$/i.test(ref)) throw new Error('Invalid catalog revision.');
  const force = request.force === true && selected.operation === 'update';
  const review = await lifecycle.review({ ...selected, root, scope: request.scope, ref, audit: true, force });
  return { lifecycle, review };
}

function applyingStep({ operation, request: { resource } }) {
  if (operation === 'uninstall') return 'Removing tracked files...';
  if (resource.kind !== 'skill') return 'Updating installed files...';
  const verb = operation === 'install' ? 'Installing' : 'Updating';
  return `${verb} ${resource.id} for ${resource.destinations.join(', ')}...`;
}

function reviewFingerprint({ sourceRef, expected, expectedExecutable, previous }) {
  return JSON.stringify([sourceRef, expected, expectedExecutable, previous]);
}

async function applyBulkItem({ lifecycle, review }) {
  const id = review.request.resource.id;
  try {
    const fresh = await lifecycle.review({ ...review.request, operation: 'update' });
    if (reviewFingerprint(fresh) !== reviewFingerprint(review)) throw new Error('Installation changed since review.');
    return { id, ...(await lifecycle.applyReview(fresh)) };
  } catch (error) {
    return { id, error: error.message };
  }
}

async function applyReviewedBulk(items) {
  const result = [];
  for (const item of items) result.push(await applyBulkItem(item));
  return result;
}

async function reviewBulk({ scope, resources: selected }, ports) {
  const { resources } = ports;
  const { resources: current } = await resources.inventory({ scope });
  const eligible = current.filter(({ kind, updateAvailable }) => kind === 'skill' && updateAvailable);
  if (!Array.isArray(selected) || !selected.length || selected.length > eligible.length)
    throw new Error('No matching skill updates.');
  const ids = new Set(eligible.map(({ key }) => key));
  const requests = selected.map(({ id, installedId }) => {
    if (!ids.delete(installedId)) throw new Error('Skill update is no longer available.');
    return { id, installedId, scope, operation: 'update' };
  });
  return Promise.all(requests.map((request) => prepareLifecycle(request, ports)));
}

export function createDashboardReviews({ resources, resolveRoot, sourceFor }) {
  const reviews = new Map();
  const unmanagedArtifacts = createStandaloneInstallations();
  const installedInventory = createInstalledInventoryReader({ rootForScope: resolveRoot });
  const ports = { resources, resolveRoot, sourceFor };
  return {
    // `report` receives each step of a review or of an operation as it starts.
    async review(request, report) {
      if (request.operation === 'bulk') {
        const items = await reviewBulk(request, ports);
        const token = rememberReview(reviews, { apply: () => applyReviewedBulk(items) });
        return {
          token,
          scope: request.scope,
          resource: { name: `${items.length} skill updates` },
          paths: items.flatMap(({ review }) => review.paths),
        };
      }
      const { lifecycle, review } = await prepareLifecycle(request, ports, report);
      const token = rememberReview(reviews, {
        step: applyingStep(review),
        apply: () => lifecycle.applyReview(review),
      });
      return publicReview(token, review);
    },
    async reviewRemoval({ id, scope }) {
      const root = resolveRoot(scope);
      const resource = await resources.installed(id, scope);
      const review = await reviewUnmanagedArtifactRemoval(
        { scope, root, kind: resource.kind, id: resource.id },
        { installedInventory, unmanagedArtifacts },
      );
      const details = { resource, scope, paths: review.paths };
      const token = rememberReview(reviews, {
        details,
        confirmRemoval: true,
        step: 'Removing unmanaged files...',
        apply: () => applyReviewedUnmanagedArtifactRemoval(review, { unmanagedArtifacts }),
      });
      return { ...details, token };
    },
    confirmRemoval({ token, confirmed }) {
      if (confirmed !== true) throw new Error('Explicit confirmation is required.');
      const entry = takeReview(reviews, token);
      if (!entry.confirmRemoval) throw new Error('Not an unmanaged removal review.');
      return { ...entry.details, token: rememberReview(reviews, { step: entry.step, apply: entry.apply }) };
    },
    async apply({ token, confirmed }, report) {
      if (confirmed !== true) throw new Error('Explicit confirmation is required.');
      const entry = takeReview(reviews, token);
      if (entry.confirmRemoval) throw new Error('Unmanaged removal requires a second confirmation.');
      if (entry.step) report?.(entry.step);
      return entry.apply();
    },
    cancel({ token }) {
      reviews.delete(token);
      return null;
    },
  };
}
