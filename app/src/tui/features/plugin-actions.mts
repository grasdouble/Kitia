import type { Key } from 'ink';
import { useState } from 'react';

import type { PluginManager, PreparedPlugin } from '../../application/plugins.js';
import {
  pluginClients,
  pluginReviewLines,
  pluginScopes,
  type NativePlugin,
  type PluginScope,
} from '../../core/plugins/model.js';
import type { CatalogPluginGroup } from '../../presentation/catalog-plugins.js';
import { safeContributionTerminalText as safe } from '../../presentation/contribution-format.js';
import { nativePluginScopeLabel } from '../../presentation/native-plugin-inventory.js';
import { DASHBOARD_THEME } from '../colors.js';
import { cycleIndex, fitText, wrapText } from '../helpers.mjs';
import type { DashboardMouseTarget } from '../input-transport.mjs';
import { choiceGroup, modalFrame } from '../modals.mjs';
import type { DashboardActivity } from './activity.mjs';
import { installOptionButtons, installSelectField } from './resources/modals.mjs';

type Field = 'plugin-client' | 'scope';
type Focus = Field | 'review' | 'cancel';
type ManagementFocus = 'plugin-action' | 'review' | 'cancel';
type Options = { group: CatalogPluginGroup; index: number; scope?: PluginScope; focus: Focus };
type Review = {
  title: string;
  label?: string;
  lines: string[];
  apply?: PreparedPlugin['apply'];
  page: number;
  confirm: boolean;
  success?: boolean;
  projectDeclaration?: boolean;
};
const { semantic } = DASHBOARD_THEME;
const actionLabel = (action: string) => action[0].toUpperCase() + action.slice(1);

export function useDashboardPluginActions(
  manager: PluginManager | undefined,
  activity: DashboardActivity,
  refreshInventory: () => void,
  columns: number,
  rows: number,
  chromeRows: number,
) {
  const [options, setOptions] = useState<Options>();
  const [management, setManagement] = useState<{ plugin: NativePlugin; index: number; focus: ManagementFocus }>();
  const [menu, setMenu] = useState<{ group: Field | 'plugin-action'; index: number }>();
  const [review, setReview] = useState<Review>();
  const target = options?.group.targets[options.index];
  const scopes = target ? pluginScopes(target.client, 'install') : [];
  const width = Math.max(20, Math.min(64, columns - 4));
  const contentWidth = width - 4;
  const availableRows = rows - chromeRows;
  const compact = availableRows < 22 || contentWidth < 42;
  const buttons = !review
    ? []
    : review.label
      ? [
          { label: 'Cancel', mouseTarget: { type: 'modal-choice' as const, index: 0 } },
          {
            label: review.label,
            color:
              management?.plugin.operations[management.index] === 'uninstall'
                ? semantic.accents.danger
                : semantic.accents.primary,
            mouseTarget: { type: 'modal-choice' as const, index: 1 },
          },
        ]
      : [{ label: 'Close', mouseTarget: { type: 'modal-choice' as const, index: 0 } }];
  const selectedButton = Number(Boolean(review?.label && review.confirm));
  const group = review ? choiceGroup('', buttons, selectedButton) : undefined;
  const buttonRows = (
    group && group.text.length <= contentWidth
      ? [group]
      : buttons.map((button, index) => choiceGroup('', [button], index === selectedButton ? 0 : -1))
  ).map((row) => ({ ...row, alignRight: true }));
  const pageSize = Math.max(1, availableRows - 3 - buttonRows.length * 3 - (compact ? 1 : 8));
  const body =
    review?.lines.flatMap((line) => line.split(/\r?\n/).flatMap((text) => wrapText(safe(text), contentWidth))) ?? [];
  const lastPage = Math.max(0, Math.ceil(body.length / pageSize) - 1);
  const page = Math.min(review?.page ?? 0, lastPage);

  function open(group: CatalogPluginGroup) {
    const scopes = pluginScopes(group.targets[0].client, 'install');
    setOptions({
      group,
      index: 0,
      scope: scopes[0],
      focus: group.targets.length > 1 ? 'plugin-client' : scopes.length > 1 ? 'scope' : 'review',
    });
    activity.setActionMessage('');
  }
  function openInstalled(plugin: NativePlugin) {
    setManagement({
      plugin,
      index: 0,
      focus: plugin.operations.length > 1 ? 'plugin-action' : plugin.operations.length ? 'review' : 'cancel',
    });
    activity.setActionMessage('');
  }
  function close() {
    setOptions(undefined);
    setManagement(undefined);
    setMenu(undefined);
    setReview(undefined);
  }
  function showReview(prepared: PreparedPlugin, note?: string) {
    const registration = prepared.review.operation === 'marketplace-add';
    const projectDeclaration = Boolean(
      prepared.review.operation === 'install' && prepared.review.scope === 'project' && prepared.review.projectSettings,
    );
    const label = registration ? 'Register' : projectDeclaration ? 'Declare' : actionLabel(prepared.review.operation);
    setReview({
      title: registration
        ? 'CONFIRM MARKETPLACE REGISTRATION'
        : projectDeclaration
          ? 'CONFIRM PROJECT ACTIVATION'
          : `CONFIRM ${label.toUpperCase()}`,
      label,
      lines: [...(note ? [note] : []), ...pluginReviewLines(prepared.review)],
      apply: prepared.apply,
      page: 0,
      confirm: false,
      projectDeclaration,
    });
  }
  async function run(message: string, operation: () => Promise<void>) {
    if (activity.actionPending) return;
    activity.setActionPending(true);
    activity.setActionMessage(message);
    try {
      await operation();
    } catch (error) {
      activity.setLastActionFailed(true);
      setReview({
        title: management ? 'PLUGIN ACTION FAILED' : 'PLUGIN INSTALL FAILED',
        lines: [error instanceof Error ? error.message : String(error)],
        success: false,
        page: 0,
        confirm: false,
      });
    } finally {
      activity.setActionMessage('');
      activity.setActionPending(false);
    }
  }
  function validate() {
    if (!manager || !options || !target || menu) return;
    setOptions({ ...options, focus: 'review' });
    void run('Preparing plugin installation...', async () =>
      showReview(await manager.prepareCatalogInstall(target, options.scope)),
    );
  }
  function validateInstalled() {
    if (!manager || !management) return;
    const { plugin, index } = management;
    const operation = plugin.operations[index];
    if (!operation) return;
    setManagement({ ...management, focus: 'review' });
    void run('Preparing native plugin action...', async () =>
      showReview(
        await manager.prepare({
          client: plugin.client,
          operation,
          target: plugin.id,
          scope: pluginScopes(plugin.client, operation, plugin).find((scope) => scope === plugin.scope),
        }),
      ),
    );
  }
  function chooseConfirmation(confirm: boolean) {
    if (!review) return;
    if (!review.apply) return close();
    if (!confirm) {
      setReview(undefined);
      return;
    }
    if (page !== lastPage) return;
    const apply = review.apply;
    void run('Applying native plugin action...', async () => {
      const { result, retry, next } = await apply();
      if (next) {
        refreshInventory();
        showReview(next, `${result.message}\nNative plugin installation requires separate confirmation.`);
      } else if (retry && result.approval) {
        setReview({
          title: 'NATIVE APPROVAL REQUIRED',
          label: 'Approve',
          lines: [result.message, 'Claude requests approval for this exact command:', result.approval.command],
          apply: retry,
          page: 0,
          confirm: false,
        });
      } else {
        refreshInventory();
        activity.setLastActionFailed(!result.ok);
        setReview({
          title: management
            ? result.ok
              ? 'PLUGIN ACTION COMPLETE'
              : 'PLUGIN ACTION FAILED'
            : review.projectDeclaration
              ? result.ok
                ? 'PROJECT ACTIVATION DECLARED'
                : 'PROJECT DECLARATION FAILED'
              : result.ok
                ? 'PLUGIN INSTALLED'
                : 'PLUGIN INSTALL FAILED',
          lines: [result.message],
          success: result.ok,
          page: 0,
          confirm: false,
        });
      }
    });
  }
  const menuCount =
    menu?.group === 'plugin-action'
      ? (management?.plugin.operations.length ?? 0)
      : menu?.group === 'plugin-client'
        ? (options?.group.targets.length ?? 0)
        : scopes.length;
  function moveReview(direction: -1 | 1) {
    if (review) setReview({ ...review, page: Math.max(0, Math.min(lastPage, page + direction)) });
  }
  function toggleOperationMenu() {
    if (!management || management.plugin.operations.length < 2) return;
    setManagement({ ...management, focus: 'plugin-action' });
    setMenu(menu ? undefined : { group: 'plugin-action', index: management.index });
  }
  function moveMenu(direction: -1 | 1) {
    if (menu) setMenu({ ...menu, index: Math.max(0, Math.min(menuCount - 1, menu.index + direction)) });
  }
  function toggleMenu(group: Field) {
    if (!options || (group === 'plugin-client' ? options.group.targets.length < 2 : scopes.length < 2)) return;
    setOptions({ ...options, focus: group });
    setMenu(
      menu?.group === group
        ? undefined
        : {
            group,
            index: group === 'plugin-client' ? options.index : scopes.findIndex((scope) => scope === options.scope),
          },
    );
  }
  function select(index: number) {
    if (!menu) return;
    if (menu.group === 'plugin-action') {
      if (management?.plugin.operations[index]) setManagement({ ...management, index });
      setMenu(undefined);
      return;
    }
    if (!options) return;
    if (menu.group === 'plugin-client') {
      const target = options.group.targets[index];
      if (!target) return;
      const scopes = pluginScopes(target.client, 'install');
      setOptions({ ...options, index, scope: scopes.find((scope) => scope === options.scope) ?? scopes[0] });
    } else {
      const scope = scopes[index];
      if (!scope) return;
      setOptions({ ...options, scope });
    }
    setMenu(undefined);
  }
  function handleInput(input: string, key: Key) {
    const activate = key.return || input === ' ';
    if (activity.actionPending) return;
    if (review) {
      if (key.escape || input.toLowerCase() === 'n') chooseConfirmation(false);
      else if (key.pageDown || key.pageUp || key.downArrow || key.upArrow)
        moveReview(key.pageDown || key.downArrow ? 1 : -1);
      else if (key.leftArrow || key.rightArrow || key.tab) setReview({ ...review, confirm: !review.confirm });
      else if (input.toLowerCase() === 'y') {
        if (review.apply) chooseConfirmation(true);
      } else if (activate) chooseConfirmation(page === lastPage && review.confirm);
      return;
    }
    if (management) {
      if (key.tab || input === '\t') {
        const fields: ManagementFocus[] = [];
        if (management.plugin.operations.length > 1) fields.push('plugin-action');
        if (management.plugin.operations.length) fields.push('review');
        fields.push('cancel');
        setManagement({
          ...management,
          focus: fields[cycleIndex(fields.length, fields.indexOf(management.focus), key.shift ? -1 : 1)],
        });
        setMenu(undefined);
      } else if (menu) {
        if (key.escape) setMenu(undefined);
        else if (key.upArrow || key.downArrow) moveMenu(key.upArrow ? -1 : 1);
        else if (activate) select(menu.index);
      } else if (key.escape) close();
      else if (activate) {
        if (management.focus === 'plugin-action') toggleOperationMenu();
        else if (management.focus === 'review') validateInstalled();
        else close();
      }
      return;
    }
    if (!options) return;
    if (key.tab || input === '\t') {
      setMenu(undefined);
      const fields: Focus[] = [];
      if (options.group.targets.length > 1) fields.push('plugin-client');
      if (scopes.length > 1) fields.push('scope');
      fields.push('review', 'cancel');
      setOptions({
        ...options,
        focus: fields[cycleIndex(fields.length, fields.indexOf(options.focus), key.shift ? -1 : 1)],
      });
    } else if (menu) {
      if (key.escape) setMenu(undefined);
      else if (key.upArrow || key.downArrow) moveMenu(key.upArrow ? -1 : 1);
      else if (activate) select(menu.index);
    } else if (key.escape) close();
    else if (activate) {
      if (options.focus === 'review') validate();
      else if (options.focus === 'cancel') close();
      else toggleMenu(options.focus);
    }
  }
  function handleMouse(target: DashboardMouseTarget) {
    if (activity.actionPending) return;
    if (review) {
      if (target.type === 'modal-choice') chooseConfirmation(target.index === 1);
      return;
    }
    if (target.type === 'modal-select') {
      if (target.action === 'dismiss') setMenu(undefined);
      else if (target.action === 'toggle') {
        if (target.group === 'plugin-action') toggleOperationMenu();
        else if (target.group === 'plugin-client' || target.group === 'scope') toggleMenu(target.group);
      }
    } else if (target.type === 'modal-option' && target.group === menu?.group) select(target.index);
    else if (target.type === 'modal-install-action' && !menu) {
      if (target.action === 'cancel') close();
      else if (management) validateInstalled();
      else validate();
    }
  }
  function modal() {
    if (review) {
      const final = page === lastPage;
      const hint = !final
        ? 'PGUP / PGDN PAGE · ESC BACK'
        : `${lastPage ? 'PGUP / PGDN PAGE · ' : ''}${review.apply ? '←/→ CHOOSE · ENTER CONFIRM · Y/N SHORTCUTS' : 'ENTER / ESC CLOSE'}`;
      const frame = modalFrame(
        review.title,
        [
          ...body.slice(page * pageSize, (page + 1) * pageSize).map((text) => ({ text, preserveSpacing: true })),
          ...(lastPage ? [{ text: `Page ${page + 1}/${lastPage + 1}`, dimColor: true }] : []),
          ...(final ? buttonRows : [{ ...choiceGroup('', [buttons[0]], 0), alignRight: true }]),
          compact
            ? { text: fitText(lastPage ? 'PGUP / PGDN · ESC BACK' : 'ENTER / ESC', contentWidth), dimColor: true }
            : hint,
        ],
        columns,
        review.success === undefined
          ? semantic.accents.warning
          : review.success
            ? semantic.accents.success
            : semantic.accents.error,
      );
      return lastPage ? { ...frame, scroll: moveReview } : frame;
    }
    if (management) {
      const { plugin, index, focus } = management;
      const operation = plugin.operations[index];
      const scopeLabel = nativePluginScopeLabel(plugin);
      const frame = modalFrame(
        'MANAGE PLUGIN',
        [
          { text: fitText(safe(plugin.id), contentWidth) },
          {
            text: fitText(
              safe(`${pluginClients[plugin.client]} · ${scopeLabel ?? 'Native scope not reported'}`),
              contentWidth,
            ),
            dimColor: true,
          },
          ...(operation
            ? installSelectField('Action', actionLabel(operation), 'plugin-action', {
                focused: focus === 'plugin-action',
                open: Boolean(menu),
                enabled: plugin.operations.length > 1,
                rows: compact ? 0 : rows,
              })
            : ['No native actions available.']),
          ...installOptionButtons(focus, 'Review', Boolean(operation), contentWidth),
          ...(!compact
            ? [menu ? '↑↓ MOVE · ENTER SELECT · TAB / ESC CLOSE' : 'TAB MOVE · ENTER / SPACE ACTIVATE · ESC BACK']
            : []),
        ],
        columns,
        semantic.selected,
      );
      if (!menu) return frame;
      return {
        ...frame,
        selectMenu: {
          group: 'plugin-action' as const,
          index: menu.index,
          move: moveMenu,
          items: plugin.operations.map((operation, option) => ({
            title: `${option === index ? '✓ ' : ''}${actionLabel(operation)}`,
          })),
        },
      };
    }
    if (!options || !target) return null;
    const field = (label: string, value: string, group: Field, enabled: boolean) =>
      installSelectField(label, fitText(safe(value), contentWidth - 1), group, {
        focused: options.focus === group,
        open: menu?.group === group,
        rows,
        enabled,
      });
    const frame = modalFrame(
      'INSTALL OPTIONS',
      [
        { text: fitText(safe(`${options.group.catalog.toUpperCase()} / plugin:${options.group.id}`), contentWidth) },
        ...field('Client', pluginClients[target.client], 'plugin-client', options.group.targets.length > 1),
        ...field(
          'Scope',
          options.scope ? actionLabel(options.scope) : 'Managed by the native client',
          'scope',
          scopes.length > 1,
        ),
        ...(target.client === 'copilot' && options.scope === 'project'
          ? [
              {
                text: 'Project writes a repository declaration; Copilot reads it next session.',
                color: semantic.accents.warning,
              },
            ]
          : []),
        { text: fitText(safe(`Marketplace: ${target.marketplace}`), contentWidth), dimColor: true },
        {
          text: rows < 20 ? 'The client selects the version.' : 'The native client selects the installed version.',
          color: semantic.accents.warning,
        },
        ...installOptionButtons(options.focus, 'Validate', true, contentWidth),
        {
          text: menu ? '↑↓ MOVE · ENTER SELECT · TAB / ESC CLOSE' : 'TAB MOVE · ENTER / SPACE ACTIVATE · ESC BACK',
          dimColor: true,
        },
      ],
      columns,
      semantic.selected,
    );
    if (!menu) return frame;
    return {
      ...frame,
      selectMenu: {
        group: menu.group,
        index: menu.index,
        move: moveMenu,
        items:
          menu.group === 'plugin-client'
            ? options.group.targets.map((target, index) => ({
                title: `${index === options.index ? '✓ ' : ''}${pluginClients[target.client]}`,
                detail: safe(target.marketplace),
              }))
            : scopes.map((scope) => ({ title: `${scope === options.scope ? '✓ ' : ''}${actionLabel(scope)}` })),
      },
    };
  }
  return {
    active: Boolean(options || management),
    open,
    openInstalled,
    handleInput,
    handleMouse,
    modal,
  };
}
