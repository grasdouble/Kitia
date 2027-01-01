import { pluginClientNames } from './installed.js';

// What Add searches, and in which order it lists the results. No rendering here.

const wordsOf = (query) => query.toLocaleLowerCase().split(/\s+/).filter(Boolean);

export function sourcePathOf({ path, entry, kind }) {
  if (kind === 'skill' || !entry || path === '.') return path ?? entry;
  return `${path}/${entry}`;
}

function resourceValues(resource) {
  const { catalog, kind, id, name, description, licenseStatus, licenseSpdx, category, owner, tags = [] } = resource;
  const { status, use_when, example, expected_output, sourceRepository } = resource;
  const about = [catalog, kind, id, name, description, licenseStatus, licenseSpdx, category, owner, ...tags];
  return [...about, status, use_when, example, expected_output, sourceRepository, sourcePathOf(resource)];
}

function groupValues({ offers }) {
  const values = offers.flatMap((offer) => [
    offer.catalog,
    offer.repository,
    offer.packagePath,
    offer.id,
    offer.name,
    offer.description,
    offer.client,
    pluginClientNames[offer.client],
  ]);
  return ['plugin', ...values];
}

function matches(resource, words) {
  const text = (resource.offers ? groupValues(resource) : resourceValues(resource))
    .filter(Boolean)
    .join(' ')
    .toLocaleLowerCase();
  return words.every((word) => text.includes(word));
}

// The fields that make a result more relevant, by weight.
const weightedFields = [
  [100, ({ id }) => [id]],
  [60, ({ tags = [] }) => tags],
  [35, ({ category, owner }) => [category, owner]],
  [20, ({ description, use_when }) => [description, use_when]],
  [
    10,
    (resource) => [
      resource.catalog,
      resource.kind,
      resource.status,
      resource.licenseStatus,
      resource.sourceRepository,
      sourcePathOf(resource),
    ],
  ],
];

function valueScore(value, word, weight) {
  const text = String(value ?? '').toLocaleLowerCase();
  if (text === word) return weight * 3;
  if (text.startsWith(word)) return weight * 2;
  return text.includes(word) ? weight : 0;
}

function wordScore(resource, word) {
  return Math.max(
    ...weightedFields.flatMap(([weight, valuesOf]) =>
      valuesOf(resource).map((value) => valueScore(value, word, weight)),
    ),
    0,
  );
}

// A word found only in a field without a weight leaves the result after the others.
function relevance(resource, words) {
  const scores = words.map((word) => wordScore(resource, word));
  return scores.every(Boolean) ? scores.reduce((sum, score) => sum + score, 0) : 0;
}

export function resourceName(resource) {
  return resource.offers ? resource.name : resource.id;
}

export function resourceCatalog(resource) {
  return resource.catalog ?? resource.offers?.[0]?.catalog ?? '';
}

function compare(left, right, sort) {
  const catalogs = sort === 'catalog' ? resourceCatalog(left).localeCompare(resourceCatalog(right)) : 0;
  return catalogs || resourceName(left).localeCompare(resourceName(right));
}

// The rows that hold every word of the query: the most relevant resources first, then the plugins, unless a sort is chosen.
export function arrangeRows(rows, { filter, sort }) {
  const words = wordsOf(filter);
  const found = rows.filter(({ resource }) => matches(resource, words));
  if (sort) return found.sort((left, right) => compare(left.resource, right.resource, sort));
  if (!words.length) return found;
  const score = new Map(found.map(({ resource }) => [resource, resource.offers ? -1 : relevance(resource, words)]));
  return found.sort((left, right) => score.get(right.resource) - score.get(left.resource));
}
