import { useState } from 'react';

import type { CatalogResource } from '../../core/resources/model.js';

const initialFilters = { query: '', kind: 'all', catalog: 'all', license: 'all' };

export function useResourceFilters() {
  const [filters, set] = useState(initialFilters);
  return { filters, set };
}

function choices(values: Array<string | undefined>): string[] {
  return [...new Set(values.filter((value): value is string => Boolean(value)))].sort((a, b) => a.localeCompare(b));
}

export function resourceFilterOptions(resources: CatalogResource[], labels: Map<CatalogResource, string>) {
  return {
    kind: choices(resources.map(({ kind }) => kind)),
    catalog: choices(resources.map((resource) => labels.get(resource))),
    license: choices(resources.flatMap(({ license_status, license_spdx }) => [license_status, license_spdx])),
  };
}

export function ResourceFilters({
  filters,
  set,
  options,
  sort,
  sortOptions,
  onSortChange,
}: {
  filters: typeof initialFilters;
  set: (filters: typeof initialFilters) => void;
  options: Record<'kind' | 'catalog' | 'license', string[]>;
  sort: string;
  sortOptions: readonly { value: string; label: string }[];
  onSortChange: (sort: string) => void;
}) {
  return (
    <div className="filters" role="search" aria-label="Filter resources">
      <label>
        Search
        <input
          type="search"
          placeholder="Find a resource"
          value={filters.query}
          onChange={(event) => set({ ...filters, query: event.target.value })}
        />
      </label>
      {(
        [
          ['kind', 'Kind', 'All kinds'],
          ['catalog', 'Catalog', 'All catalogs'],
          ['license', 'License', 'All licenses'],
        ] as const
      ).map(([field, label, all]) => (
        <label key={field}>
          {label}
          <select value={filters[field]} onChange={(event) => set({ ...filters, [field]: event.target.value })}>
            <option value="all">{all}</option>
            {options[field].map((value) => (
              <option key={value} value={value}>
                {value === '-' && field === 'catalog'
                  ? 'No catalog'
                  : value === 'not-declared' && field === 'license'
                    ? 'Not declared'
                    : value}
              </option>
            ))}
          </select>
        </label>
      ))}
      <label>
        Sort by
        <select value={sort} onChange={(event) => onSortChange(event.target.value)}>
          {sortOptions.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {filters.query || filters.kind !== 'all' || filters.catalog !== 'all' || filters.license !== 'all' ? (
        <div className="active-filters" aria-label="Active filters">
          <span>
            {Number(Boolean(filters.query)) +
              Number(filters.kind !== 'all') +
              Number(filters.catalog !== 'all') +
              Number(filters.license !== 'all')}{' '}
            active
          </span>
          {filters.query ? (
            <button type="button" aria-label="Clear search filter" onClick={() => set({ ...filters, query: '' })}>
              Search: {filters.query} ×
            </button>
          ) : null}
          {(
            [
              ['kind', 'Kind'],
              ['catalog', 'Catalog'],
              ['license', 'License'],
            ] as const
          ).map(([field, label]) =>
            filters[field] !== 'all' ? (
              <button
                key={field}
                type="button"
                aria-label={`Clear ${label.toLowerCase()} filter`}
                onClick={() => set({ ...filters, [field]: 'all' })}
              >
                {label}: {filters[field] === '-' ? 'No catalog' : filters[field]} ×
              </button>
            ) : null,
          )}
          <button type="button" className="clear-filters" onClick={() => set(initialFilters)}>
            Clear all
          </button>
        </div>
      ) : null}
    </div>
  );
}
