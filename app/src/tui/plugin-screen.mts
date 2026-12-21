import { Box, Text, useInput } from 'ink';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { prepareMarketplaceRegistration } from '../application/marketplace-registration.js';
import type { AppliedPlugin, PluginManager } from '../application/plugins.js';
import {
  pluginClients,
  pluginReviewLines,
  pluginScopes,
  type CatalogMarketplace,
  type NativeMarketplace,
  type NativePlugin,
  type PluginClient,
  type PluginInventory,
  type PluginRequest,
  type PluginScope,
} from '../core/plugins/model.js';
import { contributionReviewLines, safeContributionTerminalText as safe } from '../presentation/contribution-format.js';
import {
  groupMarketplaceOffers,
  groupMarketplaces,
  includeInstalledMarketplaceOffers,
  marketplaceClients,
  marketplaceGroupKey,
  marketplaceRegistrationResultLine,
  marketplaceRegistrationReviewLines,
  missingMarketplaceClients,
  type MarketplaceGroup,
  type MarketplaceOffer,
} from '../presentation/marketplaces.js';
import { createSessionRead } from '../presentation/session-read.js';
import { DASHBOARD_THEME, resolveRowColor } from './colors.js';
import { ActionButtons } from './components/button/button-layout.mjs';
import type { ControlsProps } from './components/controls/control-layout-plan.mjs';
import { detailField, detailValue } from './components/detail-fields.mjs';
import { ResourceBrowserChrome, resourceBrowserPlan } from './components/resource-browser.mjs';
import { SelectionDetails, useDashboardDetailPaging } from './components/selection-details.mjs';
import { categorizedShortcutLines, sectionNavigationHints } from './components/shortcuts/shortcut-lines.mjs';
import { ShortcutsPanel, shortcutsPanelRows } from './components/shortcuts/shortcuts-panel.mjs';
import { resourceTableRows, useResourceTableWindow } from './components/table/resource-table.mjs';
import { Controls } from './controls.mjs';
import { useInspection } from './features/inspection/workflow.mjs';
import { cycleIndex, fitText, tableLine, wrapText } from './helpers.mjs';
import {
  dashboardSections,
  type DashboardFilter,
  type DashboardMouseRegions,
  type DashboardMouseTarget,
  type DashboardSection,
} from './input-transport.mjs';
import { JoinedWorkspace } from './layouts/joined-workspace.mjs';
import { choiceGroup, loadingModal, modalFrame, ModalOverlay, selectableOption } from './modals.mjs';
import { InspectionScreen } from './screens/inspection.mjs';
import { DashboardHeader } from './sections/header.mjs';

const h = React.createElement;
const { semantic } = DASHBOARD_THEME;
const clients = marketplaceClients;
const sections = dashboardSections;
const focusOrder = ['tabs', 'search', 'sort', 'actions', 'list'] as const;
const offerFocusOrder = ['tabs', 'search', 'client', 'marketplace', 'sort', 'actions', 'list'] as const;
const offerSortModes = ['Default', 'Name', 'Marketplace', 'Clients'] as const;
const clean = (text: string) => safe(text).replace(/[\r\n\t]/g, ' ');
const titleCase = (text: string) => text[0].toUpperCase() + text.slice(1);
const modalChoice = (index: number) => ({ type: 'modal-choice' as const, index });

type MarketEntry = MarketplaceGroup | { key: string; name: string; offers: MarketplaceOffer[] };
type OfferFilter = Extract<DashboardFilter, 'client' | 'marketplace'>;
const marketLabel = ({ client, name }: NativeMarketplace) => `${pluginClients[client]} · ${clean(name)}`;
const clientTags = { claude: ['Claude', 'CC'], copilot: ['Copilot', 'CP'], omp: ['OMP', 'OMP'] } as const;
const registeredClients = (registrations: readonly NativeMarketplace[]) =>
  clients.filter((client) => registrations.some((market) => market.client === client));

function nextEnabledActionIndex(
  actions: readonly { id: string; label: string; disabled?: boolean }[],
  current: number,
  direction: -1 | 1,
) {
  let index = current;
  for (let checked = 0; checked < actions.length; checked += 1) {
    index = (index + direction + actions.length) % actions.length;
    if (!actions[index].disabled) return index;
  }
  return current;
}

function marketplaceLabels(groups: readonly MarketplaceGroup[]) {
  const counts = new Map<string, number>();
  for (const { name } of groups) counts.set(name, (counts.get(name) ?? 0) + 1);
  return new Map(
    groups.map(({ key, name, source, registrations }) => [
      key,
      counts.get(name) === 1 ? clean(name) : `${clean(source)} · ${marketLabel(registrations[0])}`,
    ]),
  );
}
type ListState = { query: string; selected: number; key?: string };
type Form =
  | { kind: 'register'; value: string }
  | { kind: 'register-clients'; source: string; clients: PluginClient[]; chosen: PluginClient[]; index: number }
  | {
      kind: 'pick-target';
      title: string;
      prompt?: string;
      options: { label: string; details?: string[]; run: () => void }[];
      index: number;
    }
  | { kind: 'scope'; request: PluginRequest; scopes: readonly PluginScope[]; index: number }
  | { kind: 'contribute'; market: NativeMarketplace; index: number }
  | { kind: 'source'; market: NativeMarketplace; action: 'add' | 'update'; value: string }
  | { kind: 'target'; market: NativeMarketplace; action: 'add' | 'update'; source: string; value: string };
type Review = {
  title: string;
  lines: string[];
  action?: { label: string; run: () => void };
  danger?: boolean;
  ok?: boolean;
};

export function createMarketplaceListing(native: PluginManager) {
  return createSessionRead(async () => {
    const inventory = await native.inventory();
    const { offers, issues } = await native.browseRegistered(inventory.marketplaces);
    const groupedOffers = includeInstalledMarketplaceOffers(inventory.marketplaces, offers, inventory.plugins);
    return {
      inventory,
      offers: groupedOffers,
      issues: [
        ...inventory.clients.flatMap(({ client, issues }) =>
          issues.map((issue) => `${pluginClients[client]}: ${issue}`),
        ),
        ...issues,
      ],
    };
  });
}

export function PluginScreen({
  manager,
  listing,
  onInventory,
  loadCatalogMarketplaces,
  versionLabel,
  columns,
  rows,
  section,
  initialAdmin = false,
  sectionCounts,
  mouse,
  mouseHandler,
  onNavigate,
  onQuit,
}: {
  manager?: PluginManager;
  listing?: ReturnType<typeof createMarketplaceListing>;
  onInventory: (inventory: PluginInventory) => void;
  loadCatalogMarketplaces?: () => CatalogMarketplace[];
  versionLabel: string;
  columns: number;
  rows: number;
  section: DashboardSection;
  initialAdmin?: boolean;
  sectionCounts: ControlsProps['sectionCounts'];
  mouse?: DashboardMouseRegions;
  mouseHandler: React.RefObject<((target: DashboardMouseTarget) => void) | null>;
  onNavigate: (section: DashboardSection) => void;
  onQuit: () => void;
}) {
  const admin = initialAdmin;
  const [snapshot, setSnapshot] = useState(() => listing?.current);
  const [detected, setDetected] = useState<CatalogMarketplace[]>();
  const [loadIssue, setLoadIssue] = useState('');
  const [loading, setLoading] = useState(Boolean(listing && !listing.current));
  const { inventory, offers = [], issues: nativeIssues = [] } = snapshot ?? {};
  const issues = loadIssue ? [loadIssue, ...nativeIssues] : nativeIssues;
  const loadVersion = useRef(0);
  const [marketList, setMarketList] = useState<ListState>({ query: '', selected: 0 });
  const [marketSort, setMarketSort] = useState<'marketplace' | 'clients'>('marketplace');
  const [offerSort, setOfferSort] = useState(0);
  const [offerList, setOfferList] = useState<ListState>({ query: '', selected: 0 });
  const [clientFilter, setClientFilter] = useState('all');
  const [marketplaceFilter, setMarketplaceFilter] = useState('all');
  const [menu, setMenu] = useState<{ filter: OfferFilter; index: number }>();
  const [focus, setFocus] = useState<(typeof offerFocusOrder)[number]>('list');
  const [actionIndex, setActionIndex] = useState(0);
  const [form, setForm] = useState<Form>();
  const [review, setReview] = useState<Review>();
  const [pageIndex, setPageIndex] = useState(0);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState('');
  const [loadingFrame, setLoadingFrame] = useState(0);
  const inspector = useInspection(columns, rows);
  const { inspection } = inspector;
  const { query, selected, key: selectedKey } = admin ? marketList : offerList;
  const setList = admin ? setMarketList : setOfferList;
  const groups = groupMarketplaces(inventory?.marketplaces ?? [], admin ? detected : undefined);
  const labels = admin ? new Map<string, string>() : marketplaceLabels(groups);
  const clientOptions = ['all', ...clients.map((client) => pluginClients[client])];
  const marketplaceOptions = ['all', ...labels.values()];
  const filters = [
    { id: 'client' as const, value: clientFilter, options: clientOptions },
    { id: 'marketplace' as const, value: labels.get(marketplaceFilter) ?? 'all', options: marketplaceOptions },
  ];
  const menuOptions = menu && filters.find(({ id }) => id === menu.filter)?.options;
  const needle = query.trim().toLowerCase();
  function matches(market: NativeMarketplace, plugin?: NativePlugin) {
    return (
      !needle ||
      [market.name, market.source, pluginClients[market.client], plugin?.id, plugin?.description, plugin?.version].some(
        (value) => value?.toLowerCase().includes(needle),
      )
    );
  }
  const clientSortKeys =
    admin && marketSort === 'clients'
      ? new Map(groups.map(({ key, registrations }) => [key, registeredClients(registrations).join('/')]))
      : undefined;
  const offerOrder = offerSortModes[offerSort];
  function visibleOffers() {
    const groups = Array.from(
      groupMarketplaceOffers(
        offers.filter(
          ({ market }) =>
            (clientFilter === 'all' || clientFilter === pluginClients[market.client]) &&
            (marketplaceFilter === 'all' || marketplaceFilter === marketplaceGroupKey(market)),
        ),
      ),
    ).filter(({ offers }) => offers.some(({ market, plugin }) => matches(market, plugin)));
    if (offerOrder === 'Default') return groups;
    if (offerOrder === 'Name') return groups.sort((a, b) => a.name.localeCompare(b.name));
    return groups
      .map((group) => ({
        group,
        sortKey:
          offerOrder === 'Clients'
            ? registeredClients(group.offers.map(({ market }) => market)).join('/')
            : group.offers[0].market.name,
      }))
      .sort((a, b) => a.sortKey.localeCompare(b.sortKey) || a.group.name.localeCompare(b.group.name))
      .map(({ group }) => group);
  }
  const visible: MarketEntry[] = admin
    ? groups
        .filter(
          ({ name, source, catalogs, registrations }) =>
            !needle ||
            [name, source, ...catalogs].some((value) => value.toLowerCase().includes(needle)) ||
            registrations.some((market) => matches(market)),
        )
        .sort(
          (a, b) =>
            (clientSortKeys && (clientSortKeys.get(a.key) ?? '').localeCompare(clientSortKeys.get(b.key) ?? '')) ||
            a.name.localeCompare(b.name) ||
            a.source.localeCompare(b.source),
        )
    : visibleOffers();
  const anchored = selectedKey ? visible.findIndex(({ key }) => key === selectedKey) : -1;
  const index = anchored >= 0 ? anchored : Math.min(selected, Math.max(0, visible.length - 1));
  const current = visible[index];
  const selection = current && 'registrations' in current ? current : undefined;
  const offer = current && 'offers' in current ? current : undefined;
  const installable = offer?.offers.filter(({ plugin }) => plugin.operations.includes('install')) ?? [];
  const previewable = offer?.offers.filter(({ plugin }) => !plugin.installed) ?? [];
  const removable = selection?.registrations.filter((market) => !market.builtIn) ?? [];
  const missing = selection ? missingMarketplaceClients(selection) : [];
  const modalActive = Boolean(busy || form || review || inspection);
  const toolbarActions = [
    ...(admin
      ? [
          { id: 'back-to-installed', label: 'Back to Marketplace' },
          { id: 'register', label: 'Register marketplace' },
        ]
      : manager
        ? [{ id: 'back-to-installed', label: 'Back to Marketplace' }]
        : []),
    ...(manager ? [{ id: 'reload', label: 'Reload list', disabled: loading }] : []),
    ...(issues.length ? [{ id: 'issues', label: `Client / marketplace issues (${issues.length})` }] : []),
  ];
  const selectionActions = offer
    ? [
        ...(installable.length ? [{ id: 'install', label: 'Install plugin' }] : []),
        ...(previewable.length ? [{ id: 'preview', label: 'Preview / audit' }] : []),
      ]
    : selection
      ? [
          ...(missing.length ? [{ id: 'add-clients', label: 'Add to clients…' }] : []),
          ...(selection.registrations.length ? [{ id: 'refresh', label: 'Refresh registration' }] : []),
          ...(removable.length ? [{ id: 'remove', label: 'Remove registration' }] : []),
          ...(selection.registrations.length ? [{ id: 'contribute', label: 'Contribute plugin' }] : []),
        ]
      : [];
  const actions = [...toolbarActions, ...selectionActions];
  const activeAction = Math.min(actionIndex, Math.max(0, actions.length - 1));
  const controls: ControlsProps = {
    columns,
    rows,
    section,
    sectionCounts,
    focus,
    query: clean(query),
    searchActive: focus === 'search',
    showSearch: Boolean(manager),
    filters: manager && !admin ? filters : [],
    sort: manager ? (admin ? titleCase(marketSort) : offerOrder) : undefined,
    layout: 'toolbar',
    menuFilter: menu?.filter,
    menuOptions,
    menuIndex: menu?.index,
    modalActive,
    mouse,
    actionsUnderFilters: toolbarActions,
    underFilterActionIndex: activeAction < toolbarActions.length ? activeAction : -1,
    actions: selectionActions,
    actionIndex: activeAction - toolbarActions.length,
    filterActionsCompact: rows < 32 || columns < 76,
  };
  const shortcuts = categorizedShortcutLines(
    {
      Actions: admin
        ? [
            ...(selection?.registrations.length ? ['R refresh', 'C contribute'] : []),
            'A register',
            ...(missing.length ? ['+ add to clients'] : []),
            ...(removable.length ? ['Delete remove'] : []),
            'Shift+R reload',
          ]
        : [
            ...(installable.length ? ['Enter install'] : []),
            ...(previewable.length ? ['P preview/audit'] : []),
            ...(manager ? ['Esc back', 'R reload'] : []),
          ],
      Filters: manager ? (admin ? ['/ search'] : ['/ search', 'Tab to Client / Marketplace']) : [],
      Navigation: [
        ...sectionNavigationHints,
        ...(manager ? ['↑↓ navigate'] : []),
        ...(admin ? ['Esc back'] : []),
        'Q quit',
      ],
    },
    rows < 40 || columns < 94 ? 'packed' : 'inline',
  );
  const plan = resourceBrowserPlan({
    controls,
    modalActive,
    columns,
    rows,
    warningRows: 0,
    shortcutRows: shortcutsPanelRows(shortcuts, columns - 2, true),
    showDetails: true,
    priorityDetailRows: selection ? 14 : selectionActions.length,
  });
  const {
    actionRows,
    chromeRows,
    detailsContentWidth: detailsWidth,
    outerWorkspaceWidth: width,
    showShortcuts,
    showWorkspaceDetails: showDetails,
    workspaceGap,
    workspaceHeight: height,
    workspaceLayout: layout,
    workspaceTop,
  } = plan;
  const listWindow = useResourceTableWindow(visible, index, layout.listRows);

  function openReview(next: Review) {
    setPageIndex(0);
    setConfirm(false);
    setReview(next);
  }
  async function load(force = true) {
    if (!listing) return;
    const generation = ++loadVersion.current;
    if (force || !listing.current) setLoading(true);
    try {
      const next = await (force ? listing.reload() : listing.read());
      if (generation !== loadVersion.current) return;
      setSnapshot(next);
      onInventory(next.inventory);
      setLoadIssue('');
      setDetected(loadCatalogMarketplaces?.());
      setMarketplaceFilter((value) =>
        next.inventory.marketplaces.some((market) => marketplaceGroupKey(market) === value) ? value : 'all',
      );
    } catch (error) {
      if (generation === loadVersion.current) throw error;
    } finally {
      if (generation === loadVersion.current) setLoading(false);
    }
  }
  useEffect(() => {
    if (!listing) return;
    let active = true;
    void load(false).catch((error: unknown) => {
      if (active) setLoadIssue(error instanceof Error ? error.message : String(error));
    });
    return () => {
      active = false;
      loadVersion.current += 1;
    };
  }, [listing, loadCatalogMarketplaces, onInventory]);
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => setLoadingFrame((frame) => frame + 1), 250);
    return () => clearInterval(timer);
  }, [busy]);

  async function run(message: string, operation: () => Promise<void>) {
    setBusy(message);
    try {
      await operation();
    } catch (error) {
      openReview({
        title: 'MARKETPLACE ACTION FAILED',
        lines: [error instanceof Error ? error.message : String(error)],
        ok: false,
      });
    } finally {
      setBusy('');
    }
  }

  function openFilter(filter: OfferFilter) {
    const field = filters.find(({ id }) => id === filter)!;
    setMenu({ filter, index: Math.max(0, field.options.indexOf(field.value)) });
    setFocus(filter);
  }
  function chooseFilter(filter: OfferFilter, value: string) {
    if (filter === 'client') setClientFilter(value);
    else setMarketplaceFilter(groups.find(({ key }) => labels.get(key) === value)?.key ?? 'all');
    setOfferList(({ query }) => ({ query, selected: 0 }));
    setMenu(undefined);
  }
  function apply(operation: () => Promise<AppliedPlugin>) {
    if (!manager) return;
    void run('Applying native operation…', async () => {
      const { result, retry } = await operation();
      if (retry && result.approval) {
        openReview({
          title: 'APPROVE NATIVE COMMAND',
          lines: [result.message, 'Claude requests approval for this exact command:', result.approval.command],
          action: { label: 'Approve', run: () => apply(retry) },
        });
        return;
      }
      const lines = [result.message];
      try {
        await load();
      } catch (error) {
        lines.push(`Could not refresh inventory: ${String(error)}`);
      }
      const ok = result.ok && lines.length === 1;
      openReview({
        title: ok ? 'MARKETPLACE ACTION COMPLETE' : 'MARKETPLACE ACTION FAILED',
        lines,
        ok,
      });
    });
  }
  function prepare(request: PluginRequest) {
    if (!manager) return;
    setForm(undefined);
    void run('Preparing native review…', async () => {
      const prepared = await manager.prepare(request);
      const project =
        prepared.review.operation === 'install' &&
        prepared.review.scope === 'project' &&
        prepared.review.projectSettings;
      const label = project
        ? 'Declare'
        : request.operation === 'marketplace-update'
          ? 'Refresh'
          : request.operation === 'marketplace-remove'
            ? 'Remove'
            : 'Install';
      openReview({
        title: project ? 'CONFIRM PROJECT ACTIVATION' : `CONFIRM ${label.toUpperCase()}`,
        lines: pluginReviewLines(prepared.review),
        action: { label, run: () => apply(prepared.apply) },
        danger: request.operation === 'marketplace-remove',
      });
    });
  }
  function requestAction(request: PluginRequest, plugin?: NativePlugin) {
    const scopes = pluginScopes(request.client, request.operation, plugin);
    if (scopes.length && !request.scope) setForm({ kind: 'scope', request, scopes, index: 0 });
    else prepare(request);
  }
  function registerClients(source: string, selected: readonly PluginClient[]) {
    if (!manager) return;
    setForm(undefined);
    void run('Preparing marketplace registration…', async () => {
      const prepared = await prepareMarketplaceRegistration(manager, { source, clients: selected });
      const ready = prepared.review.clients.some((client) => client.ready);
      openReview({
        title: ready ? 'CONFIRM REGISTRATION' : 'REGISTRATION UNAVAILABLE',
        lines: marketplaceRegistrationReviewLines(prepared.review),
        ok: ready ? undefined : false,
        action: ready
          ? {
              label: 'Register',
              run: () =>
                void run('Registering marketplace…', async () => {
                  const results = await prepared.apply();
                  const lines = results.map(marketplaceRegistrationResultLine);
                  try {
                    await load();
                  } catch (error) {
                    lines.push(`Could not refresh inventory: ${String(error)}`);
                  }
                  openReview({
                    title: 'MARKETPLACE REGISTRATION RESULTS',
                    lines,
                    ok: results.every((result) => result.ok) && lines.length === results.length,
                  });
                }),
            }
          : undefined,
      });
    });
  }
  function formChoice(index: number) {
    if (form?.kind === 'scope') prepare({ ...form.request, scope: form.scopes[index] });
    else if (form?.kind === 'pick-target') {
      setForm(undefined);
      form.options[index].run();
    } else if (form?.kind === 'register-clients') {
      if (index === form.clients.length) {
        if (form.chosen.length)
          registerClients(
            form.source,
            form.clients.filter((client) => form.chosen.includes(client)),
          );
      } else {
        const client = form.clients[index];
        const chosen = form.chosen.includes(client)
          ? form.chosen.filter((choice) => choice !== client)
          : [...form.chosen, client];
        setForm({ ...form, chosen, index });
      }
    } else if (form?.kind === 'contribute')
      setForm({ kind: 'source', market: form.market, action: index === 0 ? 'add' : 'update', value: '' });
  }
  function advanceForm() {
    if (!manager || !form) return;
    if (!('value' in form)) return formChoice(form.index);
    const value = form.value.trim();
    if (!value) return;
    if (form.kind === 'register')
      return setForm({ kind: 'register-clients', source: value, clients, chosen: [], index: 0 });
    if (form.kind === 'source') return setForm({ ...form, kind: 'target', source: value, value: '' });
    const { market, action, source } = form;
    setForm(undefined);
    void run('Preparing contribution review…', async () => {
      const { review, submit } = await manager.prepareContribution({
        marketplace: market.name,
        client: market.client,
        source,
        ...(action === 'add' ? { action, destination: value } : { action, plugin: value }),
      });
      openReview({
        title: 'REVIEW MARKETPLACE CONTRIBUTION',
        lines: [
          `Editable package: ${source}`,
          ...contributionReviewLines(review),
          `PR title: ${review.title}`,
          `PR body: ${review.body}`,
        ],
        ok: review.blocked.length ? false : undefined,
        action: review.blocked.length
          ? undefined
          : {
              label: 'Create pull request',
              run: () =>
                void run('Submitting contribution…', async () => {
                  openReview({
                    title: 'CONTRIBUTION SUBMITTED',
                    lines: [await submit(review.title, review.body)],
                    ok: true,
                  });
                }),
            },
      });
    });
  }

  function pickTarget<T>(
    title: string,
    entries: readonly T[],
    registration: (entry: T) => NativeMarketplace,
    action: (entry: T) => void,
  ) {
    if (entries.length === 1) action(entries[0]);
    else if (entries.length)
      setForm({
        kind: 'pick-target',
        title,
        options: entries.map((entry) => ({ label: marketLabel(registration(entry)), run: () => action(entry) })),
        index: 0,
      });
  }
  function activate(action: string) {
    if (!manager) return;
    if (action === 'back-to-installed') onNavigate(section);
    else if (action === 'sort') {
      setList({ query, selected: index, key: current?.key });
      if (admin) setMarketSort((sort) => (sort === 'marketplace' ? 'clients' : 'marketplace'));
      else setOfferSort((sort) => cycleIndex(offerSortModes.length, sort, 1));
      setFocus('sort');
    } else if (action === 'issues')
      openReview({ title: 'NATIVE CLIENT AND MARKETPLACE ISSUES', lines: issues, ok: false });
    else if (action === 'reload' && !loading) void run('Reloading native clients…', load);
    else if (action === 'register') setForm({ kind: 'register', value: '' });
    else if (action === 'add-clients' && selection?.registrationTarget && missing.length) {
      setMarketList({ query, selected: index, key: selection.key });
      setForm({
        kind: 'register-clients',
        source: selection.registrationTarget,
        clients: missing,
        chosen: [],
        index: 0,
      });
    } else if (action === 'preview' && offer)
      void run('Verifying plugin sources…', async () => {
        const result = await manager.previewMarketplaceOffers(previewable);
        const notices = result.issues.map(
          ({ market, message }) => `Not previewed — ${marketLabel(market)}: ${clean(message)}`,
        );
        const inspectionNotices = (repository: string | undefined, root: string) =>
          repository
            ? [
                `Package source: ${root}`,
                'Only committed package files were inspected, not marketplace configuration or remote services.',
                ...notices,
              ]
            : notices;
        if (result.kind === 'preview') {
          const { market, plugin, repository } = result.offer;
          inspector.openPlugin(
            { catalog: market.name, kind: 'plugin', id: plugin.id },
            result.inspection,
            inspectionNotices(repository, result.inspection.root),
          );
          return;
        }
        setForm({
          kind: 'pick-target',
          title: 'PREVIEW / AUDIT',
          prompt: 'Choose a verified package source:',
          options: result.variants.map(({ path, offers, inspect }) => ({
            label: offers[0].repository ? `${offers[0].repository}/${path}` : path,
            details: offers.map(
              ({ market, manifest, path: offerPath }) =>
                `${offerPath !== path ? `${clean(offerPath)} · ` : ''}${clean(manifest)} · ${pluginClients[market.client]}`,
            ),
            run: () =>
              void run('Loading plugin source…', async () => {
                const { market, plugin, repository } = offers[0];
                const inspection = await inspect();
                inspector.openPlugin(
                  { catalog: market.name, kind: 'plugin', id: plugin.id },
                  inspection,
                  inspectionNotices(repository, inspection.root),
                );
              }),
          })),
          index: 0,
        });
      });
    else if (action === 'install')
      pickTarget(
        'INSTALL PLUGIN',
        installable,
        ({ market }) => market,
        ({ market, plugin }) =>
          requestAction({ client: market.client, operation: 'install', target: plugin.id }, plugin),
      );
    else if (selection) {
      if (action === 'contribute')
        pickTarget(
          'CONTRIBUTE TO MARKETPLACE',
          selection.registrations,
          (market) => market,
          (market) => setForm({ kind: 'contribute', market, index: 0 }),
        );
      else if (action === 'refresh' || action === 'remove')
        pickTarget(
          action === 'refresh' ? 'REFRESH MARKETPLACE' : 'REMOVE MARKETPLACE',
          action === 'refresh' ? selection.registrations : removable,
          (market) => market,
          (market) =>
            requestAction({
              client: market.client,
              operation: action === 'refresh' ? 'marketplace-update' : 'marketplace-remove',
              target: market.name,
            }),
        );
    }
  }
  function moveList(delta: number) {
    setFocus('list');
    const next = Math.max(0, Math.min(visible.length - 1, index + delta));
    setList({ query, selected: next, key: visible[next]?.key });
  }

  const contentWidth = Math.max(16, Math.min(64, columns - 4) - 4);
  function buttons(options: { label: string; color?: string; mouseTarget: DashboardMouseTarget }[], active: number) {
    const group = choiceGroup('', options, active);
    return (
      group.text.length <= contentWidth
        ? [group]
        : options.map((option, index) =>
            choiceGroup('', [{ ...option, label: fitText(option.label, contentWidth - 4) }], index === active ? 0 : -1),
          )
    ).map((group) => ({ ...group, alignRight: true }));
  }
  const reviewButtons = review
    ? buttons(
        [
          { label: review.action ? 'Cancel' : 'Close', mouseTarget: modalChoice(0) },
          ...(review.action
            ? [
                {
                  label: review.action.label,
                  color: review.danger ? semantic.accents.danger : semantic.accents.primary,
                  mouseTarget: modalChoice(1),
                },
              ]
            : []),
        ],
        Number(confirm),
      )
    : [];
  const pageSize = Math.max(1, rows - chromeRows - 4 - reviewButtons.length * 3);
  const body =
    review?.lines.flatMap((line) => line.split(/\r?\n/).flatMap((text) => wrapText(clean(text), contentWidth))) ?? [];
  const lastPage = Math.max(0, Math.ceil(body.length / pageSize) - 1);
  const page = Math.min(pageIndex, lastPage);
  function moveReview(delta: number) {
    setPageIndex(Math.max(0, Math.min(lastPage, page + delta)));
    setConfirm(false);
  }
  function chooseReview(accept: boolean) {
    if (accept && (!review?.action || page !== lastPage)) return;
    setReview(undefined);
    if (accept) review?.action?.run();
  }
  const formOptions =
    form && !('value' in form)
      ? form.kind === 'register-clients'
        ? [
            ...form.clients.map((client) => `${form.chosen.includes(client) ? '[x]' : '[ ]'} ${pluginClients[client]}`),
            ...(form.chosen.length ? ['Continue to review'] : []),
          ]
        : form.kind === 'pick-target'
          ? form.options.map(({ label }) => label)
          : form.kind === 'scope'
            ? form.scopes.map(titleCase)
            : ['Propose a new plugin', 'Propose a plugin update']
      : [];

  useLayoutEffect(() => {
    mouseHandler.current = (target) => {
      if (busy) return;
      if (inspection) {
        if (target.type === 'preview-tree-file') inspector.select(target.index);
        else if (target.type === 'preview-pane') inspector.focusPane(target.pane);
        return;
      }
      if (review) {
        if (target.type === 'modal-choice') chooseReview(target.index === 1);
        return;
      }
      if (form) {
        if (target.type !== 'modal-choice') return;
        if (target.index === -1) setForm(undefined);
        else if ('value' in form) advanceForm();
        else formChoice(target.index);
        return;
      }
      if (target.type === 'section') {
        onNavigate(target.section);
      } else if (target.type === 'focus' && target.focus === 'search') {
        setMenu(undefined);
        setFocus('search');
      } else if (target.type === 'filter-open' && (target.filter === 'client' || target.filter === 'marketplace'))
        openFilter(target.filter);
      else if (target.type === 'filter-option' && (target.filter === 'client' || target.filter === 'marketplace'))
        chooseFilter(target.filter, target.value);
      else if (target.type === 'filter-dismiss') setMenu(undefined);
      else if (target.type === 'action') {
        setMenu(undefined);
        activate(target.action);
      } else if (target.type === 'row' && target.screen === 'marketplaces') {
        setMenu(undefined);
        setList({ query, selected: target.index, key: visible[target.index]?.key });
        setFocus('list');
      }
    };
    return () => {
      mouseHandler.current = null;
    };
  });
  useLayoutEffect(() => {
    if (!mouse || modalActive || height < 6) return;
    mouse.replace(
      'marketplace-rows',
      listWindow.items.map((_, offset) => {
        const y = workspaceTop + layout.firstResourceRowOffset + offset;
        return {
          left: 3,
          right: layout.listWidth + 2,
          top: y,
          bottom: y,
          target: { type: 'row', screen: 'marketplaces', index: listWindow.first + offset },
        };
      }),
    );
    return () => mouse.replace('marketplace-rows', []);
  });

  useInput((input, key) => {
    const character = input.toLowerCase();
    const activateKey = key.return || input === ' ';
    if (key.ctrl && character === 'c') return onQuit();
    if (modal && key.shift && (key.upArrow || key.downArrow)) return;
    if (busy) return;
    if (inspection) return inspector.handleInput(input, key);
    if (review) {
      if (key.escape || character === 'n') chooseReview(false);
      else if (key.downArrow || key.pageDown) moveReview(1);
      else if (key.upArrow || key.pageUp) moveReview(-1);
      else if (key.tab || key.leftArrow || key.rightArrow)
        setConfirm(page === lastPage && Boolean(review.action) && !confirm);
      else if (character === 'y') chooseReview(true);
      else if (activateKey) chooseReview(confirm);
      return;
    }
    if (form) {
      if (key.escape) return setForm(undefined);
      if ('value' in form) {
        if (key.return) advanceForm();
        else if (key.backspace || key.delete) setForm({ ...form, value: Array.from(form.value).slice(0, -1).join('') });
        else if (input >= ' ' && !key.ctrl && !key.meta)
          setForm({ ...form, value: (form.value + input).slice(0, 4096) });
      } else if (key.upArrow || key.downArrow || key.leftArrow || key.rightArrow || key.tab) {
        setForm({
          ...form,
          index: cycleIndex(formOptions.length, form.index, key.upArrow || key.leftArrow || key.shift ? -1 : 1),
        });
      } else if (activateKey) advanceForm();
      return;
    }
    if (key.tab) {
      const order: readonly (typeof offerFocusOrder)[number][] = !manager
        ? ['tabs', 'list']
        : admin
          ? focusOrder
          : offerFocusOrder;
      setMenu(undefined);
      return setFocus(order[cycleIndex(order.length, order.indexOf(focus), key.shift ? -1 : 1)]);
    }
    if (menu && menuOptions) {
      if (key.escape) setMenu(undefined);
      else if (key.upArrow || key.downArrow)
        setMenu({ ...menu, index: cycleIndex(menuOptions.length, menu.index, key.upArrow ? -1 : 1) });
      else if (activateKey) chooseFilter(menu.filter, menuOptions[menu.index]);
      return;
    }
    if (focus === 'search') {
      if (key.escape || key.return) setFocus('list');
      else if (key.downArrow || key.upArrow) moveList(key.downArrow ? 1 : -1);
      else if (key.backspace || key.delete) setList({ query: Array.from(query).slice(0, -1).join(''), selected: 0 });
      else if (input >= ' ' && !key.ctrl && !key.meta) setList({ query: (query + input).slice(0, 200), selected: 0 });
      return;
    }
    if (key.escape && admin) return onNavigate(section);
    if (key.escape && manager) return onNavigate(section);
    if ((focus === 'client' || focus === 'marketplace') && activateKey) return openFilter(focus);
    if (character === 'q') return onQuit();
    if (character === 'i' || character === 'm') return onNavigate(sections[['i', 'm'].indexOf(character)]);
    if (focus === 'tabs' && (key.leftArrow || key.rightArrow))
      return onNavigate(sections[cycleIndex(sections.length, sections.indexOf(section), key.rightArrow ? 1 : -1)]);
    if (focus === 'tabs' && activateKey) return onNavigate(section);
    if (focus === 'sort' && activateKey) return activate('sort');
    if (focus === 'actions' && actions.length) {
      if (key.leftArrow || key.rightArrow)
        return setActionIndex(nextEnabledActionIndex(actions, activeAction, key.rightArrow ? 1 : -1));
      if (activateKey) return activate(actions[activeAction].id);
    }
    if (key.upArrow || key.downArrow) return moveList(key.upArrow ? -1 : 1);
    if ((key.pageUp || key.pageDown) && !detailPaging.canPage)
      return moveList(key.pageUp ? -layout.listRows : layout.listRows);
    if (manager && (input === '/' || character === 'f')) return setFocus('search');
    if (character === 'r') return activate(!admin || input === 'R' ? 'reload' : 'refresh');
    if (key.return && !admin) return activate('install');
    if (character === 'p' && !admin) return activate('preview');
    if (admin && character === 'a') activate('register');
    else if (admin && input === '+') activate('add-clients');
    else if (admin && character === 'c') activate('contribute');
    else if (admin && key.delete) activate('remove');
  });

  let modal: ReturnType<typeof modalFrame> | undefined;
  if (busy) modal = loadingModal({ message: busy, frame: loadingFrame, columns, maxRows: rows - chromeRows });
  else if (review) {
    modal = modalFrame(
      review.title,
      [
        ...body.slice(page * pageSize, (page + 1) * pageSize).map((text) => ({ text, preserveSpacing: true })),
        ...(lastPage
          ? [{ text: fitText(`Page ${page + 1}/${lastPage + 1} · ↑↓ / PgUp / PgDn`, contentWidth), dimColor: true }]
          : []),
        ...(page === lastPage ? reviewButtons : buttons([{ label: 'Cancel', mouseTarget: modalChoice(0) }], 0)),
        ...(!lastPage && review.action ? [{ text: '←/→ choose · Y / Esc', dimColor: true }] : []),
      ],
      columns,
      review.ok === false ? semantic.accents.error : review.ok ? semantic.accents.success : semantic.accents.warning,
    );
    if (lastPage) modal.scroll = moveReview;
  } else if (form) {
    const title =
      form.kind === 'scope'
        ? 'INSTALL OPTIONS'
        : form.kind === 'register-clients' || form.kind === 'register'
          ? 'REGISTER MARKETPLACE'
          : form.kind === 'pick-target'
            ? form.title
            : 'CONTRIBUTE TO MARKETPLACE';
    const cancel = { label: 'Cancel', mouseTarget: modalChoice(-1) };
    if ('value' in form) {
      const label =
        form.kind === 'register'
          ? 'Marketplace URL, repository or directory'
          : form.kind === 'source'
            ? 'Editable plugin directory (not installed cache)'
            : form.action === 'add'
              ? 'New repository package path (e.g. plugins/my-plugin)'
              : 'Existing marketplace plugin name';
      const chars = Array.from(clean(form.value));
      const value = chars.length < contentWidth ? chars.join('') : `…${chars.slice(2 - contentWidth).join('')}`;
      modal = modalFrame(
        title,
        [
          ...(form.kind === 'register' ? [] : [clean(form.market.name)]),
          { text: label, color: semantic.accents.label },
          { text: `${value || '…'}▏`, color: semantic.selected, preserveSpacing: true },
          ...buttons(
            [cancel, { label: form.kind === 'target' ? 'Review' : 'Continue', mouseTarget: modalChoice(0) }],
            1,
          ),
        ],
        columns,
        semantic.selected,
      );
    } else {
      modal = modalFrame(
        title,
        [
          form.kind === 'scope'
            ? 'Choose install scope:'
            : form.kind === 'register-clients'
              ? fitText(clean(form.source), contentWidth)
              : form.kind === 'pick-target'
                ? (form.prompt ?? 'Choose a client and its registration:')
                : clean(form.market.name),
          ...formOptions.flatMap((option, index) => {
            const details = form.kind === 'pick-target' ? form.options[index].details : undefined;
            const [label, ...continuation] = details
              ? wrapText(clean(option), contentWidth - 2)
              : [fitText(option, contentWidth - 2)];
            return [
              { ...selectableOption(label, index === form.index), mouseTarget: modalChoice(index) },
              ...continuation
                .concat(details?.flatMap((detail) => wrapText(detail, contentWidth - 2)) ?? [])
                .map((text) => ({
                  text: `  ${text}`,
                  dimColor: true,
                  preserveSpacing: true,
                  mouseTarget: modalChoice(index),
                })),
            ];
          }),
          ...(form.kind === 'scope' && form.request.client === 'copilot' && form.scopes[form.index] === 'project'
            ? ['Project writes a repository declaration; Copilot reads it next session.']
            : []),
          ...buttons([cancel], -1),
          {
            text: fitText(
              form.kind === 'register-clients'
                ? '↑↓ move · Space toggle · Esc cancel'
                : '↑↓ select · Enter continue · Esc cancel',
              contentWidth,
            ),
            dimColor: true,
          },
        ],
        columns,
        semantic.selected,
      );
    }
  }

  const clientWidth = layout.listWidth < 15 ? 0 : layout.listWidth < 46 ? 10 : 19;
  const markerWidth = Number(layout.listWidth > 3);
  const nameWidth = layout.listWidth - 2 * markerWidth - clientWidth - Number(clientWidth > 0);
  const listLine = (name: string, client: string, marker = '') =>
    tableLine([
      [marker, markerWidth],
      [clean(name), nameWidth],
      [client, clientWidth],
    ]);
  const field = (label: string, value: string, market?: NativeMarketplace) =>
    detailField(
      market ? `${market.client}:${market.name}:${label}` : label,
      label,
      clean(value),
      detailsWidth,
      Infinity,
    );
  const details = offer
    ? SelectionDetails({
        kind: 'plugin',
        kindColor: resolveRowColor('plugin', false),
        id: clean(offer.name),
        description: clean(
          offer.offers.find(({ plugin }) => plugin.description)?.plugin.description || 'No description available.',
        ),
        width: detailsWidth,
        metadata: [
          ...field(
            'CLIENT',
            registeredClients(offer.offers.map(({ market }) => market))
              .map((client) => pluginClients[client])
              .join(', '),
          ),
          ...field('MARKETPLACE', offer.offers[0].market.name),
          ...field('SOURCE', offer.offers[0].plugin.provenance || offer.offers[0].market.source),
          ...(offer.offers[0].plugin.version ? field('VERSION', offer.offers[0].plugin.version) : []),
        ],
      })
    : selection
      ? SelectionDetails({
          kind: 'marketplace',
          id: clean(selection.name),
          description: !selection.registrations.length
            ? 'Not registered'
            : selection.registrations.every(({ builtIn }) => builtIn)
              ? 'Built-in marketplace'
              : 'Registered marketplace',
          width: detailsWidth,
          metadata: [
            ...field('SOURCE', selection.source),
            ...(selection.catalogs.length ? field('CATALOGS', selection.catalogs.join(', ')) : []),
            h(
              Text,
              { key: 'clients-label', color: semantic.accents.label, bold: true },
              fitText('CLIENTS', detailsWidth),
            ),
            ...(!selection.registrations.length
              ? detailValue('clients-none', 'No clients', detailsWidth, Infinity)
              : []),
            ...selection.registrations.flatMap((market, index) =>
              detailValue(
                `clients-${index}`,
                market.name === selection.name ? pluginClients[market.client] : marketLabel(market),
                detailsWidth,
                Infinity,
              ),
            ),
          ],
        })
      : [];
  const detailPaging = useDashboardDetailPaging({
    lines: details,
    viewport: layout.detailsContentRows,
    enabled: showDetails && !modalActive,
    filterMode: focus === 'search',
    focus,
    menuFilter: menu?.filter,
    resetKey: [current?.key, admin, query, clientFilter, marketplaceFilter, columns, rows],
  });
  const emptyMessage = !manager
    ? 'Native marketplaces unavailable in demo.'
    : loading
      ? 'Reading native marketplaces…'
      : query || (!admin && (clientFilter !== 'all' || marketplaceFilter !== 'all'))
        ? 'No matching results.'
        : issues.length
          ? 'No results. Open Client / marketplace issues for details.'
          : admin || !inventory?.marketplaces.length
            ? 'No native marketplaces registered.'
            : 'No plugin offers.';
  if (inspection)
    return h(InspectionScreen, {
      ...inspection,
      versionLabel,
      columns,
      rows,
      mouse,
      scrollPane: inspector.scroll,
      scrollTree: inspector.scrollTree,
    });
  return h(
    React.Fragment,
    null,
    h(
      Box,
      { width: columns, height: rows, paddingX: 1, flexDirection: 'column' },
      h(DashboardHeader, { versionLabel, columns }),
      h(ResourceBrowserChrome, { plan, resources: [], columns }),
      height >= 6
        ? h(
            Box,
            { width, marginTop: workspaceGap },
            h(JoinedWorkspace, {
              width,
              height,
              layout,
              showDetails,
              listTitle: admin ? 'MANAGE MARKETPLACES' : 'MARKETPLACE OFFERS',
              listMeta: `${visible.length} results`,
              listHeader: listLine(admin ? 'MARKETPLACE' : 'PLUGIN', 'CLIENTS'),
              listRows: resourceTableRows({
                window: listWindow,
                selectedIndex: index,
                emptyMessage: fitText(emptyMessage, layout.listWidth),
                renderRow: (entry, selected) => {
                  const registrations =
                    'offers' in entry ? entry.offers.map(({ market }) => market) : entry.registrations;
                  const available = registeredClients(registrations);
                  const labels = available.map((client) =>
                    clientWidth === 10 && available.length > 1 ? clientTags[client][1] : clientTags[client][0],
                  );
                  return {
                    key: entry.key,
                    color: 'offers' in entry ? resolveRowColor('plugin', selected) : undefined,
                    text: listLine(
                      entry.name,
                      registrations.length ? labels.join('/') : clientWidth < 14 ? 'No clients' : 'Not registered',
                      selected ? '›' : '',
                    ),
                  };
                },
              }),
              detailsTitle: 'DETAILS',
              details: detailPaging.visibleLines,
              detailsFooter: actionRows ? ActionButtons({ controls: plan.controlsState, width: detailsWidth }) : null,
              detailsHint: detailPaging.showPageHint ? 'PgUp/PgDn' : undefined,
              scroll:
                mouse && !modalActive && !menu
                  ? { mouse, top: workspaceTop, list: moveList, details: detailPaging.scroll }
                  : undefined,
            }),
          )
        : null,
      showShortcuts ? h(ShortcutsPanel, { lines: shortcuts, width, compact: true }) : null,
    ),
    menu && !modalActive ? h(Controls, { ...plan.filterProps, menuOverlayOnly: true }) : null,
    modal ? h(ModalOverlay, { modal, columns, rows, mouse, backgroundRows: chromeRows }) : null,
  );
}
