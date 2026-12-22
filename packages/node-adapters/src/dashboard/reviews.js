import { randomUUID } from 'node:crypto';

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

async function prepareLifecycle(request, { resources, resolveRoot, sourceFor }) {
  const root = resolveRoot(request.scope);
  const selected = await selectLifecycleResource(request, resources);
  const lifecycle = createStandaloneInstallations({ source: sourceFor(selected.resource) });
  const ref = request.ref;
  if (ref !== undefined && !/^[\da-f]{40,64}$/i.test(ref)) throw new Error('Invalid catalog revision.');
  const force = request.force === true && selected.operation === 'update';
  const review = await lifecycle.review({ ...selected, root, scope: request.scope, ref, audit: true, force });
  return { lifecycle, review };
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
    async review(request) {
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
      const { lifecycle, review } = await prepareLifecycle(request, ports);
      const token = rememberReview(reviews, { apply: () => lifecycle.applyReview(review) });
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
        apply: () => applyReviewedUnmanagedArtifactRemoval(review, { unmanagedArtifacts }),
      });
      return { ...details, token };
    },
    confirmRemoval({ token, confirmed }) {
      if (confirmed !== true) throw new Error('Explicit confirmation is required.');
      const entry = takeReview(reviews, token);
      if (!entry.confirmRemoval) throw new Error('Not an unmanaged removal review.');
      return { ...entry.details, token: rememberReview(reviews, { apply: entry.apply }) };
    },
    async apply({ token, confirmed }) {
      if (confirmed !== true) throw new Error('Explicit confirmation is required.');
      const entry = takeReview(reviews, token);
      if (entry.confirmRemoval) throw new Error('Unmanaged removal requires a second confirmation.');
      return entry.apply();
    },
    cancel({ token }) {
      reviews.delete(token);
      return null;
    },
  };
}
