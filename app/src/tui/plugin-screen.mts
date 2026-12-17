import { Box, Text, useInput, useWindowSize } from 'ink';
import React, { useEffect, useMemo, useState } from 'react';

import type { PluginManager, AppliedPlugin } from '../application/plugins.js';
import {
  pluginClients,
  pluginReviewLines,
  pluginScopes,
  type NativePlugin,
  type NativeMarketplace,
  type PluginClient,
  type PluginInventory,
  type PluginRequest,
  type PluginScope,
} from '../core/plugins/model.js';
import { contributionReviewLines } from '../presentation/contribution-format.js';
import { DASHBOARD_THEME } from './colors.js';
import { DashboardHeader } from './sections/header.mjs';

const h = React.createElement;
const clients = Object.keys(pluginClients) as PluginClient[];
const tabs = ['Installed', 'Marketplaces', 'Available'] as const;
type Tab = (typeof tabs)[number];
type Sheet = {
  lines: string[];
  apply?: () => Promise<AppliedPlugin>;
  publish?: () => Promise<string>;
  native?: boolean;
  projectDeclaration?: boolean;
};
type ContributionInput =
  | { stage: 'action'; market: NativeMarketplace }
  | { stage: 'source'; market: NativeMarketplace; action: 'add' | 'update' }
  | { stage: 'target'; market: NativeMarketplace; action: 'add' | 'update'; source: string };

export function PluginScreen({
  manager,
  versionLabel,
  onBack,
  onQuit,
}: {
  manager: PluginManager;
  versionLabel: string;
  onBack: () => void;
  onQuit: () => void;
}) {
  const { columns = 80, rows = 24 } = useWindowSize();
  const [inventory, setInventory] = useState<PluginInventory>();
  const [available, setAvailable] = useState<NativePlugin[]>([]);
  const [tab, setTab] = useState<Tab>('Installed');
  const [market, setMarket] = useState<NativeMarketplace>();
  const [selected, setSelected] = useState(0);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<'filter' | 'source'>();
  const [source, setSource] = useState('');
  const [contribution, setContribution] = useState<ContributionInput>();
  const [targetClient, setTargetClient] = useState<PluginClient>('claude');
  const [choice, setChoice] = useState<{ request: PluginRequest; scopes: readonly PluginScope[]; index: number }>();
  const [sheet, setSheet] = useState<Sheet>();
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ message: string; ok: boolean }>();
  const showing = tab === 'Installed' ? (inventory?.plugins ?? []) : available;
  const visible = (tab === 'Marketplaces' ? (inventory?.marketplaces ?? []) : showing).filter((entry) =>
    ('id' in entry
      ? `${entry.id} ${entry.scope ?? ''} ${pluginClients[entry.client]}`
      : `${entry.name} ${pluginClients[entry.client]}`
    )
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  const index = Math.min(selected, Math.max(0, visible.length - 1));
  const current = visible[index];
  const pageSize = Math.max(2, rows - 16);

  async function load() {
    const next = await manager.inventory();
    setInventory(next);
    if (!market || tab !== 'Available') return;
    if (next.marketplaces.some(({ client, name }) => client === market.client && name === market.name)) {
      setAvailable(await manager.browse(market.client, market.name));
    } else {
      setMarket(undefined);
      setAvailable([]);
    }
  }
  useEffect(() => {
    let active = true;
    setBusy(true);
    void manager.inventory().then(
      (data) => {
        if (!active) return;
        setBusy(false);
        setInventory(data);
      },
      (error: unknown) => {
        if (!active) return;
        setBusy(false);
        setNotice({ message: String(error), ok: false });
      },
    );
    return () => {
      active = false;
    };
  }, [manager]);

  async function handle(action: () => Promise<void>) {
    setBusy(true);
    setNotice(undefined);
    try {
      await action();
    } catch (error) {
      setNotice({ message: error instanceof Error ? error.message : String(error), ok: false });
    } finally {
      setBusy(false);
    }
  }
  function selectTab(next: Tab) {
    setTab(next);
    setQuery('');
    setSelected(0);
  }
  function review(request: PluginRequest) {
    setChoice(undefined);
    void handle(async () => {
      const prepared = await manager.prepare(request);
      const projectDeclaration = Boolean(
        prepared.review.operation === 'install' &&
        prepared.review.scope === 'project' &&
        prepared.review.projectSettings,
      );
      setSheet({
        lines: pluginReviewLines(prepared.review),
        apply: prepared.apply,
        projectDeclaration,
      });
      setOffset(0);
    });
  }
  function requestAction(request: PluginRequest, plugin?: NativePlugin) {
    const scopes = pluginScopes(request.client, request.operation, plugin);
    if (scopes.length && !request.scope) setChoice({ request, scopes, index: 0 });
    else review(request);
  }
  function apply(operation: () => Promise<AppliedPlugin>) {
    setSheet(undefined);
    void handle(async () => {
      const { result, retry } = await operation();
      if (retry && result.approval) {
        setSheet({
          lines: [result.message, 'Claude requests approval for this exact command:', result.approval.command],
          apply: retry,
          native: true,
        });
        setOffset(0);
      } else {
        try {
          await load();
          setNotice(result);
        } catch (error) {
          setNotice({ ok: false, message: `${result.message}\nCould not refresh inventory: ${String(error)}` });
        }
      }
    });
  }
  const lines = useMemo(() => {
    const width = Math.max(10, columns - 5);
    const lines: string[] = [];
    for (const block of sheet?.lines ?? []) {
      for (const raw of block.split(/\r?\n/)) {
        const line = raw.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ');
        if (line.length <= width) lines.push(line);
        else {
          const characters = Array.from(line);
          for (let offset = 0; offset < characters.length; offset += width) {
            lines.push(characters.slice(offset, offset + width).join(''));
          }
        }
      }
    }
    return lines;
  }, [columns, sheet]);
  const reviewHeight = Math.max(1, rows - 12);
  const maxOffset = Math.max(0, lines.length - reviewHeight);
  useInput((input, key) => {
    if (key.ctrl && input === 'c') return onQuit();
    if (busy) return;
    if (sheet) {
      if (key.escape) {
        if (sheet.native) setNotice({ ok: false, message: 'Native command not approved.' });
        setSheet(undefined);
      } else if (key.downArrow || key.pageDown)
        setOffset(Math.min(maxOffset, offset + (key.pageDown ? reviewHeight : 1)));
      else if (key.upArrow || key.pageUp) setOffset(Math.max(0, offset - (key.pageUp ? reviewHeight : 1)));
      else if (input === 'y' && offset >= maxOffset) {
        if (sheet.apply) apply(sheet.apply);
        else if (sheet.publish) {
          const publish = sheet.publish;
          setSheet(undefined);
          void handle(async () => setNotice({ message: `Contribution submitted: ${await publish()}`, ok: true }));
        }
      }
      return;
    }
    if (contribution) {
      if (key.escape) setContribution(undefined);
      else if (contribution.stage === 'action') {
        if (input === 'a' || input === 'u')
          setContribution({ ...contribution, stage: 'source', action: input === 'a' ? 'add' : 'update' });
      } else if (key.return && source.trim()) {
        const input = source.trim();
        setSource('');
        if (contribution.stage === 'source') setContribution({ ...contribution, stage: 'target', source: input });
        else {
          const { market, action, source } = contribution;
          setContribution(undefined);
          void handle(async () => {
            const { review, submit } = await manager.prepareContribution({
              marketplace: market.name,
              client: market.client,
              source,
              ...(action === 'add' ? { action, destination: input } : { action, plugin: input }),
            });
            setSheet({
              lines: [
                `Editable package: ${source}`,
                ...contributionReviewLines(review),
                `PR title: ${review.title}`,
                `PR body: ${review.body}`,
              ],
              publish: review.blocked.length ? undefined : () => submit(review.title, review.body),
            });
            setOffset(0);
          });
        }
      } else if (key.backspace || key.delete) setSource(Array.from(source).slice(0, -1).join(''));
      else if (input && !key.ctrl && !key.meta && input >= ' ') setSource((source + input).slice(0, 4096));
      return;
    }
    if (choice) {
      if (key.escape) {
        setChoice(undefined);
      } else if (key.upArrow || key.downArrow)
        setChoice({
          ...choice,
          index: (choice.index + choice.scopes.length + (key.downArrow ? 1 : -1)) % choice.scopes.length,
        });
      else if (key.return) {
        review({ ...choice.request, scope: choice.scopes[choice.index] });
      }
      return;
    }
    if (editing) {
      if (key.escape) setEditing(undefined);
      else if (key.tab && editing === 'source')
        setTargetClient(clients[(clients.indexOf(targetClient) + 1) % clients.length]);
      else if (key.return) {
        setEditing(undefined);
        if (editing === 'source' && source.trim())
          requestAction({ client: targetClient, operation: 'marketplace-add', target: source.trim() });
      } else if (key.backspace || key.delete) {
        if (editing === 'source') setSource(Array.from(source).slice(0, -1).join(''));
        else {
          setQuery(Array.from(query).slice(0, -1).join(''));
          setSelected(0);
        }
      } else if (input && !key.ctrl && !key.meta && input >= ' ') {
        if (editing === 'source') setSource((source + input).slice(0, 4096));
        else {
          setQuery((query + input).slice(0, 200));
          setSelected(0);
        }
      }
      return;
    }
    if (key.escape) return onBack();
    if (input === 'q') return onQuit();
    if (key.tab) return selectTab(tabs[(tabs.indexOf(tab) + (key.shift ? tabs.length - 1 : 1)) % tabs.length]);
    if (key.upArrow || key.downArrow)
      return setSelected(Math.max(0, Math.min(visible.length - 1, index + (key.downArrow ? 1 : -1))));
    if (input === '/') return setEditing('filter');
    if (input === 'v' && notice) {
      setSheet({ lines: [notice.message] });
      setOffset(0);
      return;
    }
    if (input === 'r') return void handle(load);
    if (tab === 'Marketplaces' && input === 'a') {
      setSource('');
      setTargetClient(current?.client ?? 'claude');
      return setEditing('source');
    }
    if (!current) return;
    if (!('id' in current)) {
      if (input === 'c') {
        setSource('');
        setContribution({ stage: 'action', market: current });
        return;
      }
      if (key.return)
        void handle(async () => {
          setAvailable(await manager.browse(current.client, current.name));
          setMarket(current);
          selectTab('Available');
        });
      if (input === 'u' || (input === 'd' && !current.builtIn))
        requestAction({
          client: current.client,
          operation: input === 'u' ? 'marketplace-update' : 'marketplace-remove',
          target: current.name,
        });
    } else {
      const operation = key.return
        ? 'install'
        : input === 'u'
          ? 'update'
          : input === 'e'
            ? 'enable'
            : input === 'd'
              ? 'disable'
              : input === 'x'
                ? 'uninstall'
                : undefined;
      if (operation && current.operations.includes(operation))
        requestAction(
          {
            client: current.client,
            operation,
            target: current.id,
            scope:
              current.installed &&
              pluginScopes(current.client, operation, current).includes(current.scope as PluginScope)
                ? (current.scope as PluginScope)
                : undefined,
          },
          current,
        );
    }
  });
  const clean = (line: string) => line.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ');
  const display = (line: string, key?: number | string, color?: string) =>
    h(Text, { key, color, wrap: 'truncate-end' }, clean(line));
  const start = Math.max(0, Math.min(index, visible.length - pageSize));
  const instructions =
    tab === 'Marketplaces'
      ? 'Enter Browse · A Register · U Refresh · D Remove · C Contribute'
      : tab === 'Available'
        ? 'Enter Install'
        : 'U Update · E Enable · D Disable · X Uninstall';
  return h(
    Box,
    { flexDirection: 'column' },
    h(DashboardHeader, { versionLabel, columns, compact: true }),
    h(
      Box,
      { flexDirection: 'column', paddingX: 1 },
      h(
        Text,
        { bold: true },
        `Inventory / Plugins · ${tab}${tab === 'Available' && market ? ` / ${market.name}` : ''}`,
      ),
      sheet
        ? h(
            React.Fragment,
            null,
            ...lines.slice(offset, offset + reviewHeight).map((line, i) => display(line, i)),
            display(
              offset < maxOffset
                ? '↓ / Page Down to read remaining details · Esc Back'
                : sheet.publish
                  ? 'Y Create pull request · Esc Cancel'
                  : sheet.apply
                    ? 'Y Confirm · Esc Cancel'
                    : 'Esc Back',
            ),
          )
        : choice
          ? h(
              React.Fragment,
              null,
              h(Text, null, 'Choose install scope:'),
              ...choice.scopes.map((scope, i) =>
                display(
                  `${i === choice.index ? '›' : ' '} ${scope[0].toUpperCase()}${scope.slice(1)}`,
                  i,
                  i === choice.index ? DASHBOARD_THEME.semantic.selected : undefined,
                ),
              ),
              ...(choice.request.client === 'copilot' && choice.scopes[choice.index] === 'project'
                ? [display('Project writes a repository declaration; Copilot reads it next session.')]
                : []),
              display('↑ ↓ Select · Enter Continue · Esc Cancel'),
            )
          : contribution
            ? h(
                React.Fragment,
                null,
                display(`Contribute to ${contribution.market.name} · ${pluginClients[contribution.market.client]}`),
                display(
                  contribution.stage === 'action'
                    ? 'A Propose a new plugin · U Propose a plugin update'
                    : contribution.stage === 'source'
                      ? `Editable plugin directory (not installed cache): ${source}`
                      : contribution.action === 'add'
                        ? `New repository package path (e.g. plugins/my-plugin): ${source}`
                        : `Existing marketplace plugin name: ${source}`,
                ),
                display(contribution.stage === 'action' ? 'Esc Cancel' : 'Enter Continue · Esc Cancel'),
              )
            : editing === 'source'
              ? h(
                  React.Fragment,
                  null,
                  display(`Client: ${pluginClients[targetClient]} (Tab changes client)`),
                  display(`Marketplace URL, repository or directory (e.g. ./.agents): ${source}`),
                  display('Enter Review · Esc Cancel'),
                )
              : h(
                  React.Fragment,
                  null,
                  display(
                    `Tab Switch view · / Filter · R Refresh inventory · Esc Back${editing === 'filter' ? ` · Filter: ${query}` : ''}`,
                  ),
                  display(instructions),
                  ...(busy ? [display('Reading native clients…')] : []),
                  ...(notice
                    ? notice.message
                        .split(/\r?\n/)
                        .slice(0, 3)
                        .map((line, i) =>
                          display(
                            `${i === 0 ? 'V Details · ' : ''}${line}`,
                            `notice:${i}`,
                            notice.ok ? undefined : DASHBOARD_THEME.semantic.accents.error,
                          ),
                        )
                    : []),
                  ...(inventory?.clients.flatMap((entry) =>
                    entry.issues.map((message, i) =>
                      display(
                        `${pluginClients[entry.client]}: ${message}`,
                        `issue:${entry.client}:${i}`,
                        DASHBOARD_THEME.semantic.accents.error,
                      ),
                    ),
                  ) ?? []),
                  ...visible
                    .slice(start, start + pageSize)
                    .map((entry, i) =>
                      display(
                        'id' in entry
                          ? `${start + i === index ? '›' : ' '} ${pluginClients[entry.client]} · ${entry.id} · ${entry.scope ?? '—'}${entry.enabled === undefined ? '' : entry.enabled ? ' · Enabled' : ' · Disabled'}${entry.status ? ` · ${entry.status}` : ''}`
                          : `${start + i === index ? '›' : ' '} ${pluginClients[entry.client]} · ${entry.name} · ${entry.source}`,
                        start + i,
                        start + i === index ? DASHBOARD_THEME.semantic.selected : undefined,
                      ),
                    ),
                  ...(!visible.length && !busy
                    ? [display(tab === 'Available' && !market ? 'Browse a marketplace first.' : 'No entries.')]
                    : []),
                ),
    ),
  );
}
