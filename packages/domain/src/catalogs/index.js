import parseExpression from 'spdx-expression-parse';

function parseSpdxExpression(value) {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  try {
    return parseExpression(value.trim());
  } catch {
    return undefined;
  }
}

/** The declared license as a normalized SPDX expression, or nothing when it is not one. */
export function spdxExpression(license) {
  return parseSpdxExpression(license) && license.trim().replace(/\s+/g, ' ');
}

function containsLicenseIdentifier(node, identifier) {
  return (
    node.license === identifier ||
    Boolean(node.left && containsLicenseIdentifier(node.left, identifier)) ||
    Boolean(node.right && containsLicenseIdentifier(node.right, identifier))
  );
}

/** Whether a resource has the license: one identifier of its SPDX expression, the whole expression, or the exact value that it declares. */
export function matchesLicense(resource, license) {
  const licenseSpdx = resource.licenseSpdx ?? spdxExpression(resource.licenseStatus);
  const filterExpression = parseSpdxExpression(license);
  if (filterExpression?.license && Object.keys(filterExpression).length === 1) {
    const resourceExpression = parseSpdxExpression(licenseSpdx);
    return Boolean(resourceExpression && containsLicenseIdentifier(resourceExpression, filterExpression.license));
  }
  if (filterExpression) return licenseSpdx === license;
  return resource.licenseStatus === license;
}

function matchesKindTagStatus(resource, { kind, tag, status }) {
  return (
    (!kind || resource.kind === kind) &&
    (!tag || (resource.tags ?? []).includes(tag)) &&
    (!status || resource.status === status)
  );
}

function matchesCatalogQuery(resource, normalizedQuery) {
  return !normalizedQuery || `${resource.name} ${resource.id}`.toLocaleLowerCase().includes(normalizedQuery);
}

export function filterCatalogResources(resources, { kind, query = '', tag, status, license = '' } = {}) {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const normalizedLicense = license.trim();
  return resources.filter(
    (resource) =>
      matchesKindTagStatus(resource, { kind, tag, status }) &&
      matchesCatalogQuery(resource, normalizedQuery) &&
      (!normalizedLicense || matchesLicense(resource, normalizedLicense)),
  );
}

const unsupportedFormats = new Set(['UNSUPPORTED_CATALOG_VERSION', 'UNSUPPORTED_RESOURCE_KIND']);

/** The code reported for a catalog that could not be read: only an unsupported format is told apart. */
export function unavailableCatalogCode({ code }) {
  return unsupportedFormats.has(code) ? code : 'CATALOG_UNAVAILABLE';
}

function packageKey(offer) {
  if (!offer.packagePath || !offer.ref) return null;
  return JSON.stringify([offer.catalog, offer.packagePath, offer.ref, offer.name]);
}

export function groupPluginOffers(offers) {
  const groups = [];
  const indexed = new Map();

  for (const offer of offers) {
    const key = packageKey(offer);
    const group = key ? indexed.get(key) : undefined;
    if (group) {
      group.offers.push(offer);
      continue;
    }

    const next = { id: offer.id, name: offer.name, offers: [offer] };
    groups.push(next);
    if (key) indexed.set(key, next);
  }

  return groups;
}
