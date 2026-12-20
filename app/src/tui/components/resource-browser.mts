'use strict';

import { Box, Text } from 'ink';
import React from 'react';

import { installationScopes } from '../../core/installations/destinations.js';
import type { CatalogResource } from '../../core/resources/model.js';
import { DASHBOARD_THEME } from '../colors.js';
import { Controls } from '../controls.mjs';
import { joinedWorkspaceLayout, type JoinedWorkspaceLayout } from '../layouts/joined-workspace.mjs';
import { DASHBOARD_HEADER_ROWS } from '../sections/header.mjs';
import { ActionButtons } from './button/button-layout.mjs';
import { ActionButton } from './button/button.mjs';
import {
  dashboardActionButtonRows,
  dashboardControlsLayout,
  type ControlsProps,
} from './controls/control-layout-plan.mjs';
import { InventorySummaryCards } from './inventory-summary-cards.mjs';

const h = React.createElement;

// Outer border, list title/rule/table header, and one resource row.
const minimumWorkspaceHeight = 2 + 3 + 1;

export interface ResourceBrowserPlan {
  controlsState: ControlsProps;
  tabsProps: ControlsProps;
  filterProps: ControlsProps;
  tabsHeight: number;
  summaryRows: number;
  ultraCompactSummary: boolean;
  compactSummary: boolean;
  scopeSwitchHeight: 1 | 2 | 3;
  scopeSwitchTop: number;
  chromeRows: number;
  workspaceGap: number;
  workspaceHeight: number;
  workspaceTop: number;
  showWorkspaceDetails: boolean;
  showShortcuts: boolean;
  outerWorkspaceWidth: number;
  actionRows: number;
  toolbarActions?: ControlsProps;
  workspaceLayout: JoinedWorkspaceLayout;
  listContentWidth: number;
  detailsContentWidth: number;
}

export function resourceBrowserChromePlan(controls: ControlsProps, columns: number, rows: number) {
  const tabsProps = { ...controls, part: 'tabs' as const, showSearch: false };
  const tabsHeight = dashboardControlsLayout(tabsProps).height;
  const ultraCompactSummary = rows < 40 || columns < 76;
  const compactSummary = rows < 50 || columns < 76;
  const showInventorySummary = controls.showInventorySummary ?? controls.section === 'inventory';
  const summaryRows = showInventorySummary ? (ultraCompactSummary ? 1 : 1 + (compactSummary ? 3 : 4)) : 0;
  const scopeSwitchHeight: ResourceBrowserPlan['scopeSwitchHeight'] =
    controls.showUnmanagedToggle && columns < 45 ? 2 : rows < 34 || columns < 60 ? 1 : 3;
  const scopeRows = controls.inventoryScope ? scopeSwitchHeight : 0;
  const filterProps = {
    ...controls,
    part: 'filters' as const,
    layout: 'toolbar' as const,
    rowOffset: tabsHeight + summaryRows,
  };
  const chromeRows =
    DASHBOARD_HEADER_ROWS + filterProps.rowOffset + scopeRows + dashboardControlsLayout(filterProps).height;
  return {
    tabsProps,
    filterProps,
    tabsHeight,
    summaryRows,
    ultraCompactSummary,
    compactSummary,
    scopeSwitchHeight,
    scopeRows,
    chromeRows,
  };
}

export function resourceBrowserPlan({
  controls,
  modalActive,
  columns,
  rows,
  warningRows,
  shortcutRows,
  showDetails,
  priorityDetailRows = 0,
}: {
  controls: ControlsProps;
  modalActive: boolean;
  columns: number;
  rows: number;
  /** Inventory scan warnings reserve their actual rendered height; Browse passes zero. */
  warningRows: number;
  shortcutRows: number;
  showDetails: boolean;
  /** Prefer this many selection detail rows over boxed actions and shortcuts. */
  priorityDetailRows?: number;
}): ResourceBrowserPlan {
  let controlsState = { ...controls, modalActive, actionPairs: true, hideActionHeading: true };
  const chrome = resourceBrowserChromePlan(controlsState, columns, rows);
  const { scopeRows } = chrome;
  const controlsChromeRows = chrome.chromeRows - scopeRows;
  const { chromeRows } = chrome;
  const workspaceGap = rows < 30 || columns < 76 ? 0 : 1;
  const availableWorkspaceHeight = rows - chromeRows - warningRows - workspaceGap;
  let showShortcuts = shortcutRows > 0 && availableWorkspaceHeight - shortcutRows >= minimumWorkspaceHeight;
  let workspaceHeight = Math.max(1, availableWorkspaceHeight - (showShortcuts ? shortcutRows : 0));
  const stackedWorkspace = columns < 94;
  const outerWorkspaceWidth = columns - 2;
  const layoutWorkspace = (details: boolean, actionRows = 0) =>
    joinedWorkspaceLayout(outerWorkspaceWidth, workspaceHeight, stackedWorkspace, details, actionRows);
  let workspaceLayout = layoutWorkspace(showDetails);
  const detailsContentWidth = Math.max(1, (workspaceLayout.detailsWidth || workspaceLayout.innerWidth) - 1);
  let actionRows = showDetails ? dashboardActionButtonRows(controlsState, detailsContentWidth) : 0;
  let toolbarActions: ControlsProps | undefined;
  let toolbarActionRows = 0;
  if (actionRows) {
    workspaceLayout = layoutWorkspace(true, actionRows);
    if (
      workspaceLayout.detailsContentRows < Math.max(4, priorityDetailRows) ||
      workspaceHeight < minimumWorkspaceHeight
    ) {
      controlsState = { ...controlsState, compactActions: true };
      actionRows = dashboardActionButtonRows(controlsState, detailsContentWidth);
      workspaceLayout = layoutWorkspace(true, actionRows);
      if (showShortcuts && workspaceLayout.detailsContentRows < priorityDetailRows) {
        workspaceHeight += shortcutRows;
        showShortcuts = false;
        workspaceLayout = layoutWorkspace(true, actionRows);
      }
      if (actionRows > workspaceLayout.detailsRows || workspaceHeight < minimumWorkspaceHeight) {
        // A short stacked pane may not have any body rows. Keep its actions on
        // the full-width resource toolbar instead, with their own height budget.
        toolbarActions = { ...controlsState, actionPairs: false };
        toolbarActionRows = dashboardActionButtonRows(toolbarActions, outerWorkspaceWidth);
        workspaceHeight = availableWorkspaceHeight - (showShortcuts ? shortcutRows : 0) - toolbarActionRows;
        if (workspaceHeight < minimumWorkspaceHeight && showShortcuts) {
          workspaceHeight += shortcutRows;
          showShortcuts = false;
        }
        if (workspaceHeight < minimumWorkspaceHeight) workspaceHeight = 0;
        actionRows = 0;
        workspaceLayout = layoutWorkspace(true);
      }
    }
  }
  const showWorkspaceDetails = showDetails && (!stackedWorkspace || workspaceLayout.detailsRows > 0);
  if (showDetails && !showWorkspaceDetails) workspaceLayout = layoutWorkspace(false);
  return {
    controlsState,
    ...chrome,
    scopeSwitchTop: controlsChromeRows + toolbarActionRows + 1,
    chromeRows,
    workspaceGap,
    workspaceHeight,
    workspaceTop: chromeRows + toolbarActionRows + warningRows + workspaceGap + 1,
    showWorkspaceDetails,
    showShortcuts,
    outerWorkspaceWidth,
    actionRows,
    toolbarActions,
    workspaceLayout,
    listContentWidth: workspaceLayout.listWidth,
    detailsContentWidth,
  };
}

const scopes = installationScopes.map((scope) => {
  const label = scope === 'user' ? 'User' : 'Project';
  return { scope, label, width: label.length + 3 };
});
const scopeRule = scopes.map(({ width }) => '─'.repeat(width));

function InventoryScopeSwitch({ controls, top, height }: { controls: ControlsProps; top: number; height: 1 | 2 | 3 }) {
  const { inventoryScope, mouse, modalActive, focus, showUnmanagedToggle, showUnmanaged } = controls;
  const compact = height !== 3;
  const toggleLabel = showUnmanaged ? 'Hide unmanaged' : 'Show unmanaged';
  const toggleFocused = focus === 'unmanaged-toggle';
  const visibleToggleLabel = `${toggleFocused ? '› ' : ''}${toggleLabel}`;
  const toggleWidth = visibleToggleLabel.length + 4;
  React.useLayoutEffect(() => {
    if (!mouse || modalActive) return;
    let left = 2;
    const scopeRegions = scopes.map(({ scope, width }, index) => {
      const right = left + width + Number(index === scopes.length - 1);
      const region = {
        left,
        right,
        top,
        bottom: top + (height === 3 ? 2 : 0),
        target: { type: 'inventory-scope' as const, scope },
      };
      left = right + 1;
      return region;
    });
    const toggleTop = top + (height === 2 ? 1 : 0);
    const toggleLeft = height === 2 ? 2 : left + 1;
    const toggleRegions = showUnmanagedToggle
      ? [
          {
            left: toggleLeft,
            right: toggleLeft + toggleWidth - 1,
            top: toggleTop,
            bottom: toggleTop + (height === 3 ? 2 : 0),
            target: { type: 'action' as const, action: 'toggle-unmanaged' },
          },
        ]
      : [];
    mouse.replace('inventory-scope', [...scopeRegions, ...toggleRegions]);
    return () => mouse.replace('inventory-scope', []);
  }, [mouse, modalActive, top, height, showUnmanagedToggle, toggleWidth]);
  const { semantic } = DASHBOARD_THEME;
  const borderColor = focus === 'scope' ? semantic.selected : semantic.accents.muted;
  const scopeControl = h(
    Box,
    { flexDirection: 'column', flexShrink: 0 },
    height === 3 ? h(Text, { color: borderColor }, `╭${scopeRule.join('┬')}╮`) : null,
    h(
      Text,
      { color: borderColor },
      ...scopes.flatMap(({ scope, label }) => {
        const selected = scope === inventoryScope;
        return [
          '│',
          h(
            Text,
            {
              key: scope,
              color: selected ? semantic.selectedForeground : semantic.accents.neutral,
              backgroundColor: selected ? semantic.selected : undefined,
              bold: selected,
            },
            `${selected ? '› ' : '  '}${label} `,
          ),
        ];
      }),
      '│',
    ),
    height === 3 ? h(Text, { color: borderColor }, `╰${scopeRule.join('┴')}╯`) : null,
  );
  const toggleControl = showUnmanagedToggle
    ? h(
        Box,
        { flexDirection: 'column', width: toggleWidth, height: compact ? 1 : 3, flexShrink: 0 },
        h(ActionButton, {
          id: 'toggle-unmanaged',
          label: visibleToggleLabel,
          width: toggleWidth,
          active: false,
          color: semantic.accents.neutral,
          selectedForeground: semantic.selectedForeground,
          compact,
        }),
      )
    : null;
  if (height === 2) return h(Box, { flexDirection: 'column', flexShrink: 0 }, scopeControl, toggleControl);
  return h(
    Box,
    { flexDirection: 'row', alignItems: 'center', flexShrink: 0 },
    scopeControl,
    showUnmanagedToggle ? h(Box, { marginLeft: 1, flexShrink: 0 }, toggleControl) : null,
  );
}

// ResourceBrowserChrome: tabs, an Inventory-only summary, and contextual controls.
export function ResourceBrowserChrome({
  plan,
  resources,
  columns,
}: {
  plan: ResourceBrowserPlan;
  resources: CatalogResource[];
  columns: number;
}) {
  return h(
    React.Fragment,
    null,
    h(Controls, plan.tabsProps),
    plan.summaryRows
      ? h(InventorySummaryCards, {
          resources,
          width: columns - 2,
          compact: plan.compactSummary,
          ultraCompact: plan.ultraCompactSummary,
          marginTop: plan.ultraCompactSummary ? 0 : 1,
        })
      : null,
    h(Controls, plan.filterProps),
    plan.toolbarActions ? ActionButtons({ controls: plan.toolbarActions, width: columns - 2 }) : null,
    plan.controlsState.inventoryScope
      ? h(InventoryScopeSwitch, {
          controls: plan.controlsState,
          top: plan.scopeSwitchTop,
          height: plan.scopeSwitchHeight,
        })
      : null,
  );
}
