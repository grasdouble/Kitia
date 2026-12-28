import { createElement, useId, useState } from 'react';

const pluginScopeChoices = {
  claude: ['user', 'project', 'local'],
  copilot: ['user', 'project'],
  omp: ['user', 'project'],
};

const nativeClientNames = { claude: 'Claude', copilot: 'Copilot', omp: 'Oh My Pi' };

function scopeGroups(plugins) {
  const groups = new Map();
  for (const plugin of plugins) {
    const scope = plugin.scope ?? 'Scope not reported';
    const key = `${plugin.client}\u0000${scope}`;
    const group = groups.get(key) ?? { client: plugin.client, scope, plugins: [] };
    group.plugins.push(plugin);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export function createNativePluginInventory({ Section, Heading, Reload, List, Group, Row, Action, State }) {
  return function NativePluginInventory({
    title = 'Installed native plugins',
    plugins = [],
    clients = [],
    onAction,
    onInspect,
    onReload,
  }) {
    const clientRecords = clients.map((client) => (typeof client === 'string' ? { client, issues: [] } : client));
    const availableClients = new Map(clientRecords.map((record) => [record.client, record]));
    for (const { client } of plugins) {
      if (!availableClients.has(client)) availableClients.set(client, { client, issues: [] });
    }
    return createElement(
      Section,
      null,
      createElement(Heading, null, title),
      onReload && Reload ? createElement(Reload, { label: 'Reload native plugins', onActivate: onReload }) : null,
      plugins.length
        ? createElement(
            List,
            null,
            ...scopeGroups(plugins).map(({ client, scope, plugins: scopedPlugins }) =>
              createElement(
                Group,
                { key: `${client}-${scope}`, label: `${nativeClientNames[client] ?? client} · ${scope}` },
                ...scopedPlugins.map((plugin) =>
                  createElement(
                    Row,
                    {
                      key: `${client}-${scope}-${plugin.id}`,
                      label: `${plugin.id}${plugin.version ? ` · ${plugin.version}` : ''}`,
                    },
                    ...(onAction ? (plugin.operations ?? []) : []).map((operation) =>
                      createElement(Action, {
                        key: operation,
                        label: operation,
                        onActivate: () => onAction?.(operation, plugin),
                      }),
                    ),
                    onInspect
                      ? createElement(Action, {
                          key: 'inspect',
                          label: 'Inspect',
                          onActivate: () => onInspect(plugin),
                        })
                      : null,
                  ),
                ),
              ),
            ),
          )
        : createElement(State, { label: 'No installed native marketplace plugins.' }),
      ...[...availableClients.values()]
        .filter(({ client }) => !plugins.some((plugin) => plugin.client === client))
        .flatMap(({ client, issues = [] }) =>
          issues.length
            ? issues.map((issue, index) =>
                createElement(State, {
                  key: `${client}-issue-${index}`,
                  label: `${nativeClientNames[client] ?? client}: ${issue}`,
                }),
              )
            : [
                createElement(State, {
                  key: client,
                  label: `${nativeClientNames[client] ?? client}: no installed marketplace plugins`,
                }),
              ],
        ),
    );
  };
}

function targetKey(target) {
  return JSON.stringify([target.client, target.id]);
}

function renderCatalogTargetOffer(offer, group, selected, scopes, primitives, update, onInspect) {
  const { Row, Choice, Select, Action } = primitives;
  return createElement(
    Row,
    {
      key: targetKey(offer),
      label: `${offer.name ?? group.name} · ${nativeClientNames[offer.client] ?? offer.client}`,
    },
    createElement(Choice, {
      checked: Boolean(selected),
      label: `Select ${offer.client}`,
      onChange: () => update(offer, selected ? null : scopes[0]),
    }),
    selected && Select
      ? createElement(Select, {
          label: `${offer.client} scope`,
          value: selected.scope,
          options: scopes,
          onChange: (scope) => update(offer, scope),
        })
      : null,
    onInspect ? createElement(Action, { label: `Inspect ${offer.client}`, onActivate: () => onInspect(offer) }) : null,
  );
}

export function createCatalogPluginTargets({ Section, Heading, List, Row, Choice, Select, Action, State }) {
  return function CatalogPluginTargets({ group, targets = [], onTargetsChange, onInspect, onInstall }) {
    const chosen = new Map(targets.map((target) => [targetKey(target), target]));
    const offers = group?.offers ?? [];
    function update(offer, scope) {
      const next = new Map(chosen);
      const key = targetKey(offer);
      if (scope === null) next.delete(key);
      else next.set(key, { client: offer.client, id: offer.id, scope });
      onTargetsChange?.([...next.values()]);
    }
    return createElement(
      Section,
      null,
      createElement(Heading, null, `${group?.name ?? 'Catalog plugin'} · package targets`),
      offers.length
        ? createElement(
            List,
            null,
            ...offers.map((offer) =>
              renderCatalogTargetOffer(
                offer,
                group,
                chosen.get(targetKey(offer)),
                pluginScopeChoices[offer.client] ?? [],
                { Row, Choice, Select, Action },
                update,
                onInspect,
              ),
            ),
          )
        : createElement(State, { label: 'No package offers are available.' }),
      createElement(Action, {
        label: 'Install selected targets',
        disabled: chosen.size === 0 || !onInstall,
        onActivate: () => onInstall?.(group, [...chosen.values()]),
      }),
    );
  };
}

function inspectionTitle({ offer, resource }) {
  return `Plugin inspection · ${offer?.name ?? offer?.plugin?.id ?? resource?.name ?? resource?.id ?? ''}`;
}

export function createNativePluginInspection({ Section, Heading, Detail, List, Finding, State }) {
  return function NativePluginInspection({ result }) {
    if (!result) return null;
    const findings = result.audit?.findings ?? [];
    return createElement(
      Section,
      null,
      createElement(Heading, null, inspectionTitle(result)),
      result.ref ? createElement(Detail, { label: 'Pinned ref', value: result.ref }) : null,
      createElement(State, {
        label: result.audit?.complete ? 'Source inspection complete' : 'Source inspection incomplete',
      }),
      findings.length
        ? createElement(
            List,
            { label: 'Inspection findings' },
            ...findings.map((finding, index) =>
              createElement(Finding, { key: `${finding.code ?? finding.path ?? 'finding'}-${index}`, finding }),
            ),
          )
        : createElement(State, { label: 'No inspection findings.' }),
    );
  };
}

// What a plugin change deletes or writes beyond the plugin itself.
export function nativePluginNotice({ operation, client, scope }) {
  if (operation === 'uninstall' && client === 'claude') return 'Native uninstall can delete saved plugin data.';
  if (operation === 'install' && client === 'copilot' && scope === 'project')
    return 'Declares the plugin and its marketplace in .github/copilot/settings.json. Copilot will resolve the plugin when you open this project. Kitia does not change user activation, other repositories, or the installed version.';
  return undefined;
}

const clientNames = { claude: 'Claude', copilot: 'Copilot', omp: 'Oh My Pi' };

function registrationKey({ client, registrationId, name, source }) {
  return JSON.stringify([client, registrationId ?? name, source]);
}

// A client manages its built-in marketplaces itself: only a catalog that declares the source gives it a shared row.
function groupKey(source, declared) {
  const { recognizedId, builtIn } = source;
  if (!recognizedId || (builtIn && !declared.has(recognizedId))) return `unrecognized:${registrationKey(source)}`;
  return `recognized:${recognizedId}`;
}

function addGroup(groups, known, key, source, registration) {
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
  const declared = new Set(discovered.map(({ recognizedId }) => recognizedId));
  for (const registration of registrations)
    addGroup(groups, known, groupKey(registration, declared), registration, registration);
  for (const source of discovered) addGroup(groups, known, groupKey(source, declared), source, null);
  return groups;
}

function groupLabel(group) {
  const clients = group.registrations.map(({ client }) => clientNames[client] ?? client).join(', ');
  const origin = group.origins.length ? ` · ${group.origins.join(', ')}` : '';
  return `${group.name}${origin}${clients ? ` · ${clients}` : ' · unregistered'}`;
}

function matchesGroup(group, filter) {
  return `${groupLabel(group)} ${groupSource(group)}`.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase());
}

function sortGroups(groups, sort) {
  return groups.sort((left, right) => {
    const leftValue = sort === 'source' ? left.origins.join(', ') : left.name;
    const rightValue = sort === 'source' ? right.origins.join(', ') : right.name;
    return leftValue.localeCompare(rightValue) || left.name.localeCompare(right.name);
  });
}

// What each client does with the plugins of a marketplace it removes.
const removalNotices = {
  claude:
    'Only the user declaration is removed. If it is the last declaration, Claude can uninstall plugins and delete their saved data.',
  copilot:
    'Copilot can refuse removal while plugins from this marketplace are installed. Kitia does not force removal.',
  omp: 'Installed plugins are retained.',
};

function registrationActions(group, Action, props) {
  return group.registrations.flatMap((registration) => {
    const client = clientNames[registration.client] ?? registration.client;
    return [
      createElement(Action, {
        key: `refresh:${registration.client}:${registration.registrationId}`,
        label: `Refresh ${client}`,
        onActivate: () => props.onRefresh(registration.client, registration.registrationId),
      }),
      registration.builtIn
        ? null
        : createElement(Action, {
            key: `remove:${registration.client}:${registration.registrationId}`,
            label: `Remove ${client}`,
            onActivate: () =>
              props.onRemove(registration.client, registration.registrationId, removalNotices[registration.client]),
          }),
    ].filter(Boolean);
  });
}

// The source of a built-in or pinned marketplace cannot be added to another client, unless a catalog declares it.
function isRegistrable({ origins, registrations }) {
  const [registration] = registrations;
  if (origins.length || !registration) return true;
  return !registration.builtIn && !registration.source?.includes(' # ');
}

function sourceActions(group, Action, Choice, props, selected, toggle, register) {
  const registered = new Set(group.registrations.map(({ client }) => client));
  const eligible = isRegistrable(group) ? props.clients.filter((client) => !registered.has(client)) : [];
  if (!eligible.length) return [];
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
  if (!group.origins.length || !props.onBrowse) return [];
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

function groupSource(group) {
  const source = group.source;
  return (
    group.registrations.find((registration) => registration.source)?.source ??
    source.source ??
    source.repository ??
    source.repo ??
    source.url ??
    source.recognizedId ??
    source.id ??
    'Not reported'
  );
}

function contributionActions(Action, registrations, contribute) {
  if (!contribute) return [];
  return registrations.map((registration) =>
    createElement(Action, {
      key: `contribute:${registration.client}:${registration.name}`,
      label: `Contribute plugin to ${registration.name} (${registration.client})`,
      onActivate: () => contribute(registration),
    }),
  );
}

function groupRow(group, Row, Action, Choice, State, props, selected, toggle, register, outcomes) {
  const actions = [
    ...browseAction(group, Action, props),
    ...registrationActions(group, Action, props),
    ...sourceActions(group, Action, Choice, props, selected, toggle, register),
    ...outcomeRows(group, State, outcomes),
    ...contributionActions(Action, group.registrations, props.onContribute),
  ];
  return createElement(Row, {
    key: group.key,
    label: groupLabel(group),
    actions,
  });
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
      key: `${offer.client ?? ''}:${offer.id}`,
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
    const offers = (result?.offers ?? [])
      .map((offer) => offer.plugin ?? offer)
      .filter((offer) =>
        `${offer.name ?? ''} ${offer.id ?? ''} ${offer.description ?? ''}`
          .toLocaleLowerCase()
          .includes(normalizedFilter),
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
    const fields = [
      createElement(Filter, { key: 'search', value: filter, onChange: changeFilter }),
      createElement(Sort, { key: 'sort', value: sort, onChange: changeSort }),
    ];
    const list = createElement(List, null, rows);
    return createElement(
      Section,
      { 'aria-labelledby': headingId },
      createElement(Heading, { id: headingId }, props.title),
      fields,
      Reload ? createElement(Reload, { onActivate: props.onReload }) : null,
      list,
      ...statuses.map((label) => createElement(State, { key: label, label })),
    );
  };
}
