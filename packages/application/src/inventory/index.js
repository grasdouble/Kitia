import { isInventoryScope, toInventoryItems } from '@grasdouble/kitia-domain/inventory';

const supportedKinds = new Set(['skill', 'agent', 'instruction']);

function assertUnmanagedRequest({ scope, root, kind, id }) {
  assertSupportedScopeKind(scope, kind);
  if (typeof root !== 'string' || !root || typeof id !== 'string' || !id) {
    throw new Error('An inventory root and artifact id are required.');
  }
}

function assertSupportedScopeKind(scope, kind) {
  if (!isInventoryScope(scope)) throw new Error(`Unsupported inventory scope: ${scope}`);
  if (!supportedKinds.has(kind)) throw new Error(`Unsupported unmanaged artifact kind: ${kind}`);
  if (scope === 'user' && kind === 'instruction') {
    throw new Error('Unsupported unmanaged artifact scope: user instructions are not available.');
  }
}

function safeArtifactPath(path) {
  return (
    typeof path === 'string' &&
    !path.startsWith('/') &&
    !path.includes('\\') &&
    path.split('/').every((segment) => segment && segment !== '.' && segment !== '..')
  );
}

function removalTarget(kind, artifactPath) {
  if (!safeArtifactPath(artifactPath)) throw new Error(`Unsafe unmanaged artifact path: ${artifactPath}`);
  if (kind !== 'skill') {
    if (artifactPath.endsWith('.md')) return artifactPath;
    throw new Error(`Unexpected unmanaged artifact file: ${artifactPath}`);
  }
  if (!/\/SKILL\.md$/i.test(artifactPath)) {
    throw new Error(`Unexpected unmanaged skill entry file: ${artifactPath}`);
  }
  return artifactPath.slice(0, artifactPath.lastIndexOf('/'));
}

function removalTargets(kind, artifact) {
  if (!Array.isArray(artifact?.paths) || !artifact.paths.length) return [];
  return [...new Set(artifact.paths.map((path) => removalTarget(kind, path)))].sort();
}

function overlapsTrackedTarget(kind, target, trackedPath) {
  if (kind !== 'skill') return trackedPath === target;
  return trackedPath === target || trackedPath.startsWith(`${target}/`);
}

function targetHasTrackedPath(target, kind, trackedPaths) {
  return trackedPaths.some((trackedPath) => overlapsTrackedTarget(kind, target, trackedPath));
}

function assertNoTrackedPaths(paths, kind, resources) {
  const trackedPaths = resources.filter((entry) => entry.managed !== false).flatMap((entry) => entry.paths ?? []);
  const protectedTarget = paths.find((target) => targetHasTrackedPath(target, kind, trackedPaths));
  if (protectedTarget) throw new Error(`Refusing to remove ${protectedTarget}; it contains files tracked by Kitia.`);
}

function findUnmanagedArtifact(resources, kind, id) {
  return resources.find(
    (entry) => entry.kind === kind && entry.id === id && entry.managed === false && entry.status === 'unmanaged',
  );
}

function assertAvailableTargets(paths, kind, id, scope) {
  if (!paths.length)
    throw new Error(`${kind}:${id} is no longer available as an unmanaged artifact in ${scope} scope.`);
}

function removalStamp({ scope, root, kind, id, paths, targets }) {
  return JSON.stringify([scope, root, kind, id, paths, targets]);
}

/**
 * Creates a read-only review for removing freshly detected unmanaged copies.
 * @param {{ scope: 'project' | 'user', root: string, kind: 'skill' | 'agent' | 'instruction', id: string }} request
 * @param {{ installedInventory: { inspect(options: { scope: string, root: string }): Promise<Array<object>> }, unmanagedArtifacts: { reviewUnmanaged(options: object): Promise<Array<object>> } }} ports
 */
export async function reviewUnmanagedArtifactRemoval(request, { installedInventory, unmanagedArtifacts }) {
  assertUnmanagedRequest(request);
  const { scope, root, kind, id } = request;
  const resources = await installedInventory.inspect({ scope, root });
  const paths = selectedRemovalPaths(resources, kind, id, scope);
  assertNoTrackedPaths(paths, kind, resources);
  const targets = await unmanagedArtifacts.reviewUnmanaged({ root, scope, kind, id, paths });
  return createRemovalReview({ scope, root, kind, id, paths, targets });
}

function selectedRemovalPaths(resources, kind, id, scope) {
  const artifact = findUnmanagedArtifact(resources, kind, id);
  const paths = removalTargets(kind, artifact);
  assertAvailableTargets(paths, kind, id, scope);
  return paths;
}

function createRemovalReview({ scope, root, kind, id, paths, targets }) {
  const stamp = removalStamp({ scope, root, kind, id, paths, targets });
  return { request: { scope, root, kind, id, paths }, paths, targets, stamp };
}

/** Applies a previously reviewed removal; hosts should call only after final confirmation. */
export async function applyReviewedUnmanagedArtifactRemoval(review, { unmanagedArtifacts }) {
  const request = review?.request;
  assertUnmanagedRequest(request ?? {});
  const expectedStamp = removalStamp({ ...request, paths: review.paths, targets: review.targets });
  if (typeof review.stamp !== 'string' || review.stamp !== expectedStamp) {
    throw new Error('Unmanaged artifact review is invalid or has changed.');
  }
  return unmanagedArtifacts.removeUnmanaged(review);
}

/**
 * Scans managed lock entries and unmanaged standalone artifacts without mutating the selected root.
 * @param {{ scope: 'project' | 'user', root: string }} request
 * @param {{ installedInventory: { inspect(options: { scope: string, root: string }): Promise<Array<object>> } }} ports
 */
export async function scanInstalledInventory({ scope, root }, { installedInventory }) {
  if (!isInventoryScope(scope)) throw new Error(`Unsupported inventory scope: ${scope}`);
  return { scope, resources: await installedInventory.inspect({ scope, root }) };
}

/**
 * @param {{ scope: 'project' | 'user', root: string }} request
 * @param {{ inventoryDirectory: { list(path: string): Promise<Array<{ name: string, isDirectory: boolean }>> } }} ports
 */
export async function scanInventory({ scope, root }, { inventoryDirectory }) {
  if (!isInventoryScope(scope)) throw new Error(`Unsupported inventory scope: ${scope}`);
  const entries = await inventoryDirectory.list(root);
  return { scope, items: toInventoryItems(entries) };
}
