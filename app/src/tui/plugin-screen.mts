import { Box, Text, useInput } from 'ink';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { AppliedPlugin, PluginManager } from '../application/plugins.js';
import {
  pluginClients,
  pluginReviewLines,
  pluginScopes,
  type NativeMarketplace,
  type NativePlugin,
  type PluginClient,
  type PluginInventory,
  type PluginRequest,
  type PluginScope,
} from '../core/plugins/model.js';
import { contributionReviewLines, safeContributionTerminalText as safe } from '../presentation/contribution-format.js';
import { DASHBOARD_THEME, resolveRowColor } from './colors.js';
import { ActionButtons } from './components/button/button-layout.mjs';
import type { ControlsProps } from './components/controls/control-layout-plan.mjs';
import { detailField } from './components/detail-fields.mjs';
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
const clients = Object.keys(pluginClients) as PluginClient[];
const sections = dashboardSections;
const focusOrder = ['tabs', 'search', 'actions', 'list'] as const;
const offerFocusOrder = ['tabs', 'search', 'client', 'marketplace', 'actions', 'list'] as const;
const clean = (text: string) => safe(text).replace(/[\r\n\t]/g, ' ');
const titleCase = (text: string) => text[0].toUpperCase() + text.slice(1);
const modalChoice = (index: number) => ({ type: 'modal-choice' as const, index });

type MarketplaceOffer = { market: NativeMarketplace; plugin: NativePlugin };
type MarketEntry = NativeMarketplace | MarketplaceOffer;
type OfferFilter = Extract<DashboardFilter, 'client' | 'marketplace'>;
const marketLabel = ({ client, name }: NativeMarketplace) => `${clean(name)} · ${pluginClients[client]}`;
function offerName({ plugin: { id } }: MarketplaceOffer) {
  const separator = id.indexOf('@');
  return separator === -1 ? id : id.slice(0, separator);
}
type ListState = { query: string; selected: number };
type Form =
  | { kind: 'client'; index: number }
  | { kind: 'register'; client: PluginClient; value: string }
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

export function PluginScreen({
  manager,
  versionLabel,
  columns,
  rows,
  section,
  sectionCounts,
  mouse,
  mouseHandler,
  onNavigate,
  onQuit,
}: {
  manager?: PluginManager;
  versionLabel: string;
  columns: number;
  rows: number;
  section: DashboardSection;
  sectionCounts: ControlsProps['sectionCounts'];
  mouse?: DashboardMouseRegions;
  mouseHandler: React.RefObject<((target: DashboardMouseTarget) => void) | null>;
  onNavigate: (section: DashboardSection) => void;
  onQuit: () => void;
}) {
  const [admin, setAdmin] = useState(false);
  const [inventory, setInventory] = useState<PluginInventory>();
  const [offers, setOffers] = useState<MarketplaceOffer[]>([]);
  const [issues, setIssues] = useState<string[]>([]);
  const [loading, setLoading] = useState(Boolean(manager));
  const loadVersion = useRef(0);
  const [marketList, setMarketList] = useState<ListState>({ query: '', selected: 0 });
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
  const { query, selected } = admin ? marketList : offerList;
  const setList = admin ? setMarketList : setOfferList;
  const entries: MarketEntry[] = admin ? (inventory?.marketplaces ?? []) : offers;
  const clientOptions = ['all', ...clients.map((client) => pluginClients[client])];
  const marketplaceOptions = ['all', ...new Set(inventory?.marketplaces.map(marketLabel))];
  const filters = [
    { id: 'client' as const, value: clientFilter, options: clientOptions },
    { id: 'marketplace' as const, value: marketplaceFilter, options: marketplaceOptions },
  ];
  const menuOptions = menu && filters.find(({ id }) => id === menu.filter)?.options;
  const needle = query.trim().toLowerCase();
  const visible = entries.filter((entry) => {
    const { market, plugin } = 'plugin' in entry ? entry : { market: entry, plugin: undefined };
    if (
      plugin &&
      ((clientFilter !== 'all' && clientFilter !== pluginClients[market.client]) ||
        (marketplaceFilter !== 'all' && marketplaceFilter !== marketLabel(market)))
    )
      return false;
    return (
      !needle ||
      [market.name, market.source, pluginClients[market.client], plugin?.id, plugin?.description, plugin?.version].some(
        (value) => value?.toLowerCase().includes(needle),
      )
    );
  });
  const index = Math.min(selected, Math.max(0, visible.length - 1));
  const current = visible[index];
  const selection = current && !('plugin' in current) ? current : undefined;
  const offer = current && 'plugin' in current ? current : undefined;
  const installable = offer?.plugin.operations.includes('install') ? offer : undefined;
  const modalActive = Boolean(busy || form || review || inspection);
  const toolbarActions = [
    ...(admin
      ? [
          { id: 'back-to-offers', label: 'Back to offers' },
          { id: 'register', label: 'Register marketplace' },
          ...(selection ? [{ id: 'refresh', label: 'Refresh' }] : []),
          ...(selection && !selection.builtIn ? [{ id: 'remove', label: 'Remove' }] : []),
          ...(selection ? [{ id: 'contribute', label: 'Contribute' }] : []),
        ]
      : manager
        ? [{ id: 'manage', label: 'Manage marketplaces (G)' }]
        : []),
    ...(manager && !loading ? [{ id: 'reload', label: 'Reload list' }] : []),
    ...(issues.length ? [{ id: 'issues', label: `Client / marketplace issues (${issues.length})` }] : []),
  ];
  const selectionActions = offer
    ? [
        ...(installable ? [{ id: 'install', label: 'Install plugin' }] : []),
        { id: 'preview', label: 'Preview / audit' },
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
            ...(selection ? ['R refresh', 'C contribute'] : []),
            'A register',
            ...(selection && !selection.builtIn ? ['Delete remove'] : []),
            'Shift+R reload',
          ]
        : [
            ...(installable ? ['Enter install'] : []),
            ...(offer ? ['P preview/audit'] : []),
            ...(manager ? ['G manage marketplaces', 'R reload'] : []),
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
    priorityDetailRows: offer ? 2 : 0,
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
  async function load(native: PluginManager) {
    const generation = ++loadVersion.current;
    setLoading(true);
    try {
      const next = await native.inventory();
      if (generation !== loadVersion.current) return;
      setInventory(next);
      setMarketplaceFilter((value) =>
        next.marketplaces.some((market) => marketLabel(market) === value) ? value : 'all',
      );
      const result = await native.browseRegistered(next.marketplaces);
      if (generation !== loadVersion.current) return;
      setOffers(result.offers);
      setIssues([
        ...next.clients.flatMap(({ client, issues }) => issues.map((issue) => `${pluginClients[client]}: ${issue}`)),
        ...result.issues,
      ]);
    } catch (error) {
      if (generation === loadVersion.current) throw error;
    } finally {
      if (generation === loadVersion.current) setLoading(false);
    }
  }
  useEffect(() => {
    if (!manager) return;
    let active = true;
    void load(manager).catch((error: unknown) => {
      if (active) setIssues([error instanceof Error ? error.message : String(error)]);
    });
    return () => {
      active = false;
      loadVersion.current += 1;
    };
  }, [manager]);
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
  function switchView(manage: boolean) {
    setAdmin(manage);
    setFocus('list');
    setActionIndex(0);
    setMenu(undefined);
  }
  function openFilter(filter: OfferFilter) {
    const field = filters.find(({ id }) => id === filter)!;
    setMenu({ filter, index: Math.max(0, field.options.indexOf(field.value)) });
    setFocus(filter);
  }
  function chooseFilter(filter: OfferFilter, value: string) {
    if (filter === 'client') setClientFilter(value);
    else setMarketplaceFilter(value);
    setOfferList((state) => ({ ...state, selected: 0 }));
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
        await load(manager);
      } catch (error) {
        lines.push(`Could not refresh inventory: ${String(error)}`);
      }
      const ok = result.ok && lines.length === 1;
      openReview({ title: ok ? 'MARKETPLACE ACTION COMPLETE' : 'MARKETPLACE ACTION FAILED', lines, ok });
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
        : request.operation === 'marketplace-add'
          ? 'Register'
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
  function formChoice(index: number) {
    if (form?.kind === 'scope') prepare({ ...form.request, scope: form.scopes[index] });
    else if (form?.kind === 'client') setForm({ kind: 'register', client: clients[index], value: '' });
    else if (form?.kind === 'contribute')
      setForm({ kind: 'source', market: form.market, action: index === 0 ? 'add' : 'update', value: '' });
  }
  function advanceForm() {
    if (!manager || !form) return;
    if (!('value' in form)) return formChoice(form.index);
    const value = form.value.trim();
    if (!value) return;
    if (form.kind === 'register')
      return requestAction({ client: form.client, operation: 'marketplace-add', target: value });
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

  function activate(action: string) {
    if (!manager) return;
    if (action === 'manage') switchView(true);
    else if (action === 'back-to-offers') switchView(false);
    else if (action === 'issues')
      openReview({ title: 'NATIVE CLIENT AND MARKETPLACE ISSUES', lines: issues, ok: false });
    else if (action === 'reload' && !loading) void run('Reloading native clients…', () => load(manager));
    else if (action === 'register') setForm({ kind: 'client', index: clients.indexOf(selection?.client ?? 'claude') });
    else if (action === 'preview' && offer) {
      const { market, plugin } = offer;
      void run('Loading plugin source…', async () => {
        const result = await manager.previewMarketplaceOffer(market, plugin);
        inspector.openPlugin({ catalog: market.name, kind: 'plugin', id: plugin.id }, result);
      });
    } else if (action === 'install' && installable) {
      const { market, plugin } = installable;
      requestAction({ client: market.client, operation: 'install', target: plugin.id }, plugin);
    } else if (selection) {
      if (action === 'contribute') setForm({ kind: 'contribute', market: selection, index: 0 });
      else if (action === 'refresh' || (action === 'remove' && !selection.builtIn)) {
        requestAction({
          client: selection.client,
          operation: action === 'refresh' ? 'marketplace-update' : 'marketplace-remove',
          target: selection.name,
        });
      }
    }
  }
  function moveList(delta: number) {
    setFocus('list');
    setList({ query, selected: Math.max(0, Math.min(visible.length - 1, index + delta)) });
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
      ? form.kind === 'client'
        ? clients.map((client) => pluginClients[client])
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
        if (target.section === section) switchView(false);
        else onNavigate(target.section);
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
        setList({ query, selected: target.index });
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
      } else if (key.upArrow || key.downArrow || key.leftArrow || key.rightArrow) {
        setForm({ ...form, index: cycleIndex(formOptions.length, form.index, key.upArrow || key.leftArrow ? -1 : 1) });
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
    if (key.escape && admin) return switchView(false);
    if ((focus === 'client' || focus === 'marketplace') && activateKey) return openFilter(focus);
    if (character === 'q') return onQuit();
    if (character === 'i' || character === 'b' || character === 'm')
      return onNavigate(sections['ibm'.indexOf(character)]);
    if (focus === 'tabs' && (key.leftArrow || key.rightArrow))
      return onNavigate(sections[cycleIndex(sections.length, sections.indexOf(section), key.rightArrow ? 1 : -1)]);
    if (focus === 'tabs' && activateKey) return switchView(false);
    if (focus === 'actions' && actions.length) {
      if (key.leftArrow || key.rightArrow)
        return setActionIndex(cycleIndex(actions.length, activeAction, key.rightArrow ? 1 : -1));
      if (activateKey) return activate(actions[activeAction].id);
    }
    if (key.upArrow || key.downArrow) return moveList(key.upArrow ? -1 : 1);
    if ((key.pageUp || key.pageDown) && !detailPaging.canPage)
      return moveList(key.pageUp ? -layout.listRows : layout.listRows);
    if (manager && (input === '/' || character === 'f')) return setFocus('search');
    if (character === 'g' && !admin) return activate('manage');
    if (character === 'r') return activate(!admin || input === 'R' ? 'reload' : 'refresh');
    if (key.return && !admin) return activate('install');
    if (character === 'p' && !admin) return activate('preview');
    if (admin && character === 'a') activate('register');
    else if (admin && character === 'c') activate('contribute');
    else if (admin && key.delete) activate('remove');
  });

  let modal;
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
        : form.kind === 'client' || form.kind === 'register'
          ? 'REGISTER MARKETPLACE'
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
          ...(form.kind === 'register' ? [pluginClients[form.client]] : [clean(form.market.name)]),
          { text: label, color: semantic.accents.label },
          { text: `${value || '…'}▏`, color: semantic.selected, preserveSpacing: true },
          ...buttons(
            [cancel, { label: form.kind === 'source' ? 'Continue' : 'Review', mouseTarget: modalChoice(0) }],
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
            : form.kind === 'client'
              ? 'Choose native client:'
              : clean(form.market.name),
          ...formOptions.map((option, index) => ({
            ...selectableOption(fitText(option, contentWidth - 2), index === form.index),
            mouseTarget: modalChoice(index),
          })),
          ...(form.kind === 'scope' && form.request.client === 'copilot' && form.scopes[form.index] === 'project'
            ? ['Project writes a repository declaration; Copilot reads it next session.']
            : []),
          ...buttons([cancel], -1),
          { text: fitText('↑↓ select · Enter continue · Esc cancel', contentWidth), dimColor: true },
        ],
        columns,
        semantic.selected,
      );
    }
  }

  const clientWidth = layout.listWidth < 24 ? 0 : layout.listWidth < 54 ? 10 : 20;
  const markerWidth = Number(layout.listWidth > 3);
  const nameWidth = layout.listWidth - 2 * markerWidth - clientWidth - Number(clientWidth > 0);
  const listLine = (name: string, client: string, marker = '') =>
    tableLine([
      [marker, markerWidth],
      [clean(name), nameWidth],
      [client, clientWidth],
    ]);
  const field = (label: string, value: string) => detailField(label, label, clean(value), detailsWidth, Infinity);
  const details = offer
    ? SelectionDetails({
        kind: 'plugin',
        kindColor: resolveRowColor('plugin', false),
        id: clean(offerName(offer)),
        description: clean(offer.plugin.description || 'No description available.'),
        width: detailsWidth,
        metadata: [
          ...field('CLIENT', pluginClients[offer.market.client]),
          ...field('MARKETPLACE', offer.market.name),
          ...field('SOURCE', offer.plugin.provenance || offer.market.source),
          ...(offer.plugin.version ? field('VERSION', offer.plugin.version) : []),
        ],
      })
    : selection
      ? SelectionDetails({
          kind: 'marketplace',
          id: clean(selection.name),
          description: selection.builtIn ? 'Built-in marketplace' : 'Registered marketplace',
          width: detailsWidth,
          metadata: [...field('CLIENT', pluginClients[selection.client]), ...field('SOURCE', selection.source)],
        })
      : [];
  const detailPaging = useDashboardDetailPaging({
    lines: details,
    viewport: layout.detailsContentRows,
    enabled: showDetails && !modalActive,
    filterMode: focus === 'search',
    focus,
    menuFilter: menu?.filter,
    resetKey: [current, admin, query, clientFilter, marketplaceFilter, columns, rows],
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
              listHeader: listLine(admin ? 'MARKETPLACE' : 'PLUGIN', 'CLIENT'),
              listRows: resourceTableRows({
                window: listWindow,
                selectedIndex: index,
                emptyMessage: fitText(emptyMessage, layout.listWidth),
                renderRow: (entry, selected, absoluteIndex) => {
                  const client = 'plugin' in entry ? entry.market.client : entry.client;
                  return {
                    key: String(absoluteIndex),
                    color: 'plugin' in entry ? resolveRowColor('plugin', selected) : undefined,
                    text: listLine(
                      'plugin' in entry ? offerName(entry) : entry.name,
                      clientWidth === 10 && client === 'copilot' ? 'Copilot' : pluginClients[client],
                      selected ? '›' : '',
                    ),
                  };
                },
              }),
              detailsTitle: 'SELECTION DETAILS',
              details: detailPaging.visibleLines,
              detailsFooter: actionRows ? ActionButtons({ controls: plan.controlsState, width: detailsWidth }) : null,
              detailsHint: detailPaging.canPage ? 'PgUp/PgDn' : undefined,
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
    modal ? h(ModalOverlay, { modal, columns, rows, mouse, tabStripBottom: chromeRows }) : null,
  );
}
