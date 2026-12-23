import { createElement, Fragment, useId, useState } from 'react';

function freshness(catalog) {
  if (catalog.unavailable) return `Unavailable${catalog.error ? `: ${catalog.error}` : ''}`;
  return catalog.freshness ?? catalog.status ?? 'Unknown';
}

function count(catalog, keys) {
  for (const key of keys) if (Number.isFinite(catalog[key])) return catalog[key];
  return 0;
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
  const mappings = catalog.customMappings ?? catalog.mappings ?? {};
  const mappingCount = Array.isArray(mappings) ? mappings.length : Object.keys(mappings).length;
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
  const mappings = selected.customMappings ?? selected.mappings;
  return createElement(
    Details,
    { title: 'Details' },
    createElement(Detail, { label: 'Name', value: selected.name }),
    createElement(Detail, { label: 'Repository', value: selected.url }),
    createElement(Detail, { label: 'Freshness', value: freshness(selected) }),
    createElement(Detail, { label: 'Resources', value: resourceCount(selected) }),
    createElement(Detail, { label: 'Installed', value: installedLabel(selected) }),
    createElement(Detail, { label: 'Custom mappings', value: JSON.stringify(mappings ?? {}, null, 2) }),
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
        `${catalog.id} ${catalog.name} ${catalog.url}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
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
