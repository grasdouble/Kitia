import { createElement, useId, useState } from 'react';

const clientNames = { claude: 'Claude', copilot: 'Copilot', omp: 'Oh My Pi' };

function addGroup(groups, known, source, registration) {
  const key = source.recognizedId ? `recognized:${source.recognizedId}` : `unrecognized:${groups.length}`;
  let group = known.get(key);
  if (!group) {
    group = { key, name: source.name, source, origins: [], registrations: [] };
    known.set(key, group);
    groups.push(group);
  }
  if (source.catalog && !group.origins.includes(source.catalog)) {
    group.source = source;
    group.origins.push(source.catalog);
  }
  if (registration) group.registrations.push(registration);
}

function marketplaceGroups(registrations, discovered) {
  const groups = [];
  const known = new Map();
  for (const registration of registrations) addGroup(groups, known, registration, registration);
  for (const source of discovered) addGroup(groups, known, source, null);
  return groups;
}

function groupLabel(group) {
  const clients = group.registrations.map(({ client }) => clientNames[client] ?? client).join(', ');
  const origin = group.origins.length ? ` · ${group.origins.join(', ')}` : '';
  return `${group.name}${origin}${clients ? ` · ${clients}` : ' · unregistered'}`;
}

function matchesGroup(group, filter) {
  return groupLabel(group).toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase());
}

function sortGroups(groups, sort) {
  return groups.sort((left, right) => {
    const leftValue = sort === 'source' ? left.origins.join(', ') : left.name;
    const rightValue = sort === 'source' ? right.origins.join(', ') : right.name;
    return leftValue.localeCompare(rightValue) || left.name.localeCompare(right.name);
  });
}

function registrationActions(group, Action, props) {
  return group.registrations.flatMap((registration) => {
    const client = clientNames[registration.client] ?? registration.client;
    return [
      createElement(Action, {
        key: `refresh:${registration.client}:${registration.registrationId}`,
        label: `Refresh ${client}`,
        onActivate: () => props.onRefresh(registration.client, registration.registrationId),
      }),
      createElement(Action, {
        key: `remove:${registration.client}:${registration.registrationId}`,
        label: `Remove ${client}`,
        onActivate: () => props.onRemove(registration.client, registration.registrationId),
      }),
    ];
  });
}

function sourceActions(group, Action, Choice, props, selected, toggle, register) {
  const registered = new Set(group.registrations.map(({ client }) => client));
  const eligible = props.clients.filter((client) => !registered.has(client));
  return [
    ...eligible.map((client) =>
      createElement(Choice, {
        key: `choice:${client}`,
        client: clientNames[client] ?? client,
        checked: selected.includes(client),
        onToggle: () => toggle(group.key, client),
      }),
    ),
    createElement(Action, {
      key: `register:${group.key}`,
      label: 'Register selected clients',
      onActivate: () => register(group, selected),
    }),
  ];
}

function browseAction(group, Action, props) {
  if (!group.origins.length) return [];
  return [
    createElement(Action, {
      key: `browse:${group.key}`,
      label: `Browse ${group.name} offers`,
      onActivate: () =>
        props.onBrowse(
          group.source.id ?? (group.key.startsWith('recognized:') ? group.key.slice(11) : null),
          group.registrations,
        ),
    }),
  ];
}

function outcomeRows(group, State, outcomes) {
  return (outcomes[group.key] ?? []).map(({ client, ok, error }) => {
    const status = ok ? 'registered' : `failed${error ? `: ${error}` : ''}`;
    return createElement(State, { key: `result:${client}`, label: `${clientNames[client] ?? client}: ${status}` });
  });
}

function groupRow(group, Row, Action, Choice, State, props, selected, toggle, register, outcomes) {
  const actions = [
    ...browseAction(group, Action, props),
    ...registrationActions(group, Action, props),
    ...sourceActions(group, Action, Choice, props, selected, toggle, register),
    ...outcomeRows(group, State, outcomes),
  ];
  return createElement(Row, { key: group.key, label: groupLabel(group), actions });
}

function toggleSelection(setSelected, groupKey, client) {
  setSelected((current) => {
    const selected = current[groupKey] ?? [];
    const next = selected.includes(client) ? selected.filter((item) => item !== client) : [...selected, client];
    return { ...current, [groupKey]: next };
  });
}

function offerStatuses(result) {
  return [
    ...(result?.empty ?? []).map(
      ({ client, name }) => `${clientNames[client] ?? client}: ${name ?? 'No offers found'}`,
    ),
    ...(result?.unavailable ?? []).map(
      ({ client, name, error: detail }) =>
        `${clientNames[client] ?? client}: ${name ?? 'Unavailable'}${detail ? ` · ${detail.message ?? detail}` : ''}`,
    ),
  ];
}

function offerRows(offers, Row) {
  return offers.map((offer) =>
    createElement(Row, {
      key: offer.id,
      label: `${offer.name ?? offer.id}${offer.description ? ` · ${offer.description}` : ''}`,
    }),
  );
}

function offerState(State, condition, label) {
  return condition ? createElement(State, { label }) : null;
}

function createOffersList(List, Row, offers, available) {
  return available ? createElement(List, null, ...offerRows(offers, Row)) : null;
}

export function createNativeMarketplaceOfferResult({ Section, Heading, List, Row, State }) {
  return function NativeMarketplaceOfferResult({ result, loading = false, error, filter = '' }) {
    const normalizedFilter = filter.trim().toLocaleLowerCase();
    const offers = (result?.offers ?? []).filter((offer) =>
      `${offer.name ?? ''} ${offer.id ?? ''} ${offer.description ?? ''}`.toLocaleLowerCase().includes(normalizedFilter),
    );
    const available = !loading && !error;
    const emptyLabel = filter ? 'No offers match the filter' : 'No native marketplace offers found';
    return createElement(
      Section,
      { 'aria-label': 'Native marketplace offers' },
      createElement(Heading, null, 'Native marketplace offers'),
      offerState(State, loading, 'Loading native marketplace offers'),
      offerState(State, Boolean(error), `Marketplace offers failed: ${error?.message ?? error}`),
      createOffersList(List, Row, offers, available),
      offerState(State, available && !offers.length, emptyLabel),
      ...offerStatuses(result).map((label) => createElement(State, { key: label, label })),
    );
  };
}

export function createNativeMarketplaceList(primitives) {
  const { Section, Heading, Filter, Sort, Reload, List, Row, Action, Choice, State } = primitives;
  return function NativeMarketplaceList(props) {
    const headingId = `${useId()}-marketplaces-heading`;
    const [localFilter, setLocalFilter] = useState('');
    const [localSort, setLocalSort] = useState('name');
    const filter = props.filter ?? localFilter;
    const sort = props.sort ?? localSort;
    const changeFilter = props.onFilterChange ?? setLocalFilter;
    const changeSort = props.onSortChange ?? setLocalSort;
    const [selected, setSelected] = useState({});
    const [outcomes, setOutcomes] = useState({});
    const groups = sortGroups(
      marketplaceGroups(props.registrations, props.discovered).filter((group) => matchesGroup(group, filter)),
      sort,
    );
    const register = async (group, clients) => {
      if (clients.length === 0) return;
      const results = await props.onRegister(group.source, clients);
      setOutcomes((current) => ({ ...current, [group.key]: results }));
      setSelected((current) => ({ ...current, [group.key]: [] }));
    };
    const rows = groups.map((group) =>
      groupRow(
        group,
        Row,
        Action,
        Choice,
        State,
        props,
        selected[group.key] ?? [],
        (key, client) => toggleSelection(setSelected, key, client),
        register,
        outcomes,
      ),
    );
    const statuses = [
      ...props.unavailable.map(({ client }) => `${clientNames[client] ?? client} unavailable`),
      ...props.empty.map((client) => `${clientNames[client] ?? client} has no registered marketplaces`),
    ];
    return createElement(
      Section,
      { 'aria-labelledby': headingId },
      createElement(Heading, { id: headingId }, props.title),
      createElement(Filter, { value: filter, onChange: changeFilter }),
      createElement(Sort, { value: sort, onChange: changeSort }),
      Reload ? createElement(Reload, { onActivate: props.onReload }) : null,
      createElement(List, null, rows),
      ...statuses.map((label) => createElement(State, { key: label, label })),
    );
  };
}
