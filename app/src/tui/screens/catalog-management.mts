'use strict';

import { Box, Text } from 'ink';
import React from 'react';

import type { CatalogResource } from '../../core/resources/model.js';
import type { CatalogPluginGroup } from '../../presentation/catalog-plugins.js';
import type { CatalogFreshnessStatus } from '../catalog-freshness.mjs';
import { DASHBOARD_THEME } from '../colors.js';
import { ActionButtons } from '../components/button/button-layout.mjs';
import {
  dashboardActionButtonRows,
  dashboardControlsLayout,
  type ControlsProps,
} from '../components/controls/control-layout-plan.mjs';
import { InventorySummaryCards } from '../components/inventory-summary-cards.mjs';
import { Panel } from '../components/panel.mjs';
import {
  categorizedShortcutLines,
  sectionNavigationHints,
  wrappedShortcutLines,
} from '../components/shortcuts/shortcut-lines.mjs';
import { ShortcutsPanel, shortcutsPanelRows } from '../components/shortcuts/shortcuts-panel.mjs';
import { useResourceTableWindow } from '../components/table/resource-table.mjs';
import { Controls } from '../controls.mjs';
import { fitText } from '../helpers.mjs';
import { compactSleepingCat, loadingModal, ModalOverlay } from '../modals.mjs';
import { DASHBOARD_HEADER_ROWS } from '../sections/header.mjs';
import { DashboardHeader } from '../sections/header.mjs';

const h = React.createElement;
const catalogCardActionIds = new Set<string>(['edit-catalog', 'refresh-catalog', 'remove-catalog']);
export function CatalogManagementScreen({
  catalogs,
  catalogResources,
  catalogPluginGroups,
  installedResources,
  selectedIndex,
  freshness,
  loadingMessage,
  loadingFrame = 0,
  canAdd,
  canRemove,
  canEdit,
  canRefresh,
  canTransfer,
  versionLabel,
  showDetails,
  columns,
  rows,
  controls,
  modalActive = false,
  tourStep,
}: {
  catalogs: Array<{ name: string; repository: string }>;
  catalogResources: CatalogResource[];
  catalogPluginGroups: CatalogPluginGroup[];
  installedResources: CatalogResource[];
  selectedIndex: number;
  freshness: Record<string, CatalogFreshnessStatus>;
  loadingMessage?: string;
  loadingFrame?: number;
  canAdd: boolean;
  canRemove: boolean;
  canEdit: boolean;
  canRefresh: boolean;
  canTransfer: boolean;
  versionLabel: string;
  showDetails: boolean;
  columns: number;
  rows: number;
  controls: ControlsProps;
  modalActive?: boolean;
  tourStep?: number | null;
}) {
  const tabControls: ControlsProps = {
    ...controls,
    part: 'tabs',
    modalActive,
    actions: [],
    actionsInToolbar: false,
  };
  const controlsLayout = dashboardControlsLayout(tabControls);
  const activeIndex = Math.min(selectedIndex, Math.max(0, catalogs.length - 1));
  const selected = catalogs[activeIndex];
  const contentWidth = Math.max(1, columns - 4);
  const freshnessLabels: Record<CatalogFreshnessStatus, string> = {
    checking: 'CHECKING',
    current: 'UP TO DATE',
    outdated: 'OUTDATED',
    unknown: 'UNKNOWN',
  };
  const freshnessColors = DASHBOARD_THEME.semantic.catalogFreshness;
  const freshnessOf = (name: string) => freshness[name] || 'unknown';
  const catalogCounts = (name: string) => ({
    resources:
      catalogResources.reduce((total, resource) => total + Number(resource.catalog === name), 0) +
      catalogPluginGroups.reduce((total, group) => total + Number(group.catalog === name), 0),
    installed: installedResources.filter((resource) => resource.managed !== false && resource.catalog === name).length,
  });
  const detailsContent = selected
    ? [
        h(
          Text,
          { key: 'catalog-freshness', color: freshnessColors[freshnessOf(selected.name)] },
          fitText(`FRESHNESS ${freshnessLabels[freshnessOf(selected.name)]}`, contentWidth),
        ),
        ...(rows >= 30
          ? [
              h(
                Text,
                { key: 'catalog-refresh', color: DASHBOARD_THEME.semantic.accents.muted },
                fitText('Refresh updates metadata only; installed content stays unchanged.', contentWidth),
              ),
            ]
          : []),
      ]
    : [];

  const makeActionControls = (group: string, ids: string[]): ControlsProps => {
    const actions = (controls.actions || []).filter(({ id }) => ids.includes(id));
    const focusedId = controls.actions?.[controls.actionIndex || 0]?.id;
    const mouse = controls.mouse
      ? ({
          replace: (owner: string, regions: Parameters<NonNullable<ControlsProps['mouse']>['replace']>[1]) =>
            controls.mouse?.replace(`catalog-${group}-${owner}`, regions),
        } as unknown as ControlsProps['mouse'])
      : undefined;
    return {
      ...controls,
      actions,
      actionsInToolbar: false,
      actionIndex: actions.findIndex(({ id }) => id === focusedId),
      mouse,
      selectedSurface: group === 'card',
    };
  };
  const headingActions = makeActionControls('heading', [
    'add-catalog',
    'presets',
    'refresh-all-catalogs',
    'import-catalogs',
    'export-catalogs',
  ]);
  const cardActions = makeActionControls('card', ['edit-catalog', 'refresh-catalog', 'remove-catalog']);
  const headingActionRows = dashboardActionButtonRows(headingActions, contentWidth);
  const cardActionRows = dashboardActionButtonRows(cardActions, contentWidth);
  let shortcutLines =
    modalActive && !loadingMessage
      ? []
      : categorizedShortcutLines(
          {
            Actions: [
              ...(canAdd ? ['A add', 'P presets'] : []),
              ...(canEdit && selected ? ['E edit'] : []),
              ...(canRefresh && selected ? ['R refresh', 'Shift+R refresh all'] : []),
              ...(canRemove && selected ? ['Delete remove'] : []),
              ...(canTransfer ? ['Shift+I import', 'X export'] : []),
            ],
            Display: ['? guide', 'D details'],
            Navigation: [...sectionNavigationHints, '↑↓ navigate', 'Q quit'],
          },
          rows <= 40 || columns < 94 ? 'packed' : 'inline',
        );
  const chromeRows = DASHBOARD_HEADER_ROWS + controlsLayout.height;
  const rowsBelowTabs = rows - chromeRows;
  let shortcutRows = shortcutsPanelRows(shortcutLines, columns - 2);
  const compactShortcuts = Boolean(loadingMessage) && shortcutRows > rowsBelowTabs - 3;
  if (compactShortcuts) {
    // Reserve room for the framed loader and the compact shortcut header and borders.
    shortcutLines = wrappedShortcutLines(shortcutLines, columns - 2).slice(0, Math.max(0, rowsBelowTabs - 6));
    shortcutRows = shortcutsPanelRows(shortcutLines, columns - 2, true);
  }
  const loadingRows = rowsBelowTabs - shortcutRows;
  const ultraCompactSummary = rows < 40;
  const compactSummary = columns < 80 || rows < 50;
  const summaryRows = ultraCompactSummary ? 1 : compactSummary ? 4 : 5;
  const cardBaseRows = 5;
  const selectedExtraRows = selected ? (showDetails ? detailsContent.length : 0) + cardActionRows : 0;
  const fixedRows = chromeRows + summaryRows + headingActionRows + shortcutRows + 2;
  const showWorkspace = !loadingMessage || rows >= fixedRows + (selected ? cardBaseRows + selectedExtraRows + 1 : 1);
  const availableCardRows = Math.max(cardBaseRows + 1, rows - fixedRows - selectedExtraRows);
  const viewport = Math.max(1, Math.floor(availableCardRows / (cardBaseRows + 1)));
  const { first, items: page } = useResourceTableWindow(catalogs, activeIndex, viewport);
  const rowRegions: NonNullable<Parameters<NonNullable<ControlsProps['mouse']>['replace']>[1]> = [];
  let cardTop = DASHBOARD_HEADER_ROWS + controlsLayout.height + summaryRows + 2 + headingActionRows + 1;
  const cardNodes = (showWorkspace ? page : []).map((catalog, index) => {
    const absoluteIndex = first + index;
    const isSelected = absoluteIndex === activeIndex;
    const counts = catalogCounts(catalog.name);
    const status = freshnessOf(catalog.name);
    const cardHeight = cardBaseRows + (isSelected ? (showDetails ? detailsContent.length : 0) + cardActionRows : 0);
    rowRegions.push({
      left: 1,
      right: columns - 2,
      top: cardTop,
      bottom: cardTop + cardHeight - 1,
      target: { type: 'row', screen: 'catalogs', index: absoluteIndex },
    });
    const selectedColor = DASHBOARD_THEME.semantic.selectedForeground;
    const selectedBackground = DASHBOARD_THEME.semantic.selected;
    const selectedDetails =
      isSelected && showDetails
        ? detailsContent.map((line) =>
            React.isValidElement(line)
              ? React.cloneElement(line as React.ReactElement<{ color?: string; backgroundColor?: string }>, {
                  color: selectedColor,
                  backgroundColor: selectedBackground,
                })
              : line,
          )
        : [];
    const card = h(
      Panel,
      {
        key: catalog.name,
        title: fitText(catalog.name, contentWidth),
        width: columns - 2,
        color: isSelected
          ? selectedColor
          : tourStep === 2
            ? DASHBOARD_THEME.semantic.inventoryStatus.attention
            : DASHBOARD_THEME.semantic.accents.muted,
        backgroundColor: isSelected ? selectedBackground : undefined,
        marginTop: 1,
      },
      h(
        Text,
        {
          key: `${catalog.name}-repository`,
          color: isSelected ? selectedColor : DASHBOARD_THEME.semantic.accents.muted,
          backgroundColor: isSelected ? selectedBackground : undefined,
          bold: isSelected,
        },
        fitText(`REPOSITORY ${catalog.repository}`, contentWidth),
      ),
      h(
        Text,
        {
          key: `${catalog.name}-counts`,
          color: isSelected ? selectedColor : freshnessColors[status],
          backgroundColor: isSelected ? selectedBackground : undefined,
          bold: isSelected,
        },
        fitText(
          status === 'checking'
            ? `${compactSleepingCat(loadingFrame)}  CHECKING · RESOURCES ${counts.resources} · INSTALLED ${counts.installed}`
            : `RESOURCES ${counts.resources} · INSTALLED ${counts.installed} · ${freshnessLabels[status]}`,
          contentWidth,
        ),
      ),
      ...selectedDetails,
      ...(isSelected ? [ActionButtons({ controls: cardActions, width: contentWidth })] : []),
    );
    cardTop += cardHeight + 1;
    return card;
  });
  React.useLayoutEffect(() => {
    const mouse = controls.mouse;
    if (!mouse) return;
    if (modalActive) {
      mouse.replace('catalog-rows', []);
      return;
    }
    const firstCardRegion = rowRegions[0];
    const lastCardRegion = rowRegions.at(-1);
    if (controls.scrollList && firstCardRegion && lastCardRegion) {
      mouse.setScrollRegions([
        {
          left: firstCardRegion.left,
          right: firstCardRegion.right,
          top: firstCardRegion.top,
          bottom: Math.min(rows, lastCardRegion.bottom),
          move: controls.scrollList,
        },
      ]);
    }
    const actionRanges = mouse
      .getRegions()
      .filter(({ target }) => target.type === 'action' && catalogCardActionIds.has(target.action))
      .map(({ top, bottom }) => ({ top, bottom }))
      .sort((left, right) => left.top - right.top || left.bottom - right.bottom)
      .filter(
        (range, index, sorted) =>
          index === 0 || range.top !== sorted[index - 1].top || range.bottom !== sorted[index - 1].bottom,
      );
    const selectableRegions: typeof rowRegions = [];
    for (const region of rowRegions) {
      let available = [{ top: region.top, bottom: region.bottom }];
      for (const actionRange of actionRanges) {
        available = available.flatMap(({ top, bottom }) => {
          if (actionRange.bottom < top || actionRange.top > bottom) return [{ top, bottom }];
          return [
            ...(actionRange.top > top ? [{ top, bottom: actionRange.top - 1 }] : []),
            ...(actionRange.bottom < bottom ? [{ top: actionRange.bottom + 1, bottom }] : []),
          ];
        });
      }
      selectableRegions.push(...available.map((range) => ({ ...region, ...range })));
    }
    mouse.replace('catalog-rows', selectableRegions);
    return () => {
      mouse.replace('catalog-rows', []);
      mouse.setScrollRegions([]);
    };
  });
  const heading = h(
    Box,
    { flexDirection: 'column', width: columns - 2, marginTop: 1 },
    h(
      Box,
      { flexDirection: 'row', justifyContent: 'space-between' },
      h(Text, { bold: true, color: DASHBOARD_THEME.semantic.accents.primary }, `CONNECTED CATALOGS ${catalogs.length}`),
      h(
        Text,
        { color: DASHBOARD_THEME.semantic.accents.muted },
        catalogs.length ? '' : 'Connect a source to browse resources',
      ),
    ),
    ActionButtons({ controls: headingActions, width: contentWidth }),
  );
  const empty = catalogs.length ? null : h(Text, { dimColor: true }, 'No user catalogs connected.');
  return h(
    Box,
    {
      width: columns,
      height: rows,
      flexDirection: 'column',
      paddingX: 1,
      position: 'relative',
      flexShrink: 0,
    },
    h(DashboardHeader, { versionLabel, columns }),
    h(Controls, tabControls),
    showWorkspace
      ? h(
          React.Fragment,
          null,
          h(InventorySummaryCards, {
            resources: installedResources,
            width: columns - 2,
            compact: compactSummary,
            ultraCompact: ultraCompactSummary,
            marginTop: ultraCompactSummary ? 0 : 1,
          }),
          heading,
          cardNodes.length ? cardNodes : empty,
        )
      : null,
    shortcutRows ? h(Box, { flexGrow: 1 }) : null,
    shortcutRows ? h(ShortcutsPanel, { lines: shortcutLines, width: columns - 2, compact: compactShortcuts }) : null,
    loadingMessage && loadingRows > 0
      ? h(
          Box,
          { position: 'absolute', top: chromeRows, left: 0, width: columns, height: loadingRows },
          h(ModalOverlay, {
            modal: loadingModal({ message: loadingMessage, frame: loadingFrame, columns, maxRows: loadingRows }),
            columns,
            rows: loadingRows,
            tabStripBottom: 0,
          }),
        )
      : null,
  );
}
