import { Box, Text, useInput } from 'ink';
import React, { useEffect, useLayoutEffect, useState } from 'react';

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
import { nativePluginScopeLabel } from '../presentation/native-plugin-inventory.js';
import { DASHBOARD_THEME } from './colors.js';
import { dashboardControlsLayout, type ControlsProps } from './components/controls/control-layout-plan.mjs';
import { categorizedShortcutLines, sectionNavigationHints } from './components/shortcuts/shortcut-lines.mjs';
import { ShortcutsPanel, shortcutsPanelRows } from './components/shortcuts/shortcuts-panel.mjs';
import { resourceTableRows, useResourceTableWindow } from './components/table/resource-table.mjs';
import { Controls } from './controls.mjs';
import { cycleIndex, fitColumn, fitText, wrapText } from './helpers.mjs';
import type { DashboardMouseRegions, DashboardMouseTarget, DashboardSection } from './input-transport.mjs';
import { JoinedWorkspace, joinedWorkspaceLayout } from './layouts/joined-workspace.mjs';
import { choiceGroup, loadingModal, modalFrame, ModalOverlay, selectableOption } from './modals.mjs';
import { DASHBOARD_HEADER_ROWS, DashboardHeader } from './sections/header.mjs';

const h = React.createElement;
const { semantic } = DASHBOARD_THEME;
const clients = Object.keys(pluginClients) as PluginClient[];
const sections = ['inventory', 'browse', 'catalogs'] as const;
const focusOrder = ['tabs', 'search', 'actions', 'list'] as const;
const clean = (text: string) => safe(text).replace(/[\r\n\t]/g, ' ');
const titleCase = (text: string) => text[0].toUpperCase() + text.slice(1);
const modalChoice = (index: number) => ({ type: 'modal-choice' as const, index });

type MarketEntry = NativeMarketplace | NativePlugin;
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
  onBack,
  onQuit,
}: {
  manager: PluginManager;
  versionLabel: string;
  columns: number;
  rows: number;
  section: DashboardSection;
  sectionCounts: ControlsProps['sectionCounts'];
  mouse?: DashboardMouseRegions;
  mouseHandler: React.RefObject<((target: DashboardMouseTarget) => void) | null>;
  onNavigate: (section: DashboardSection) => void;
  onBack: () => void;
  onQuit: () => void;
}) {
  const [inventory, setInventory] = useState<PluginInventory>();
  const [offers, setOffers] = useState<NativePlugin[]>([]);
  const [market, setMarket] = useState<NativeMarketplace>();
  const [marketList, setMarketList] = useState<ListState>({ query: '', selected: 0 });
  const [offerList, setOfferList] = useState<ListState>({ query: '', selected: 0 });
  const [focus, setFocus] = useState<(typeof focusOrder)[number]>('list');
  const [actionIndex, setActionIndex] = useState(0);
  const [form, setForm] = useState<Form>();
  const [review, setReview] = useState<Review>();
  const [pageIndex, setPageIndex] = useState(0);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState('Reading native clients…');
  const [loadingFrame, setLoadingFrame] = useState(0);
  const { query, selected } = market ? offerList : marketList;
  const setList = market ? setOfferList : setMarketList;
  const entries: MarketEntry[] = market ? offers : (inventory?.marketplaces ?? []);
  const needle = query.trim().toLowerCase();
  const visible = needle
    ? entries.filter((entry) =>
        `${pluginClients[entry.client]} ${'id' in entry ? `${entry.id} ${nativePluginScopeLabel(entry) ?? ''} ${entry.description ?? ''}` : `${entry.name} ${entry.source}`}`
          .toLowerCase()
          .includes(needle),
      )
    : entries;
  const index = Math.min(selected, Math.max(0, visible.length - 1));
  const current = visible[index];
  const selection = current && !('id' in current) ? current : undefined;
  const installable = current && 'id' in current && current.operations.includes('install') ? current : undefined;
  const issues =
    inventory?.clients.flatMap(({ client, issues }) => issues.map((issue) => `${pluginClients[client]}: ${issue}`)) ??
    [];
  const modalActive = Boolean(busy || form || review);
  const actions = [
    ...(market
      ? [
          ...(installable ? [{ id: 'install', label: 'Install plugin' }] : []),
          { id: 'back', label: 'Back to marketplaces' },
        ]
      : [
          { id: 'register', label: 'Register marketplace' },
          ...(selection
            ? [
                { id: 'browse', label: 'Browse offers' },
                { id: 'refresh', label: 'Refresh' },
              ]
            : []),
          ...(selection && !selection.builtIn ? [{ id: 'remove', label: 'Remove' }] : []),
          ...(selection ? [{ id: 'contribute', label: 'Contribute' }] : []),
        ]),
    { id: 'reload', label: 'Reload list' },
    ...(issues.length ? [{ id: 'issues', label: `Client issues (${issues.length})` }] : []),
  ];
  const controls: ControlsProps = {
    columns,
    rows,
    section,
    sectionCounts,
    focus,
    query: clean(query),
    searchActive: focus === 'search',
    modalActive,
    mouse,
    actions,
    actionsUnderFilters: actions,
    actionIndex: Math.min(actionIndex, actions.length - 1),
    underFilterActionIndex: Math.min(actionIndex, actions.length - 1),
    filterActionsCompact: rows < 32 || columns < 76,
  };
  const chromeRows = DASHBOARD_HEADER_ROWS + dashboardControlsLayout(controls).height;
  const workspaceTop = chromeRows + 1;
  const width = Math.max(1, columns - 2);
  const shortcuts = categorizedShortcutLines(
    {
      Actions: market
        ? [...(installable ? ['Enter install'] : []), 'R reload']
        : [
            ...(selection ? ['Enter browse', 'R refresh', 'C contribute'] : []),
            'A register',
            ...(selection && !selection.builtIn ? ['Delete remove'] : []),
            'Shift+R reload',
          ],
      Filters: ['/ search'],
      Navigation: [...sectionNavigationHints, '↑↓ navigate', 'Esc back', 'Q quit'],
    },
    rows < 40 || columns < 94 ? 'packed' : 'inline',
  );
  const shortcutRows = shortcutsPanelRows(shortcuts, width, true);
  const showShortcuts = rows - workspaceTop - shortcutRows >= 5;
  const height = rows - workspaceTop + 1 - (showShortcuts ? shortcutRows : 0);
  const showDetails = columns >= 76 || height >= 14;
  const layout = joinedWorkspaceLayout(width, height, columns < 76, showDetails, 0, 0.62);
  const listWindow = useResourceTableWindow(visible, index, layout.listRows);

  function openReview(next: Review) {
    setPageIndex(0);
    setConfirm(false);
    setReview(next);
  }
  useEffect(() => {
    let active = true;
    void manager
      .inventory()
      .then(
        (data) => {
          if (active) setInventory(data);
        },
        (error: unknown) => {
          if (active) openReview({ title: 'MARKETPLACES UNAVAILABLE', lines: [String(error)], ok: false });
        },
      )
      .finally(() => {
        if (active) setBusy('');
      });
    return () => {
      active = false;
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
  function leaveOffers() {
    setMarket(undefined);
    setOffers([]);
    setFocus('list');
  }
  async function load() {
    const next = await manager.inventory();
    setInventory(next);
    if (!market) return;
    const refreshed = next.marketplaces.find(({ client, name }) => client === market.client && name === market.name);
    if (!refreshed) return leaveOffers();
    setOffers(await manager.browse(refreshed.client, refreshed.name));
    setMarket(refreshed);
  }
  function apply(operation: () => Promise<AppliedPlugin>) {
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
      openReview({ title: ok ? 'MARKETPLACE ACTION COMPLETE' : 'MARKETPLACE ACTION FAILED', lines, ok });
    });
  }
  function prepare(request: PluginRequest) {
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
    if (!form) return;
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
    if (action === 'back') leaveOffers();
    else if (action === 'issues') openReview({ title: 'NATIVE CLIENT ISSUES', lines: issues, ok: false });
    else if (action === 'reload') void run('Reloading native clients…', load);
    else if (action === 'register') setForm({ kind: 'client', index: clients.indexOf(selection?.client ?? 'claude') });
    else if (action === 'install' && installable)
      requestAction({ client: installable.client, operation: 'install', target: installable.id }, installable);
    else if (selection) {
      if (action === 'contribute') setForm({ kind: 'contribute', market: selection, index: 0 });
      else if (action === 'browse')
        void run('Reading marketplace offers…', async () => {
          setOffers(await manager.browse(selection.client, selection.name));
          setOfferList({ query: '', selected: 0 });
          setMarket(selection);
          setFocus('list');
        });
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
      if (target.type === 'section') onNavigate(target.section);
      else if (target.type === 'focus' && target.focus === 'search') setFocus('search');
      else if (target.type === 'action') activate(target.action);
      else if (target.type === 'row' && target.screen === 'marketplaces') {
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
    if (key.tab)
      return setFocus(focusOrder[cycleIndex(focusOrder.length, focusOrder.indexOf(focus), key.shift ? -1 : 1)]);
    if (focus === 'search') {
      if (key.escape || key.return) setFocus('list');
      else if (key.downArrow || key.upArrow) moveList(key.downArrow ? 1 : -1);
      else if (key.backspace || key.delete) setList({ query: Array.from(query).slice(0, -1).join(''), selected: 0 });
      else if (input >= ' ' && !key.ctrl && !key.meta) setList({ query: (query + input).slice(0, 200), selected: 0 });
      return;
    }
    if (key.escape) return market ? leaveOffers() : onBack();
    if (character === 'q') return onQuit();
    if (character === 'i' || character === 'b' || character === 'm')
      return onNavigate(sections['ibm'.indexOf(character)]);
    if (focus === 'tabs' && (key.leftArrow || key.rightArrow))
      return onNavigate(sections[cycleIndex(sections.length, sections.indexOf(section), key.rightArrow ? 1 : -1)]);
    if (focus === 'tabs' && activateKey) return onNavigate(section);
    if (focus === 'actions') {
      if (key.leftArrow || key.rightArrow)
        return setActionIndex(cycleIndex(actions.length, controls.actionIndex!, key.rightArrow ? 1 : -1));
      if (activateKey) return activate(actions[controls.actionIndex!].id);
    }
    if (key.upArrow || key.downArrow || key.pageUp || key.pageDown)
      return moveList(key.pageUp ? -layout.listRows : key.pageDown ? layout.listRows : key.upArrow ? -1 : 1);
    if (input === '/') return setFocus('search');
    if (character === 'r') return activate(market || input === 'R' ? 'reload' : 'refresh');
    if (key.return) return activate(market ? 'install' : 'browse');
    if (!market && character === 'a') activate('register');
    else if (!market && character === 'c') activate('contribute');
    else if (!market && key.delete) activate('remove');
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

  const clientWidth = layout.listWidth < 54 ? 10 : 20;
  const nameWidth = Math.max(1, layout.listWidth - clientWidth - 3);
  const listLine = (name: string, client: string, marker = ' ') =>
    `${marker} ${fitColumn(clean(name), nameWidth)} ${fitColumn(client, clientWidth)}`;
  const detailsWidth = Math.max(1, (layout.detailsWidth || layout.innerWidth) - 1);
  const details = current
    ? [
        'id' in current ? current.id : current.name,
        pluginClients[current.client],
        ...('id' in current
          ? [
              ...(current.version ? [`Version: ${current.version}`] : []),
              ...(nativePluginScopeLabel(current) ? [`Scope: ${nativePluginScopeLabel(current)}`] : []),
              ...(current.enabled !== undefined ? [current.enabled ? 'Enabled' : 'Disabled'] : []),
              ...(current.status ? [current.status] : []),
              ...(current.description ? [current.description] : []),
            ]
          : [current.source, ...(current.builtIn ? ['Built-in marketplace'] : [])]),
      ]
        .flatMap((line) => wrapText(clean(line), detailsWidth))
        .map((line, index) =>
          h(Text, { key: index, color: index ? semantic.accents.muted : semantic.accents.label }, line),
        )
    : [];
  return h(
    React.Fragment,
    null,
    h(
      Box,
      { width: columns, height: rows, paddingX: 1, flexDirection: 'column' },
      h(DashboardHeader, { versionLabel, columns }),
      h(Controls, controls),
      height >= 6
        ? h(JoinedWorkspace, {
            width,
            height,
            layout,
            showDetails,
            listTitle: market ? `OFFERS · ${clean(market.name)}` : 'MARKETPLACES',
            listMeta: `${visible.length} results`,
            listHeader: listLine(market ? 'PLUGIN' : 'MARKETPLACE', 'CLIENT'),
            listRows: resourceTableRows({
              window: listWindow,
              selectedIndex: index,
              emptyMessage: busy
                ? ' '
                : query
                  ? 'No matching results.'
                  : market
                    ? 'No plugin offers.'
                    : 'No native marketplaces registered.',
              renderRow: (entry, selected, absoluteIndex) => ({
                key: String(absoluteIndex),
                color: undefined,
                text: listLine(
                  'id' in entry ? entry.id : entry.name,
                  clientWidth === 10 && entry.client === 'copilot' ? 'Copilot' : pluginClients[entry.client],
                  selected ? '›' : ' ',
                ),
              }),
            }),
            detailsTitle: 'SELECTION DETAILS',
            details,
            scroll: mouse && !modalActive ? { mouse, top: workspaceTop, list: moveList } : undefined,
          })
        : null,
      showShortcuts ? h(ShortcutsPanel, { lines: shortcuts, width, compact: true }) : null,
    ),
    modal ? h(ModalOverlay, { modal, columns, rows, mouse, tabStripBottom: chromeRows }) : null,
  );
}
