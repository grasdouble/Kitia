import { createElement, Fragment, useId, useState } from 'react';

function freshness(catalog) {
  if (catalog.unavailable) return `Unavailable${catalog.error ? `: ${catalog.error}` : ''}`;
  return catalog.freshness ?? catalog.status ?? 'Unknown';
}

function count(catalog, keys) {
  for (const key of keys) if (Number.isFinite(catalog[key])) return catalog[key];
  return 0;
}

// The mappings a catalog's forms and details show: a path, or several, for each kind. The registry lists them as
// entries.
export function catalogMappings({ entries, mappings = {} }) {
  if (!entries) return mappings;
  const paths = {};
  for (const { kind, path } of entries) paths[kind] = kind in paths ? [paths[kind], path].flat() : path;
  return paths;
}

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

// A catalog configuration is the version-1 registry: sources with a name, a repository and their mappings.
export function parseCatalogConfiguration(text) {
  const document = JSON.parse(text);
  if (document?.catalog_version !== 1 || !Array.isArray(document.sources) || !document.sources.length) {
    throw new Error('Configuration must include catalog_version 1 and a non-empty sources array.');
  }
  return document;
}

export function catalogImportConflict(source, catalogs) {
  return catalogs.some(
    (catalog) =>
      nameKey(catalog.name) === nameKey(source?.name) ||
      repositoryKey(catalog.url) === repositoryKey(source?.repository),
  );
}

// The chosen entries, and the already configured ones so that the result lists them as ignored.
export function catalogImportSelection(document, isChosen, catalogs) {
  const sources = document.sources.filter(
    (source, index) => isChosen(index) || catalogImportConflict(source, catalogs),
  );
  return { ...document, sources };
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

export const CATALOG_SORT_OPTIONS = Object.freeze(['name', 'url', 'freshness', 'resources', 'installed']);

const resourceCount = (catalog) => count(catalog, ['resourceCount', 'resources']);
const installedCount = (catalog) => count(catalog, ['installedCount', 'installed']);

export function catalogInstalledCountStatus(catalog) {
  if (catalog.installedCount === null) return 'unavailable';
  return catalog.installedCountPartial ? 'partial' : 'complete';
}

function installedLabel(catalog, row = false) {
  const status = catalogInstalledCountStatus(catalog);
  if (status === 'unavailable') return row ? 'installed count unavailable' : 'Unavailable';
  const value = `${installedCount(catalog)}${row ? ' installed' : ''}`;
  return status === 'partial' ? `${value} (partial)` : value;
}

const catalogComparators = {
  name: (a, b) => a.name.localeCompare(b.name),
  url: (a, b) => a.url.localeCompare(b.url),
  freshness: (a, b) => freshness(a).localeCompare(freshness(b)),
  resources: (a, b) => resourceCount(b) - resourceCount(a),
  installed: (a, b) => installedCount(b) - installedCount(a),
};

function compareCatalogs(sort, a, b) {
  const compare = Object.hasOwn(catalogComparators, sort) ? catalogComparators[sort] : catalogComparators.name;
  return compare(a, b) || catalogComparators.name(a, b) || a.id.localeCompare(b.id);
}

function label(catalog) {
  const resources = resourceCount(catalog);
  const installed = installedLabel(catalog, true);
  const mappingCount = Object.values(catalogMappings(catalog)).flat().filter(Boolean).length;
  return `${catalog.name} · ${catalog.url} · ${freshness(catalog)} · ${resources} resources · ${installed} · ${mappingCount} custom mappings`;
}

function renderCatalogOptions(Option, catalogs, selectedId, props, setActiveId) {
  return catalogs.map((catalog) =>
    createElement(Option, {
      key: catalog.id,
      id: catalog.id,
      catalog,
      label: label(catalog),
      selected: catalog.id === selectedId,
      onSelect: () => {
        setActiveId(catalog.id);
        props.onSelect?.(catalog.id);
      },
      actions: [
        { label: 'Edit', onAction: () => props.onEdit?.(catalog) },
        { label: 'Remove', onAction: () => props.onRemove?.(catalog.id) },
        { label: 'Refresh', onAction: () => props.onRefresh?.(catalog.id) },
      ],
    }),
  );
}

function renderSelectedDetails(Details, Detail, selected) {
  if (!selected) return null;
  return createElement(
    Details,
    { title: 'Details' },
    createElement(Detail, { label: 'Name', value: selected.name }),
    createElement(Detail, { label: 'Repository', value: selected.url }),
    createElement(Detail, { label: 'Freshness', value: freshness(selected) }),
    createElement(Detail, { label: 'Resources', value: resourceCount(selected) }),
    createElement(Detail, { label: 'Installed', value: installedLabel(selected) }),
    createElement(Detail, { label: 'Custom mappings', value: JSON.stringify(catalogMappings(selected), null, 2) }),
  );
}

function renderUnavailableDetails(Details, Detail, unavailable) {
  if (!unavailable?.length) return null;
  return createElement(
    Details,
    { title: 'Catalog definitions unavailable' },
    unavailable.map((entry, index) =>
      createElement(Detail, {
        key: entry.id ?? index,
        label: entry.id ?? 'Catalog source',
        value: entry.error ?? String(entry),
      }),
    ),
  );
}

function renderOutcomeDetails(Details, Detail, outcome) {
  if (!outcome) return null;
  return createElement(Details, { title: 'Last action' }, createElement(Detail, { label: 'Status', value: outcome }));
}

function chooseCatalog(source, visible, requested, active, selectFirst) {
  const id = requested ?? active;
  return source.find((catalog) => catalog.id === id) ?? (selectFirst ? visible[0] : null);
}

export function createCatalogManager(primitives) {
  const {
    Section,
    Heading,
    Search,
    Sort,
    Actions,
    CatalogLayout = Fragment,
    List,
    Option,
    Details,
    Detail,
    Action,
  } = primitives;
  return function CatalogManager(props) {
    const id = useId();
    const [activeId, setActiveId] = useState(props.selectedId ?? null);
    const query = props.query ?? '';
    const sort = props.sort ?? 'name';
    const sourceCatalogs = props.catalogs ?? [];
    const catalogs = [...sourceCatalogs]
      .filter((catalog) =>
        `${catalog.name} ${catalog.url}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
      )
      .sort((a, b) => compareCatalogs(sort, a, b));
    const selected = chooseCatalog(sourceCatalogs, catalogs, props.selectedId, activeId, props.selectFirst);
    return createElement(
      Section,
      { 'aria-labelledby': `${id}-heading` },
      createElement(Heading, { id: `${id}-heading`, children: props.title ?? 'Catalogs' }),
      createElement(Search, { value: query, onChange: props.onQueryChange }),
      createElement(Sort, { value: sort, options: CATALOG_SORT_OPTIONS, onChange: props.onSortChange }),
      createElement(
        Actions,
        null,
        createElement(Action, { label: 'Add catalog', onAction: props.onAdd }),
        createElement(Action, { label: 'Add from preset', onAction: props.onAddPreset }),
        createElement(Action, { label: 'Import configuration', onAction: props.onImportConfiguration }),
        createElement(Action, { label: 'Export configuration', onAction: props.onExportConfiguration }),
        createElement(Action, { label: 'Refresh all catalogs', onAction: props.onRefreshAll }),
      ),
      createElement(
        CatalogLayout,
        null,
        createElement(List, null, ...renderCatalogOptions(Option, catalogs, selected?.id, props, setActiveId)),
        renderSelectedDetails(Details, Detail, selected),
        renderUnavailableDetails(Details, Detail, props.unavailable),
        renderOutcomeDetails(Details, Detail, props.outcome),
      ),
    );
  };
}
