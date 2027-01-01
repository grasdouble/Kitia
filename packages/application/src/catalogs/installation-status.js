import { unavailableCatalogCode } from '@grasdouble/kitia-domain/catalogs';

import { catalogUpdateStatus } from './freshness.js';

export { catalogUpdateStatus };

function catalogMatches(left, right) {
  return left?.toLocaleUpperCase() === right?.toLocaleUpperCase();
}

function appendIssue(resource, code) {
  if (!resource.issues.some((issue) => issue.code === code)) resource.issues.push({ code, paths: resource.paths });
  resource.status = 'attention';
}

function normalizedRepositorySlug(value) {
  const match = /^([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(value);
  return match ? `${match[1].toLowerCase()}/${match[2].toLowerCase()}` : null;
}

function safeGitHubUrl(url) {
  return (
    url.protocol === 'https:' &&
    url.hostname === 'github.com' &&
    !url.username &&
    !url.password &&
    !url.port &&
    !url.search &&
    !url.hash
  );
}

function normalizedGitHubUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (!safeGitHubUrl(url)) return null;
  return normalizedRepositorySlug(url.pathname.slice(1));
}

function normalizedGitHubRepository(value) {
  if (typeof value !== 'string') return null;
  const candidate = value.trim();
  return normalizedRepositorySlug(candidate) ?? normalizedGitHubUrl(candidate);
}

function sameRepository(left, right) {
  const normalizedLeft = normalizedGitHubRepository(left);
  const normalizedRight = normalizedGitHubRepository(right);
  return normalizedLeft && normalizedRight ? normalizedLeft === normalizedRight : left === right;
}

function sameSourcePath(resource, match) {
  if (resource.kind === 'skill') return resource.sourcePath === match.path;
  return (
    resource.sourcePath === match.path ||
    resource.sourcePath === [match.path === '.' ? '' : match.path, match.entry].filter(Boolean).join('/')
  );
}

export function matchInstalledResource(resource, resources) {
  const match = resources.find(
    (entry) =>
      catalogMatches(entry.catalog, resource.catalog) && entry.kind === resource.kind && entry.id === resource.id,
  );
  if (!match || !sameRepository(resource.sourceRepository, match.sourceRepository) || !sameSourcePath(resource, match))
    return undefined;
  return match;
}

function checkCatalogResource(resource, snapshot) {
  if (!resource.managed) return;
  const match = matchInstalledResource(resource, snapshot.resources);
  if (!match) {
    const unavailable = snapshot.unavailable.some((entry) => catalogMatches(entry.catalog, resource.catalog));
    return appendIssue(resource, unavailable ? 'UPDATE_STATUS_UNKNOWN' : 'REMOVED_FROM_CATALOG');
  }
  if (match.status === 'deprecated') appendIssue(resource, 'DEPRECATED');
  const status = catalogUpdateStatus(resource, match);
  if (status === 'unknown') appendIssue(resource, 'UPDATE_STATUS_UNKNOWN');
  if (status === 'available') appendIssue(resource, 'UPDATE_AVAILABLE');
}

export function assessCatalogSnapshot(resources, snapshot, catalog) {
  for (const resource of resources) checkCatalogResource(resource, snapshot);
  const warnings = snapshot.unavailable
    .filter((entry) => !catalog || catalogMatches(entry.catalog, catalog))
    .map(({ catalog: name, error }) => ({
      code: unavailableCatalogCode(error),
      message: `Catalog ${name} is unavailable: ${error.message}`,
      catalog: name,
    }));
  return { resources, warnings };
}
