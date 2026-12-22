import { randomBytes } from 'node:crypto';

import { installCatalogPlugin, removeCatalogPlugin, updateCatalogPlugin } from '@grasdouble/kitia-application/plugins';
import { inspectSource } from '@grasdouble/kitia-application/source-inspection';
import { createStandaloneInstallations } from '@grasdouble/kitia-node-adapters/installations';
import { resolveInventoryRoot } from '@grasdouble/kitia-node-adapters/inventory';

const routePath = '/api/installations';
const pluginOperations = { install: installCatalogPlugin, update: updateCatalogPlugin, remove: removeCatalogPlugin };
const standaloneOperations = ['install', 'update', 'uninstall'];

function errorResponse(error, status = 400) {
  return Response.json({ error: error.message }, { status });
}

function token() {
  return randomBytes(32).toString('base64url');
}

function pluginScope(operation, client, scope) {
  if (operation === 'update' && client === 'copilot') return 'user';
  return scope;
}

async function resolveResource(resourceLookup, id) {
  const resource = await resourceLookup.get(id);
  if (!resource) throw new Error('Catalog resource not found.');
  return resource;
}

async function reviewPlugin(body, ports, resource) {
  const inspected = await inspectSource(resource, {
    ref: resource.sourceRef,
    sourceInspection: ports.sourceInspection,
  });
  const targets = body.targets.map(({ client, scope }) => ({
    client,
    scope: pluginScope(body.operation, client, scope),
  }));
  return {
    resource,
    review: { resource, ref: inspected.ref, audit: inspected.audit },
    targets,
    scope: targets.map(({ scope }) => scope).join(', '),
    audit: inspected.audit,
  };
}

async function reviewStandalone(body, ports, resource) {
  const root = ports.resolveRoot(body.scope);
  const request = { operation: body.operation, resource, scope: body.scope, root, audit: true };
  const review = await ports.standalone.review(request);
  return { review, resource, scope: body.scope, audit: review.audit };
}

async function makeReview(body, ports) {
  const resource = await resolveResource(ports.resourceLookup, body.resourceId);
  validateBody(body, resource.kind);
  return resource.kind === 'plugin' ? reviewPlugin(body, ports, resource) : reviewStandalone(body, ports, resource);
}

async function handleReview(body, ports, reviews) {
  const snapshot = await makeReview(body, ports);
  const id = token();
  reviews.set(id, { ...snapshot, body });
  const { review, resource, scope, audit, targets } = snapshot;
  return Response.json({
    token: id,
    operation: body.operation,
    resource,
    scope,
    paths: review.paths ?? [],
    audit,
    targets,
  });
}

function applyStandalone(record, ports) {
  return ports.standalone.applyReview(record.review);
}

async function applyPlugin(record, consent, ports) {
  const { operation } = record.body;
  const run = pluginOperations[operation];
  const outcomes = await run(record.resource, record.review, record.targets, {
    marketplaceClients: ports.marketplaceClients,
    consent,
  });
  return outcomes.map(({ error, ...outcome }) => (error ? { ...outcome, error: error.message } : outcome));
}

async function handleApply(body, ports, reviews) {
  if (body.consent !== true) return errorResponse(new Error('Explicit confirmation consent is required.'), 400);
  const record = reviews.get(body.token);
  if (!record) return errorResponse(new Error('Unknown or expired review token.'), 404);
  reviews.delete(body.token);
  try {
    const result =
      record.resource.kind === 'plugin'
        ? await applyPlugin(record, body.consent, ports)
        : await applyStandalone(record, ports);
    return Response.json({ result });
  } catch (error) {
    const conflict = /changed since review|Installation destination already exists|lock changed since review/i.test(
      error.message,
    );
    return errorResponse(error, conflict ? 409 : 400);
  }
}

function handleCancel(body, reviews) {
  const deleted = reviews.delete(body.token);
  return Response.json({ cancelled: deleted }, { status: deleted ? 200 : 404 });
}

function validateBody(body, kind) {
  if (!body || typeof body !== 'object' || typeof body.operation !== 'string')
    throw new Error('Invalid lifecycle request.');
  if (kind === 'plugin' && !Object.hasOwn(pluginOperations, body.operation))
    throw new Error('Unsupported plugin operation.');
  if (kind !== 'plugin' && !standaloneOperations.includes(body.operation)) throw new Error('Unsupported operation.');
}

export function createInstallationRoute(ports) {
  const reviews = new Map();
  const resolveRoot = ports.resolveRoot ?? resolveInventoryRoot;
  const dependencies = {
    ...ports,
    resolveRoot,
    standalone: ports.standalone ?? createStandaloneInstallations({ source: ports.source }),
  };
  return async function handleInstallationRequest(request) {
    const url = new URL(request.url);
    if (url.pathname !== routePath) return new Response('Not found', { status: 404 });
    if (request.method !== 'POST' && request.method !== 'DELETE')
      return new Response('Method not allowed', { status: 405 });
    try {
      const body = await request.json();
      if (request.method === 'DELETE') return handleCancel(body, reviews);
      if (body.phase === 'apply') return await handleApply(body, dependencies, reviews);
      return await handleReview(body, dependencies, reviews);
    } catch (error) {
      return errorResponse(error);
    }
  };
}
