const nameKey = (name) =>
  String(name ?? '')
    .trim()
    .toLocaleLowerCase();
const repositoryKey = (url) =>
  String(url ?? '')
    .trim()
    .toLocaleLowerCase()
    .replace(/\/+$/u, '')
    .replace(/\.git$/u, '');

export function catalogImportConflict(source, catalogs) {
  return catalogs.some(
    (catalog) =>
      nameKey(catalog.name) === nameKey(source?.name) ||
      repositoryKey(catalog.url) === repositoryKey(source?.repository),
  );
}

const listed = (names) => names.join(', ') || 'none';

// The lines that tell what an import did: its counts, then each added, ignored and unreadable catalog.
export function catalogImportSummary({ added = [], ignored = [], refreshed = [], refreshFailures = [] } = {}) {
  return [
    `Imported ${added.length}, ignored ${ignored.length}, refreshed ${refreshed.length}, refresh failed ${refreshFailures.length}.`,
    `Added (${added.length}): ${listed(added)}`,
    `Ignored (${ignored.length}):`,
    ...ignored.map(({ name, reason }) => `${name}: ${reason}`),
    `Refreshed (${refreshed.length}): ${listed(refreshed.map(({ name, count }) => `${name} · ${count}`))}`,
    `Refresh failed (${refreshFailures.length}):`,
    ...refreshFailures.map(({ name, message }) => `${name}: ${message}`),
  ];
}

export function catalogInstalledCountStatus(catalog) {
  if (catalog.installedCount === null) return 'unavailable';
  return catalog.installedCountPartial ? 'partial' : 'complete';
}
