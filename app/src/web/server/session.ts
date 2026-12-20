import { randomBytes, timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';

import { readCatalogMarketplaces, readCatalogPlugins } from '../../application/catalog-plugins.js';
import type { CatalogResourceSelector } from '../../application/catalog-preview.js';
import {
  contributionDestinations,
  contributionOptions,
  reviewContribution,
  submitContribution,
  type ContributionRequest,
  type ContributionSelector,
  type ContributionSubmission,
} from '../../application/contribution.js';
import type { InventoryMutation, InventoryMutationRetry } from '../../application/inventory-mutation.js';
import type { InstalledResourceSelector } from '../../application/inventory-preview.js';
import {
  prepareMarketplaceRegistration,
  type PreparedMarketplaceRegistration,
} from '../../application/marketplace-registration.js';
import { hasSeenOnboarding, markOnboardingComplete } from '../../application/onboarding.js';
import {
  readPluginContributionRequest,
  type PreparedPluginContribution,
} from '../../application/plugin-contribution.js';
import { inspectCatalogPlugin, listCatalogPluginRevisions } from '../../application/plugin-preview.js';
import {
  createPluginManager,
  readPluginRequest,
  type AppliedPlugin,
  type PreparedPlugin,
} from '../../application/plugins.js';
import type { ResourceActionResult } from '../../application/resource-actions.js';
import { manualUpdateInstructions, prepareSelfUpdate } from '../../application/self-update.js';
import type { InstallationTargets, InventoryWorkspace } from '../../application/snapshot.js';
import { checkInstalledVersion } from '../../application/version-check.js';
import { runOperation } from '../../application/worker-client.js';
import {
  installationDestinationIds,
  isInstallationDestination,
  type InstallationDestination,
} from '../../core/installations/destinations.js';
import { isPluginClient, type PluginScope } from '../../core/plugins/model.js';
import { CatalogError, type ResourceKind } from '../../core/resources/model.js';
import type { SessionInfo, VersionStatus } from '../maintenance-contract.js';
import { readCatalogCommand, runCatalogCommand } from './catalog-management.js';

const host = '127.0.0.1';
const headers = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

function sendJson(response: ServerResponse, status: number, body: object) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}

async function resolveDirectory(directory: string) {
  const resolved = await realpath(directory);
  if (!(await stat(resolved)).isDirectory()) throw new Error(`Not a directory: ${directory}`);
  return resolved;
}

const localPreviewRoute = '/api/inventory/preview?';
const catalogPreviewRoute = '/api/catalog/preview?';
const catalogPluginPreviewRoute = '/api/catalog/plugin-preview?';
const catalogPluginRevisionsRoute = '/api/catalog/plugin-revisions?';
const catalogRevisionsRoute = '/api/catalog/revisions?';
const catalogInstallRoute = '/api/catalog/install?';
const catalogPluginsRoute = '/api/catalog/plugins';
const pluginMarketplacesRoute = '/api/plugins/marketplaces';
const pluginPreviewRoute = '/api/plugins/preview?';
const inventoryActionRoute = '/api/inventory/action?';
const inventoryUpdatesRoute = '/api/inventory/update-skills';
const inventoryActions: readonly InventoryMutation[] = ['update', 'uninstall', 'remove-unmanaged'];

function resourceIdentity(params: URLSearchParams) {
  const catalog = params.get('catalog');
  const kind = params.get('kind');
  const id = params.get('id');
  if (catalog === null || !id || (kind !== 'skill' && kind !== 'agent' && kind !== 'instruction')) return undefined;
  return { catalog, kind, id } as const;
}

function installedSelector(params: URLSearchParams): InstalledResourceSelector | undefined {
  const identity = resourceIdentity(params);
  const scope = params.get('scope');
  const managed = params.get('managed');
  if (!identity || (scope !== 'project' && scope !== 'user') || (managed !== 'true' && managed !== 'false'))
    return undefined;
  return { ...identity, scope, managed: managed === 'true' };
}

function catalogSelector(params: URLSearchParams): CatalogResourceSelector | undefined {
  const identity = resourceIdentity(params);
  const ref = params.get('ref');
  if (!identity?.catalog || !ref || !/^[a-f0-9]{40}$/i.test(ref)) return undefined;
  return { ...identity, ref };
}
const contributionOptionsRoute = '/api/contribution/options?';
const contributionDestinationsRoute = '/api/contribution/destinations?';
const contributionReviewRoute = '/api/contribution/review';
const contributionSubmitRoute = '/api/contribution/submit';
const jsonBodyLimit = 1024 * 1024;

function contributionSelector(value: unknown): ContributionSelector | undefined {
  if (
    !value ||
    typeof value !== 'object' ||
    Object.keys(value).some((key) => !['scope', 'kind', 'id', 'installed', 'catalog'].includes(key))
  )
    return undefined;
  const { scope, kind, id, installed, catalog } = value as Record<string, unknown>;
  if (
    (scope !== 'project' && scope !== 'user') ||
    !isResourceKind(kind) ||
    typeof id !== 'string' ||
    !id ||
    id.length > 200 ||
    (installed !== undefined && installed !== true) ||
    (catalog !== undefined && (installed !== true || typeof catalog !== 'string' || !catalog || catalog.length > 200))
  )
    return undefined;
  return { scope, kind, id, ...(installed ? { installed, ...(catalog ? { catalog } : {}) } : {}) };
}

function isResourceKind(value: unknown): value is ResourceKind {
  return value === 'skill' || value === 'agent' || value === 'instruction';
}

function contributionRequest(value: unknown): ContributionRequest | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const input = value as Record<string, unknown>;
  const selector = contributionSelector(input.selector);
  if (
    !selector ||
    Object.keys(input).length !== 5 ||
    typeof input.catalog !== 'string' ||
    !input.catalog ||
    input.catalog.length > 200 ||
    typeof input.copy !== 'string' ||
    !input.copy ||
    input.copy.length > 1000 ||
    typeof input.destination !== 'string' ||
    !input.destination ||
    input.destination.length > 1000 ||
    !Array.isArray(input.exclude) ||
    input.exclude.length > 512 ||
    input.exclude.some((item) => typeof item !== 'string' || !item || item.length > 1000)
  )
    return undefined;
  return {
    selector,
    catalog: input.catalog,
    copy: input.copy,
    destination: input.destination,
    exclude: input.exclude as string[],
  };
}

async function readJsonPayload(
  request: IncomingMessage,
  subject: 'Contribution' | 'Inventory update' | 'Plugin',
): Promise<unknown> {
  if (request.headers['content-type']?.split(';', 1)[0].trim().toLowerCase() !== 'application/json')
    throw new CatalogError(`${subject} requests must use application/json.`, 'UNSUPPORTED_MEDIA_TYPE');
  if (Number(request.headers['content-length']) > jsonBodyLimit) {
    request.resume();
    throw new CatalogError(`${subject} requests are limited to 1 MiB.`, 'PAYLOAD_TOO_LARGE');
  }
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > jsonBodyLimit) {
      request.resume();
      throw new CatalogError(`${subject} requests are limited to 1 MiB.`, 'PAYLOAD_TOO_LARGE');
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks, size).toString('utf8'));
  } catch {
    throw new CatalogError(`Invalid ${subject.toLowerCase()} request JSON.`, 'INVALID_ARGUMENT');
  }
}

async function assertUnmanagedTarget(targets: InstallationTargets, selector: ContributionSelector) {
  const target = targets[selector.scope];
  if ((await realpath(target)) !== target) {
    throw new CatalogError(
      'The installation directory has changed. Restart kitia web from the intended project.',
      'STALE_SOURCE',
    );
  }
  const workspace = await runOperation({ task: 'inventory-read', targets });
  const matches = workspace.inventory.resources.filter(
    (resource) =>
      resource.scope === selector.scope &&
      resource.kind === selector.kind &&
      resource.id === selector.id &&
      resource.managed === false,
  );
  if (matches.length !== 1)
    throw new CatalogError('This unmanaged resource is no longer available.', 'RESOURCE_NOT_FOUND');
}

export async function startWebSession(requestedTargets: InstallationTargets) {
  const targets = {
    project: await resolveDirectory(requestedTargets.project),
    user: await resolveDirectory(requestedTargets.user),
  };
  const client = path.join(__dirname, '../client');
  const assets = new Map<string, { type: string; body: Buffer }>();
  assets.set('/', { type: 'text/html; charset=utf-8', body: await readFile(path.join(client, 'index.html')) });
  for (const name of await readdir(path.join(client, 'assets'))) {
    if (!/^[\w.-]+\.(?:js|css|svg)$/.test(name)) continue;
    assets.set(`/assets/${name}`, {
      type: name.endsWith('.js')
        ? 'text/javascript; charset=utf-8'
        : name.endsWith('.css')
          ? 'text/css; charset=utf-8'
          : 'image/svg+xml',
      body: await readFile(path.join(client, 'assets', name)),
    });
  }
  const token = randomBytes(32).toString('base64url');
  const credentials = Buffer.from(`Bearer ${token}`);
  const removals = new Map<string, { token: string; key: string; stamp: string }>();
  let origin: string;
  let authority: string;
  let inventoryRead: Promise<InventoryWorkspace> | undefined;
  const retries = new Map<
    string,
    {
      ticket: string;
      key: string;
      stamp: string;
      destination?: InstallationDestination;
      approved: NonNullable<ResourceActionResult['localConflicts']>;
      attempted: ReadonlySet<InstallationDestination>;
    }
  >();
  let catalogWrite = false;
  const plugins = createPluginManager(targets.project);
  let pluginReview:
    | ({
        ticket: string;
        expires: number;
      } & (
        | { kind: 'plugin'; apply: () => Promise<AppliedPlugin> }
        | { kind: 'marketplace-registration'; apply: PreparedMarketplaceRegistration['apply'] }
      ))
    | undefined;
  let pluginContribution: { ticket: string; expires: number; submit: PreparedPluginContribution['submit'] } | undefined;
  let pluginWrite = false;
  const version = process.env.KITIA_INSTALLED_VERSION || 'unknown';
  let activeRequests = 0;
  let applyUpdate: (() => Promise<string>) | undefined;
  type VersionCheck = { status: VersionStatus; update?: NonNullable<Awaited<ReturnType<typeof prepareSelfUpdate>>> };
  let versionCheck: Promise<VersionCheck> | undefined;

  function getVersion() {
    return (versionCheck ??= (async (): Promise<VersionCheck> => {
      const manualUpdate = manualUpdateInstructions;
      if (version === 'unknown') return { status: { status: 'unavailable', manualUpdate } };
      try {
        const notice = await checkInstalledVersion(version);
        if (!notice) return { status: { status: 'current', manualUpdate } };
        const update = (await prepareSelfUpdate().catch(() => null)) ?? undefined;
        return { status: { status: 'update', notice, manualUpdate, manager: update?.manager }, update };
      } catch {
        return { status: { status: 'unavailable', manualUpdate } };
      }
    })());
  }
  const server = createServer(async (request, response) => {
    for (const [name, value] of Object.entries(headers)) response.setHeader(name, value);
    if (request.headers.host !== authority) {
      sendJson(response, 403, { error: 'Invalid host.' });
      return;
    }
    if (request.headers.origin !== undefined && request.headers.origin !== origin) {
      sendJson(response, 403, { error: 'Invalid origin.' });
      return;
    }
    const route = request.url || '/';
    const isCatalogInstall = route === '/api/catalog/install' || route.startsWith(catalogInstallRoute);
    const isInventoryAction = route.startsWith(inventoryActionRoute);
    const isInventoryUpdates = route === inventoryUpdatesRoute;
    const isContributionOptions = route.startsWith(contributionOptionsRoute);
    const isContributionDestinations = route.startsWith(contributionDestinationsRoute);
    const isContributionReview = route === contributionReviewRoute;
    const isContributionSubmit = route === contributionSubmitRoute;
    const isContributionMutation = isContributionReview || isContributionSubmit;
    const isContributionRoute = isContributionOptions || isContributionDestinations || isContributionMutation;
    const isCatalogManagement = route === '/api/catalog/manage';
    const isPluginReview = route === '/api/plugins/review';
    const isPluginApply = route === '/api/plugins/apply';
    const isPluginContributionReview = route === '/api/plugins/contribution/review';
    const isPluginContributionSubmit = route === '/api/plugins/contribution/submit';
    const isPluginBrowse = route.startsWith('/api/plugins/browse?');
    const isPluginPreview = route.startsWith(pluginPreviewRoute);
    const isPluginRoute =
      route === '/api/plugins' ||
      route === pluginMarketplacesRoute ||
      isPluginReview ||
      isPluginApply ||
      isPluginBrowse ||
      isPluginPreview ||
      isPluginContributionReview ||
      isPluginContributionSubmit;
    const isSelfUpdate = route === '/api/self-update';
    const isOnboardingComplete = route === '/api/onboarding/complete';
    const mutation =
      isPluginReview ||
      isPluginApply ||
      isPluginContributionReview ||
      isPluginContributionSubmit ||
      isCatalogInstall ||
      isCatalogManagement ||
      isSelfUpdate ||
      isOnboardingComplete ||
      isContributionMutation ||
      isInventoryUpdates ||
      (isInventoryAction && request.method === 'POST');
    const method = mutation ? 'POST' : 'GET';
    if (request.method !== method) {
      response.setHeader('Allow', isInventoryAction ? 'GET, POST' : isContributionRoute ? 'GET, POST' : method);
      sendJson(response, 405, { error: 'Method not allowed.' });
      return;
    }
    if (mutation && request.headers.origin !== origin) {
      sendJson(response, 403, { error: 'Write requests must come from this session.' });
      return;
    }
    const asset = assets.get(route);
    if (asset) {
      response.writeHead(200, { 'Content-Type': asset.type });
      response.end(asset.body);
      return;
    }
    const isLocalPreview = route.startsWith(localPreviewRoute);
    const isCatalogPreview = route.startsWith(catalogPreviewRoute);
    const isCatalogPluginPreview = route.startsWith(catalogPluginPreviewRoute);
    const isCatalogPluginRevisions = route.startsWith(catalogPluginRevisionsRoute);
    const isCatalogRevisions = route.startsWith(catalogRevisionsRoute);
    if (!(
      route === '/api/inventory' ||
      route === '/api/session' ||
      route === '/api/version' ||
      isSelfUpdate ||
      isOnboardingComplete ||
      route === '/api/catalog' ||
      route === catalogPluginsRoute ||
      route === '/api/catalog/freshness' ||
      route === '/api/catalog/export' ||
      isCatalogManagement ||
      isPluginRoute ||
      isLocalPreview ||
      isCatalogPreview ||
      isCatalogPluginPreview ||
      isCatalogPluginRevisions ||
      isCatalogRevisions ||
      isInventoryAction ||
      isInventoryUpdates ||
      isCatalogInstall ||
      isContributionRoute
    )) {
      sendJson(response, 404, { error: 'Not found.' });
      return;
    }
    const fetchSite = request.headers['sec-fetch-site'];
    if (fetchSite !== undefined && fetchSite !== 'same-origin') {
      sendJson(response, 403, { error: 'API requests must come from this session.' });
      return;
    }
    const supplied = Buffer.from(request.headers.authorization || '');
    if (supplied.length !== credentials.length || !timingSafeEqual(supplied, credentials)) {
      sendJson(response, 401, { error: 'Invalid session.' });
      return;
    }
    if (applyUpdate) {
      sendJson(response, 503, { error: 'The session is closing for a Kitia update.' });
      return;
    }
    activeRequests += 1;
    const progress =
      request.headers.accept === 'application/x-ndjson'
        ? (message: string) => {
            if (response.destroyed) return;
            if (!response.headersSent) {
              response.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', Vary: 'Accept' });
            }
            response.write(`${JSON.stringify({ progress: message })}\n`);
          }
        : undefined;
    function finishMutation(result: object) {
      if (response.headersSent) response.end(`${JSON.stringify({ result })}\n`);
      else sendJson(response, 200, result);
    }
    try {
      if (route === '/api/session') {
        const info: SessionInfo = { version, showOnboarding: !hasSeenOnboarding() };
        sendJson(response, 200, info);
        return;
      }
      if (route === '/api/version') {
        sendJson(response, 200, (await getVersion()).status);
        return;
      }
      if (isOnboardingComplete) {
        if (!hasSeenOnboarding()) markOnboardingComplete();
        sendJson(response, 200, { completed: true });
        return;
      }
      if (isSelfUpdate) {
        const { update } = await getVersion();
        if (!update) {
          sendJson(response, 409, { error: 'No automatic update is available for this session.' });
          return;
        }
        if (!server.listening || activeRequests !== 1) {
          sendJson(response, 409, { error: 'Wait for the current operation or session shutdown before updating.' });
          return;
        }
        if (response.destroyed) return;
        applyUpdate = update.apply;
        sendJson(response, 202, { accepted: true });
        server.close();
        return;
      }
      if (isContributionOptions) {
        const params = new URLSearchParams(route.slice(contributionOptionsRoute.length));
        const search = Object.fromEntries(params);
        const selector = contributionSelector({
          ...search,
          ...(search.installed === 'true' ? { installed: true } : {}),
        });
        if (!selector || params.size !== Object.keys(search).length) {
          sendJson(response, 400, { error: 'Invalid contribution selector.' });
          return;
        }
        if (!selector.installed) await assertUnmanagedTarget(targets, selector);
        sendJson(response, 200, await contributionOptions(targets, selector));
        return;
      }
      if (isContributionDestinations) {
        const params = new URLSearchParams(route.slice(contributionDestinationsRoute.length));
        const kind = params.get('kind');
        const catalog = params.get('catalog');
        if (params.size !== 2 || !isResourceKind(kind) || !catalog) {
          sendJson(response, 400, { error: 'Invalid contribution destination selector.' });
          return;
        }
        sendJson(response, 200, await contributionDestinations(catalog, kind));
        return;
      }
      if (isContributionReview || isContributionSubmit) {
        const payload = await readJsonPayload(request, 'Contribution');
        if (!payload || typeof payload !== 'object') {
          sendJson(response, 400, { error: 'Invalid contribution request.' });
          return;
        }
        const input = payload as Record<string, unknown>;
        if (isContributionReview) {
          const contribution = contributionRequest(input.request);
          if (!contribution || Object.keys(input).length !== 1) {
            sendJson(response, 400, { error: 'Invalid contribution review request.' });
            return;
          }
          if (!contribution.selector.installed) await assertUnmanagedTarget(targets, contribution.selector);
          sendJson(response, 200, await reviewContribution(targets, contribution));
          return;
        }
        const value = input.submission;
        if (!value || typeof value !== 'object' || Object.keys(input).length !== 1) {
          sendJson(response, 400, { error: 'Invalid contribution submission.' });
          return;
        }
        const submissionInput = value as Record<string, unknown>;
        const contribution = contributionRequest(submissionInput.request);
        if (
          !contribution ||
          typeof submissionInput.stamp !== 'string' ||
          !/^[a-f0-9]{64}$/.test(submissionInput.stamp) ||
          typeof submissionInput.title !== 'string' ||
          submissionInput.title.trim().length === 0 ||
          submissionInput.title.length > 256 ||
          /[\x00-\x1f\x7f]/.test(submissionInput.title) ||
          typeof submissionInput.body !== 'string' ||
          submissionInput.body.length > 65_536 ||
          /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(submissionInput.body) ||
          Object.keys(submissionInput).length !== 4
        ) {
          sendJson(response, 400, { error: 'Invalid contribution submission.' });
          return;
        }
        if (!contribution.selector.installed) await assertUnmanagedTarget(targets, contribution.selector);
        const submission: ContributionSubmission = {
          request: contribution,
          stamp: submissionInput.stamp,
          title: submissionInput.title,
          body: submissionInput.body,
        };
        sendJson(response, 200, { url: await submitContribution(targets, submission) });
        return;
      }
      if (isInventoryUpdates) {
        const payload = await readJsonPayload(request, 'Inventory update');
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
          sendJson(response, 400, { error: 'Invalid inventory update scope.' });
          return;
        }
        const input = payload as Record<string, unknown>;
        const scope = input.scope;
        if (Object.keys(input).length !== 1 || (scope !== 'project' && scope !== 'user')) {
          sendJson(response, 400, { error: 'Invalid inventory update scope.' });
          return;
        }
        if ((await realpath(targets[scope])) !== targets[scope]) {
          throw new CatalogError('The inventory target has moved. Restart Kitia web.', 'STALE_SOURCE');
        }
        const result = await runOperation({ task: 'inventory-update-skills', targets, scope }, progress);
        finishMutation(result);
        return;
      }
      if (isInventoryAction) {
        const params = new URLSearchParams(route.slice(inventoryActionRoute.length));
        const selector = installedSelector(params);
        const action = inventoryActions.find((value) => value === params.get('action'));
        const stamp = params.get('stamp') ?? '';
        const retry = params.get('retry');
        const confirmation = params.get('confirmation');
        const revision = params.get('revision')?.toLowerCase();
        if (
          !selector ||
          !action ||
          (action === 'remove-unmanaged') === selector.managed ||
          (revision !== undefined && (action !== 'update' || !/^[a-f0-9]{40}$/.test(revision))) ||
          (confirmation !== null &&
            (!mutation || action !== 'remove-unmanaged' || !/^[\w-]{32}$/.test(confirmation))) ||
          params.size !==
            (mutation ? 7 + Number(retry !== null) + Number(confirmation !== null) : 6) +
              Number(revision !== undefined) ||
          (mutation ? !/^[a-f0-9]{64}$/.test(stamp) : stamp !== '' || retry !== null)
        ) {
          sendJson(response, 400, { error: 'Invalid inventory action selector.' });
          return;
        }
        const reviewTask = { task: 'inventory-review', targets, action, selector, revision } as const;
        if (!mutation) {
          sendJson(response, 200, await runOperation(reviewTask));
          return;
        }
        const key = JSON.stringify(selector);
        if (action === 'remove-unmanaged' && retry === null) {
          if (confirmation === null) {
            const review = await runOperation(reviewTask);
            if (review.stamp !== stamp) {
              sendJson(response, 409, { error: 'The unmanaged files changed. Review the removal again.' });
              return;
            }
            const token = randomBytes(24).toString('base64url');
            removals.set(selector.scope, { token, key, stamp });
            sendJson(response, 202, { confirmation: token });
            return;
          }
          const pending = removals.get(selector.scope);
          if (pending?.token !== confirmation || pending.key !== key || pending.stamp !== stamp) {
            sendJson(response, 409, { error: 'This removal confirmation is no longer available.' });
            return;
          }
          removals.delete(selector.scope);
        }
        const previous = retries.get(selector.scope);
        if (
          retry !== null &&
          (action !== 'update' ||
            !previous ||
            previous.ticket !== retry ||
            previous.key !== key ||
            previous.stamp !== stamp)
        ) {
          sendJson(response, 409, { error: 'This retry is no longer available. Review the update again.' });
          return;
        }
        retries.delete(selector.scope);
        const destination = retry === null ? undefined : previous?.destination;
        const attempted = new Set(retry === null ? undefined : previous?.attempted);
        if (destination) attempted.add(destination);
        const approved = new Map(retry === null ? undefined : previous?.approved);
        const selection = { selector, stamp, revision };
        const initial = action === 'update' ? await runOperation(reviewTask) : undefined;
        const { localConflicts, ...result } = await runOperation(
          {
            task: 'inventory-mutate',
            targets,
            action,
            selection,
            options:
              action === 'update'
                ? { reviewedConflicts: approved, ...(destination ? { ghForce: true, ghForceAgent: destination } : {}) }
                : undefined,
          },
          progress,
        );
        const failure = result.failure;
        const githubDestination =
          failure?.code === 'GH_FORCE_REQUIRED' &&
          failure.recoverable &&
          failure.agent &&
          isInstallationDestination(failure.agent) &&
          !attempted.has(failure.agent)
            ? failure.agent
            : undefined;
        if (action === 'update' && (localConflicts?.size || githubDestination)) {
          const review = await runOperation(reviewTask).catch(() => undefined);
          if (review && review.catalogPin === initial?.catalogPin) {
            const ticket = randomBytes(24).toString('base64url');
            for (const [file, fingerprint] of localConflicts ?? []) approved.set(file, fingerprint);
            retries.set(selector.scope, {
              ticket,
              key,
              stamp: review.stamp,
              destination: githubDestination,
              approved,
              attempted,
            });
            const retry: InventoryMutationRetry = localConflicts?.size
              ? { ticket, kind: 'local', review: { ...review, paths: [...localConflicts.keys()].sort() } }
              : { ticket, kind: 'github', review };
            finishMutation({ ...result, retry });
            return;
          }
        }
        finishMutation(result);
        return;
      }
      if (isCatalogInstall) {
        const params = new URLSearchParams(route.slice(catalogInstallRoute.length));
        const scope = params.get('scope');
        const destinations = params.getAll('destination').filter(isInstallationDestination);
        const selector = catalogSelector(params);
        const revision = params.get('revision')?.toLowerCase();
        if (
          !selector ||
          (scope !== 'project' && scope !== 'user') ||
          (revision !== undefined && !/^[a-f0-9]{40}$/.test(revision)) ||
          params.size !== 5 + destinations.length + Number(revision !== undefined) ||
          !destinations.length ||
          destinations.length > installationDestinationIds.length ||
          new Set(destinations).size !== destinations.length
        ) {
          sendJson(response, 400, { error: 'Invalid catalog installation options.' });
          return;
        }
        const target = targets[scope];
        if ((await realpath(target)) !== target) {
          sendJson(response, 409, {
            error: 'The installation directory has changed. Restart kitia web from the intended project.',
          });
          return;
        }
        finishMutation(
          await runOperation(
            { task: 'catalog-install', selector, revision, targets, options: { scope, destinations } },
            progress,
          ),
        );
        return;
      }
      if (route === '/api/inventory') {
        inventoryRead ??= runOperation({ task: 'inventory-read', targets }).finally(() => {
          inventoryRead = undefined;
        });
        sendJson(response, 200, { targets, ...(await inventoryRead) });
        return;
      }
      if (isPluginRoute) {
        if (route === '/api/plugins') {
          sendJson(response, 200, await plugins.inventory());
          return;
        }
        if (route === pluginMarketplacesRoute) {
          const { marketplaces, clients, plugins: installed } = await plugins.inventory();
          sendJson(response, 200, {
            marketplaces,
            clients,
            plugins: installed,
            detected: readCatalogMarketplaces(),
          });
          return;
        }
        if (isPluginBrowse) {
          const params = new URLSearchParams(route.slice('/api/plugins/browse?'.length));
          const client = params.get('client');
          const name = params.get('marketplace');
          if (params.size !== 2 || !isPluginClient(client) || !name) {
            throw new CatalogError('Choose a native marketplace.', 'INVALID_ARGUMENT');
          }
          sendJson(response, 200, await plugins.browse(client, name));
          return;
        }
        if (isPluginPreview) {
          const params = new URLSearchParams(route.slice(pluginPreviewRoute.length));
          const groupedOffers = params.get('offers');
          if (groupedOffers !== null) {
            if (params.size !== 1) throw new CatalogError('Choose marketplace offers to preview.', 'INVALID_ARGUMENT');
            let references: unknown;
            try {
              references = JSON.parse(groupedOffers);
            } catch {
              throw new CatalogError('Choose marketplace offers to preview.', 'INVALID_ARGUMENT');
            }
            if (!Array.isArray(references) || !references.length)
              throw new CatalogError('Choose marketplace offers to preview.', 'INVALID_ARGUMENT');
            const offers = await Promise.all(
              references.map(async (reference) => {
                if (!reference || typeof reference !== 'object')
                  throw new CatalogError('Choose a native marketplace offer.', 'INVALID_ARGUMENT');
                const {
                  client,
                  marketplace,
                  plugin: id,
                } = reference as {
                  client?: unknown;
                  marketplace?: unknown;
                  plugin?: unknown;
                };
                if (
                  !isPluginClient(client) ||
                  typeof marketplace !== 'string' ||
                  !marketplace ||
                  typeof id !== 'string' ||
                  !id
                )
                  throw new CatalogError('Choose a native marketplace offer.', 'INVALID_ARGUMENT');
                const { marketplaces } = await plugins.inventory(client);
                const market = marketplaces.find((candidate) => candidate.name === marketplace);
                if (!market)
                  throw new CatalogError('The selected marketplace is no longer registered.', 'STALE_SOURCE');
                const plugin = (await plugins.browse(client, marketplace)).find(
                  (candidate) => candidate.id === id && !candidate.installed,
                );
                if (!plugin) throw new CatalogError('The selected offer is no longer available.', 'STALE_SOURCE');
                return { market, plugin };
              }),
            );
            const preview = await plugins.previewMarketplaceOffers(offers);
            const issues = preview.issues.map(
              ({ market: source, message }) => `${source.client} · ${source.name}: ${message}`,
            );
            if (preview.kind === 'preview') {
              sendJson(response, 200, {
                kind: 'preview',
                offer: {
                  client: preview.offer.market.client,
                  marketplace: preview.offer.market.name,
                  plugin: preview.offer.plugin.id,
                },
                issues,
              });
              return;
            }
            sendJson(response, 200, {
              kind: 'variants',
              variants: preview.variants.map(({ path, offers }) => ({
                path,
                offers: offers.map(({ market, plugin, manifest }) => ({
                  client: market.client,
                  marketplace: market.name,
                  plugin: plugin.id,
                  label: `${market.client} · ${market.name} · ${manifest}`,
                })),
              })),
              issues,
            });
            return;
          }
          const client = params.get('client');
          const name = params.get('marketplace');
          const id = params.get('plugin');
          const selectedPath = params.get('path');
          if (
            [...params.keys()].some((key) => !['client', 'marketplace', 'plugin', 'path'].includes(key)) ||
            params.size < 3 ||
            params.size > 4 ||
            !isPluginClient(client) ||
            !name ||
            !id ||
            (selectedPath !== null && !selectedPath)
          ) {
            throw new CatalogError('Choose a native marketplace offer.', 'INVALID_ARGUMENT');
          }
          const { marketplaces } = await plugins.inventory(client);
          const market = marketplaces.find((candidate) => candidate.name === name);
          if (!market) throw new CatalogError('The selected marketplace is no longer registered.', 'STALE_SOURCE');
          const plugin = (await plugins.browse(client, name)).find(
            (candidate) => candidate.id === id && !candidate.installed,
          );
          if (!plugin) throw new CatalogError('The selected offer is no longer available.', 'STALE_SOURCE');
          const preview = await plugins.previewMarketplaceOffers([{ market, plugin }]);
          if (preview.kind === 'preview') {
            if (selectedPath !== null) throw new CatalogError('Choose a verified package path.', 'INVALID_ARGUMENT');
            sendJson(response, 200, preview.inspection);
            return;
          }
          if (selectedPath !== null) {
            const variant = preview.variants.find(({ path: candidate }) => candidate === selectedPath);
            if (!variant) throw new CatalogError('Choose a verified package path.', 'INVALID_ARGUMENT');
            sendJson(response, 200, await variant.inspect());
            return;
          }
          sendJson(response, 200, {
            variants: preview.variants.map(({ path, offers }) => ({
              path,
              offers: offers.map(({ manifest, market: source }) => `${source.client} · ${manifest}`),
            })),
            issues: preview.issues.map(
              ({ market: source, message }) => `${source.client} · ${source.name}: ${message}`,
            ),
          });
          return;
        }
        if (pluginWrite) {
          sendJson(response, 409, { error: 'Another plugin operation is running.' });
          return;
        }
        pluginWrite = true;
        try {
          if ((await realpath(targets.project)) !== targets.project) {
            throw new CatalogError('The project directory changed. Restart the web session.', 'STALE_SOURCE');
          }
          const payload = await readJsonPayload(request, 'Plugin');
          if (isPluginContributionReview) {
            pluginContribution = undefined;
            const prepared = await plugins.prepareContribution(readPluginContributionRequest(payload));
            const ticket = randomBytes(24).toString('hex');
            if (!prepared.review.blocked.length)
              pluginContribution = { ticket, expires: Date.now() + 300_000, submit: prepared.submit };
            sendJson(response, 200, { ticket, review: prepared.review });
            return;
          }
          if (isPluginContributionSubmit) {
            const input =
              payload && typeof payload === 'object' && !Array.isArray(payload)
                ? (payload as Record<string, unknown>)
                : {};
            const { ticket, title, body } = input;
            if (
              Object.keys(input).length !== 3 ||
              typeof ticket !== 'string' ||
              typeof title !== 'string' ||
              typeof body !== 'string'
            )
              throw new CatalogError('Invalid plugin contribution confirmation.', 'INVALID_ARGUMENT');
            if (
              !pluginContribution ||
              pluginContribution.ticket !== ticket ||
              Date.now() >= pluginContribution.expires
            ) {
              throw new CatalogError('Review the plugin contribution again before confirming.', 'STALE_SOURCE');
            }
            const { submit } = pluginContribution;
            pluginContribution = undefined;
            sendJson(response, 200, { url: await submit(title, body) });
            return;
          }
          if (isPluginReview) {
            pluginReview = undefined;
            const input =
              payload && typeof payload === 'object' && !Array.isArray(payload)
                ? (payload as Record<string, unknown>)
                : {};
            if (input.operation === 'marketplace-register') {
              const { operation: _operation, ...registration } = input;
              const { review, apply } = await prepareMarketplaceRegistration(plugins, registration);
              const ticket = review.clients.some(({ ready }) => ready) ? randomBytes(24).toString('hex') : undefined;
              if (ticket)
                pluginReview = { kind: 'marketplace-registration', ticket, expires: Date.now() + 300_000, apply };
              sendJson(response, 200, { review, ticket });
              return;
            }
            const catalogKeys = ['catalog', 'client', 'id', 'marketplace', 'scope'];
            const hasCatalogSelector = ['catalog', 'id', 'marketplace'].some((key) => key in input);
            const isCatalogInstall =
              (Object.keys(input).length === 4 || Object.keys(input).length === 5) &&
              Object.keys(input).every((key) => catalogKeys.includes(key)) &&
              ['catalog', 'client', 'id', 'marketplace'].every((key) => typeof input[key] === 'string') &&
              (input.scope === undefined || ['project', 'user', 'local', 'managed'].includes(input.scope as string));
            if (hasCatalogSelector && !isCatalogInstall) {
              throw new CatalogError('Invalid catalog plugin installation selector.', 'INVALID_ARGUMENT');
            }
            let prepared: PreparedPlugin;
            if (isCatalogInstall) {
              const matches = readCatalogPlugins([input.catalog as string]).filter(
                (entry) =>
                  entry.client === input.client && entry.id === input.id && entry.marketplace === input.marketplace,
              );
              if (matches.length !== 1) {
                throw new CatalogError(
                  'This catalog plugin is no longer available. Refresh Browse and review it again.',
                  'INVALID_ARGUMENT',
                );
              }
              prepared = await plugins.prepareCatalogInstall(matches[0], input.scope as PluginScope | undefined);
            } else {
              prepared = await plugins.prepare(readPluginRequest(payload));
            }
            const ticket = randomBytes(24).toString('hex');
            pluginReview = { kind: 'plugin', ticket, expires: Date.now() + 300_000, apply: prepared.apply };
            sendJson(response, 200, { ticket, review: prepared.review });
            return;
          }
          const ticket = payload && typeof payload === 'object' && 'ticket' in payload ? payload.ticket : undefined;
          if (!pluginReview || pluginReview.ticket !== ticket || Date.now() >= pluginReview.expires) {
            throw new CatalogError('Review the plugin action again before confirming.', 'STALE_SOURCE');
          }
          const confirmed = pluginReview;
          pluginReview = undefined;
          if (confirmed.kind === 'marketplace-registration') {
            sendJson(response, 200, { registrations: await confirmed.apply() });
            return;
          }
          const { result, retry, next } = await confirmed.apply();
          const prepared = retry ? undefined : next;
          if ((retry && result.approval) || prepared) {
            const ticket = randomBytes(24).toString('hex');
            pluginReview = {
              kind: 'plugin',
              ticket,
              expires: Date.now() + 300_000,
              apply: retry ?? prepared!.apply,
            };
            sendJson(response, 200, { ...result, ticket, ...(prepared ? { nextReview: prepared.review } : {}) });
          } else sendJson(response, 200, result);
        } finally {
          pluginWrite = false;
        }
        return;
      }
      if (route === catalogPluginsRoute) {
        sendJson(response, 200, readCatalogPlugins());
        return;
      }
      if (route === '/api/catalog') {
        sendJson(response, 200, await runOperation({ task: 'catalog-read' }));
        return;
      }
      if (route === '/api/catalog/freshness' || route === '/api/catalog/export') {
        sendJson(
          response,
          200,
          await runOperation({ task: route === '/api/catalog/export' ? 'catalog-export' : 'catalog-freshness' }),
        );
        return;
      }
      if (isCatalogManagement) {
        const command = await readCatalogCommand(request);
        if (catalogWrite) {
          sendJson(response, 409, {
            error: 'Another catalog operation is running. Wait for it to finish before retrying.',
          });
          return;
        }
        catalogWrite = true;
        try {
          sendJson(response, 200, await runCatalogCommand(command));
        } finally {
          catalogWrite = false;
        }
        return;
      }
      if (isCatalogPluginPreview || isCatalogPluginRevisions) {
        const params = new URLSearchParams(
          route.slice((isCatalogPluginPreview ? catalogPluginPreviewRoute : catalogPluginRevisionsRoute).length),
        );
        const catalog = params.get('catalog');
        const id = params.get('id');
        const ref = params.get('ref');
        const sourcePath = params.get('path');
        const revision = params.get('revision') ?? undefined;
        if (
          params.size !== (revision === undefined || isCatalogPluginRevisions ? 4 : 5) ||
          params.getAll('catalog').length !== 1 ||
          params.getAll('path').length !== 1 ||
          params.getAll('id').length !== 1 ||
          params.getAll('ref').length !== 1 ||
          !catalog ||
          catalog.length > 200 ||
          sourcePath === null ||
          !id ||
          id.length > 200 ||
          !ref ||
          !/^[a-f0-9]{40}$/i.test(ref) ||
          (revision !== undefined && !/^[a-f0-9]{7,40}$/i.test(revision))
        ) {
          sendJson(response, 400, { error: 'Invalid catalog plugin selector.' });
          return;
        }
        if (isCatalogPluginRevisions) {
          sendJson(response, 200, await listCatalogPluginRevisions({ catalog, id, ref, sourcePath }));
          return;
        }
        sendJson(response, 200, await inspectCatalogPlugin({ catalog, id, ref, sourcePath, revision }, true));
        return;
      }
      if (isLocalPreview) {
        const params = new URLSearchParams(route.slice(localPreviewRoute.length));
        const selector = params.size === 5 ? installedSelector(params) : undefined;
        if (!selector) {
          sendJson(response, 400, { error: 'Invalid installed resource selector.' });
          return;
        }
        const inspection = await runOperation({ task: 'inventory-preview', targets, selector });
        if (inspection) sendJson(response, 200, inspection);
        else sendJson(response, 404, { error: 'This resource is not available for local preview.' });
        return;
      }
      const params = new URLSearchParams(
        route.slice((isCatalogPreview ? catalogPreviewRoute : catalogRevisionsRoute).length),
      );
      const selector = params.size === 4 ? catalogSelector(params) : undefined;
      if (!selector) {
        sendJson(response, 400, { error: 'Invalid pinned resource selector.' });
        return;
      }
      const result = isCatalogPreview
        ? await runOperation({ task: 'catalog-preview', selector, project: targets.project })
        : await runOperation({ task: 'catalog-revisions', selector });
      sendJson(response, 200, result);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code;
      const status =
        code === 'RESOURCE_NOT_FOUND'
          ? 404
          : code === 'STALE_SOURCE'
            ? 409
            : code === 'PAYLOAD_TOO_LARGE'
              ? 413
              : code === 'UNSUPPORTED_MEDIA_TYPE'
                ? 415
                : (isCatalogManagement ||
                      isCatalogPluginPreview ||
                      isCatalogPluginRevisions ||
                      isContributionRoute ||
                      isInventoryUpdates ||
                      isPluginRoute) &&
                    (code === 'INVALID_ARGUMENT' || code === 'CATALOG_ERROR' || code === 'NO_CHANGES')
                  ? 400
                  : 500;
      const detail = error instanceof Error ? error.message : 'Could not complete the request.';
      const message =
        isContributionSubmit && code === 'STALE_SOURCE'
          ? `This review is stale. Refresh it before submitting. ${detail}`
          : detail;
      if (response.headersSent) response.end(`${JSON.stringify({ error: message })}\n`);
      else sendJson(response, status, { error: message });
    } finally {
      activeRequests -= 1;
    }
  });

  const listening = once(server, 'listening');
  server.listen(0, host);
  await listening;
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Could not resolve the local web address.');
  authority = `${host}:${address.port}`;
  origin = `http://${authority}`;
  return { server, url: `${origin}/#session=${token}`, pendingUpdate: () => applyUpdate };
}
