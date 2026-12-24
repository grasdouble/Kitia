import { Box, Text, useFocus, useInput } from 'ink';
import { createElement as h, useId } from 'react';

import { FacetControl, handleMenuInput, useFacetMenu } from '../catalogs/facet-menu.js';
import { InventorySummary, SectionTitle } from '../dashboard/chrome.js';
import { useKeyboardOwners } from '../dashboard/ownership.js';
import {
  Action,
  Box as DashboardBox,
  Field,
  RowListed,
  safeText,
  Select,
  useDashboardActive,
} from '../dashboard/primitives.js';
import { DASHBOARD_THEME } from '../dashboard/theme.js';
import { DetailsPane, ResourceList, ResourceRow, Workspace } from '../dashboard/workspace.js';

const { semantic } = DASHBOARD_THEME;

// In the legacy order. `values` names the option list and, in the plural, the facet.
const facetControls = [
  { label: 'Kind', field: 'kind', values: 'kinds', key: 'k' },
  { label: 'Catalog', field: 'catalog', values: 'catalogs', key: 'c' },
  { label: 'License', field: 'license', values: 'licenses', key: 'l' },
];

const destinations = [
  ['Standard', ['.agents/skills/']],
  ['GitHub Copilot', ['.github/', '.copilot/']],
  ['Claude Code', ['.claude/']],
  ['Mistral Vibe', ['.vibe/']],
];

const issueLabels = {
  UPDATE_AVAILABLE: 'Update available',
  UPDATE_STATUS_UNKNOWN: 'Update status unknown — refresh catalogs or update manually',
};

function installedFor({ paths }) {
  return destinations
    .filter(([, prefixes]) => paths.some((path) => prefixes.some((prefix) => path.startsWith(prefix))))
    .map(([label]) => label)
    .join(' · ');
}

function issueLine({ code, paths }) {
  return `${issueLabels[code] ?? code}${paths?.length ? `: ${paths.join(', ')}` : ''}`;
}

function statusLabel({ updateAvailable, status }) {
  return updateAvailable ? 'Update available' : `${status[0].toUpperCase()}${status.slice(1)}`;
}

function detailFields(resource) {
  const { catalog, licenseSpdx, licenseStatus, sourceRef, paths, issues, managed, sourceRepository } = resource;
  return [
    ['CATALOG', catalog !== '-' && catalog],
    ['LICENSE', licenseSpdx || licenseStatus],
    ['INSTALLED REVISION', sourceRef?.slice(0, 7)],
    ['INSTALLED FOR', installedFor(resource)],
    ['INSTALLED PATH', paths.join(' · ')],
    ['ISSUES', issues.map(issueLine).join(' · ')],
    ['NOTE', !managed && 'Not managed by Kitia; removal requires two confirmations.'],
    ['SOURCE', sourceRepository && `https://github.com/${sourceRepository}`],
    ['SOURCE PATH', resource.sourcePath],
  ].filter(([, value]) => value);
}

// As in the legacy TUI, an unmanaged copy without a description of its own is described by its paths.
function descriptionOf({ description, managed, paths }) {
  return description || (managed ? 'No description available.' : paths.join(', '));
}

function resourceDetails(resource) {
  return [
    h(Text, { key: 'kind', color: semantic.kind[resource.kind] }, resource.kind),
    h(Box, { key: 'id', marginTop: 1 }, h(Text, { bold: true }, safeText(resource.id))),
    h(Box, { key: 'description', marginTop: 1 }, h(Text, { color: semantic.muted }, safeText(descriptionOf(resource)))),
    ...detailFields(resource).map(([label, value]) =>
      h(
        Box,
        { key: label, flexDirection: 'column', marginTop: 1 },
        h(Text, { bold: true }, label),
        h(Text, { color: semantic.muted }, safeText(value)),
      ),
    ),
  ];
}

function emptyDetails(resources, warnings) {
  if (warnings.length) return 'No resource selected; see scan warnings above.';
  return resources.length ? 'No matching resource selected.' : 'No resources found.';
}

// Every action stays mounted, listed or not: Ink orders Tab stops by mounting.
function resourceActions(resource, operations) {
  const run = (applies, action) => (applies ? () => action(resource) : undefined);
  const unmanaged = resource?.managed === false;
  return [
    ['update', 'Update resource', 'u', run(resource?.updateAvailable, (item) => operations.change('update', item))],
    ['remove', unmanaged ? 'Remove' : 'Uninstall', undefined, removal(resource, operations)],
    ['preview', 'Preview / audit', 'p', run(resource, operations.preview)],
    [
      'contribute',
      unmanaged ? 'Contribute' : 'Propose local changes',
      undefined,
      run(resource && operations.contribute, operations.contribute),
    ],
    ['revision', 'Revisions', 'v', run(resource?.sourceKey, operations.history)],
  ];
}

function removal(resource, operations) {
  if (!resource) return undefined;
  return () => operations.change(resource.managed ? 'uninstall' : 'remove', resource);
}

function detailsPane({ view, resource, resources, operations }, warnings) {
  const footer = h(
    DashboardBox,
    { row: true, controls: 'details' },
    resourceActions(resource, operations).map(([id, label, shortcut, onActivate]) =>
      h(
        RowListed,
        { key: id, value: view.showDetails && Boolean(onActivate) },
        h(Action, { label, shortcut, disabled: !onActivate, onActivate }),
      ),
    ),
  );
  return h(
    DetailsPane,
    { inventory: true, footer, scrollKey: resource?.key, hidden: !view.showDetails },
    h(SectionTitle, null, 'DETAILS'),
    resource ? resourceDetails(resource) : h(Text, { color: semantic.muted }, emptyDetails(resources, warnings)),
  );
}

// The inventories of both scopes and the catalogs report what could not be read.
function warningLines({ scope, error, otherError, current }) {
  const otherScope = scope === 'user' ? 'project' : 'user';
  const failures = [
    [scope, error],
    [otherScope, otherError],
  ].flatMap(([name, failure]) =>
    failure ? [`${name.toUpperCase()} · ${failure.code ? `${failure.code}: ` : ''}${failure.message}`] : [],
  );
  return [...failures, ...(current?.errors ?? [])];
}

function Facet({ facet, value, active, open }) {
  const focusId = useId();
  const shown = `${value || `All ${facet.values}`} ▾`;
  return h(FacetControl, {
    label: facet.label,
    value: shown,
    // Room for a `catalog[folder]` value, up to a point; the search takes what is left.
    width: Math.min(32, Math.max(20, shown.length + 4)),
    focusId,
    active,
    onActivate: active ? (anchor) => open(facet, anchor, focusId) : undefined,
  });
}

function Sort({ value, options, active, onChange }) {
  const focusId = useId();
  const index = options.findIndex((option) => option.value === value);
  return h(FacetControl, {
    label: 'Sort by',
    value: options[index].label,
    width: 12,
    focusId,
    active,
    onActivate: active ? () => onChange(options[(index + 1) % options.length].value) : undefined,
  });
}

// The list is a single Tab stop, after the controls and actions.
function ListStop({ id, active }) {
  useFocus({ id, isActive: active });
  return null;
}

// The facet menu, and the keys of the screen that belong to no control.
function useInventoryKeys({ view, setView, setFilter, select, facets, resource, operations, active }) {
  const values = { kinds: facets.kind, catalogs: facets.catalog, licenses: facets.license };
  // As in the legacy TUI, a new query or facet value starts from its first result.
  const filterBy = (field, value) => {
    setFilter((filter) => ({ ...filter, [field]: value }));
    select(undefined);
  };
  const choose = ({ field }, value) => filterBy(field, value);
  const menu = useFacetMenu(view.filter, values, choose);
  const owners = useKeyboardOwners();
  const cycle = (facet) => {
    const choices = ['', ...(facet.field === 'catalog' ? facets.cycledCatalog : values[facet.values])];
    choose(facet, choices[(choices.indexOf(view.filter[facet.field]) + 1) % choices.length]);
  };
  // Delete removes; Backspace edits the query while there is one.
  const erase = (key) => {
    const { query } = view.filter;
    if (key.backspace && query) return filterBy('query', query.slice(0, -1));
    removal(resource, operations)?.();
  };
  useInput(
    (input, key) => {
      if (menu.input) return handleMenuInput(input, key, menu.input);
      if (owners?.size || key.ctrl) return;
      if (input === 'd') return setView((current) => ({ ...current, showDetails: !current.showDetails }));
      if (key.delete || key.backspace) return erase(key);
      const facet = facetControls.find((entry) => entry.key === input);
      if (facet) cycle(facet);
    },
    { isActive: active },
  );
  return { menu, filterBy };
}

function filterRow({ view, orders }, { menu, filterBy }, active) {
  return h(
    Box,
    { gap: 1 },
    h(Field, { label: 'Search', value: view.filter.query, onChange: (query) => filterBy('query', query) }),
    facetControls.map((facet) =>
      h(Facet, { key: facet.field, facet, value: view.filter[facet.field], active, open: menu.open }),
    ),
    h(Sort, { value: view.filter.sort, options: orders, active, onChange: (sort) => filterBy('sort', sort) }),
  );
}

function toolbarRow({ refresh, go, operations, updates }) {
  return h(
    DashboardBox,
    { row: true, controls: 'toolbar', flush: true },
    h(Action, { label: 'Refresh inventory', shortcut: 'r', onActivate: refresh }),
    h(Action, {
      label: `Update all (${updates.length})`,
      shortcut: 'U',
      disabled: !updates.length,
      onActivate: () => operations.bulk(updates),
    }),
    h(Action, { label: 'Add', shortcut: 'a', onActivate: () => go('browse') }),
    h(Action, { label: 'Manage Catalog', shortcut: 'g', onActivate: () => go('catalogs') }),
  );
}

function scopeRow({ scope, switchScope, scopes, view, setView }) {
  return h(
    DashboardBox,
    { row: true, controls: 'toolbar', flush: true },
    h(Select, { label: 'Scope', options: scopes, value: scope, onChange: switchScope, shortcuts: ['1', '2'] }),
    h(Action, {
      label: view.showUnmanaged ? 'Hide unmanaged' : 'Show unmanaged',
      shortcut: 'h',
      onActivate: () => setView((current) => ({ ...current, showUnmanaged: !current.showUnmanaged })),
    }),
  );
}

export function InventoryScreen(model) {
  const { scope, current, other, loading, visible, resource, select } = model;
  const active = useDashboardActive();
  const listId = useId();
  const keys = useInventoryKeys({ ...model, active });
  const warnings = warningLines(model);
  const [project, user] = scope === 'project' ? [current, other] : [other, current];
  return h(
    DashboardBox,
    { inventory: true },
    h(InventorySummary, { project: project?.resources, user: user?.resources }),
    // Tab reaches the scope before the filters and actions drawn above it.
    h(
      Box,
      { flexDirection: 'column-reverse', flexShrink: 0 },
      scopeRow(model),
      h(Box, { flexDirection: 'column' }, filterRow(model, keys, active), toolbarRow(model)),
    ),
    warnings.map((line) => h(Text, { key: line, color: semantic.warning }, safeText(line))),
    h(
      Workspace,
      { inventory: true, joined: true, bounded: true },
      h(
        ResourceList,
        { listId, empty: loading ? 'Loading inventory…' : 'No matching resources.' },
        visible.map((item) =>
          h(ResourceRow, {
            key: item.key,
            name: item.id,
            kind: item.kind,
            status: statusLabel(item),
            selected: item === resource,
            onActivate: () => select(item.key),
          }),
        ),
      ),
      detailsPane(model, warnings),
    ),
    h(ListStop, { id: listId, active }),
    keys.menu.element,
  );
}
