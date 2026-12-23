import { createElement, Fragment, useId, useState } from 'react';

function freshness(catalog) {
  if (catalog.unavailable) return `Unavailable${catalog.error ? `: ${catalog.error}` : ''}`;
  return catalog.freshness ?? catalog.status ?? 'Unknown';
}

function count(catalog, keys) {
  for (const key of keys) if (Number.isFinite(catalog[key])) return catalog[key];
  return 0;
}

function label(catalog) {
  const resources = count(catalog, ['resourceCount', 'resources']);
  const installed = count(catalog, ['installedCount', 'installed']);
  const mappings = catalog.customMappings ?? catalog.mappings ?? {};
  const mappingCount = Array.isArray(mappings) ? mappings.length : Object.keys(mappings).length;
  return `${catalog.name} · ${catalog.url} · ${freshness(catalog)} · ${resources} resources · ${installed} installed · ${mappingCount} custom mappings`;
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
    createElement(Detail, { label: 'Resources', value: count(selected, ['resourceCount', 'resources']) }),
    createElement(Detail, { label: 'Installed', value: count(selected, ['installedCount', 'installed']) }),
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
      .sort((a, b) => String(a[sort] ?? a.name).localeCompare(String(b[sort] ?? b.name)) || a.id.localeCompare(b.id));
    const selected = chooseCatalog(sourceCatalogs, catalogs, props.selectedId, activeId, props.selectFirst);
    return createElement(
      Section,
      { 'aria-labelledby': `${id}-heading` },
      createElement(Heading, { id: `${id}-heading`, children: props.title ?? 'Catalogs' }),
      createElement(Search, { value: query, onChange: props.onQueryChange }),
      createElement(Sort, { value: sort, options: ['name', 'url', 'freshness'], onChange: props.onSortChange }),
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
