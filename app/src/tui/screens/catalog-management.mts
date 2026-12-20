'use strict';

import { Box, measureElement, Text } from 'ink';
import type { DOMElement } from 'ink';
import React, { useRef } from 'react';

import type { CatalogResource } from '../../core/resources/model.js';
import type { CatalogPluginGroup } from '../../presentation/catalog-plugins.js';
import { adaptiveColumnWidths } from '../../presentation/table-layout.js';
import type { CatalogFreshnessStatus } from '../catalog-freshness.mjs';
import { DASHBOARD_THEME } from '../colors.js';
import { ActionButtons } from '../components/button/button-layout.mjs';
import {
  dashboardActionButtonRows,
  dashboardControlsLayout,
  type ControlsProps,
} from '../components/controls/control-layout-plan.mjs';
import { detailField } from '../components/detail-fields.mjs';
import { InventorySummaryCards } from '../components/inventory-summary-cards.mjs';
import { resourceBrowserChromePlan } from '../components/resource-browser.mjs';
import { SelectionDetails, useDashboardDetailPaging } from '../components/selection-details.mjs';
import { categorizedShortcutLines, sectionNavigationHints } from '../components/shortcuts/shortcut-lines.mjs';
import { ShortcutsPanel, shortcutsPanelRows } from '../components/shortcuts/shortcuts-panel.mjs';
import { resourceTableRows, useResourceTableWindow } from '../components/table/resource-table.mjs';
import { Controls } from '../controls.mjs';
import { fitText, tableLine } from '../helpers.mjs';
import { JoinedWorkspace, joinedWorkspaceLayout } from '../layouts/joined-workspace.mjs';
import { compactSleepingCat, loadingModal, ModalOverlay } from '../modals.mjs';
import { DASHBOARD_HEADER_ROWS } from '../sections/header.mjs';
import { DashboardHeader } from '../sections/header.mjs';

const h = React.createElement;
export function CatalogManagementScreen({
  catalogs,
  catalogSourceIndexes,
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
  catalogSourceIndexes: number[];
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
    showInventorySummary: true,
    part: 'tabs',
    modalActive,
    actions: [],
    actionsInToolbar: false,
  };
  const controlsLayout = dashboardControlsLayout(tabControls);
  const summaryPlan = resourceBrowserChromePlan(tabControls, columns, rows);
  const filterControls: ControlsProps = {
    ...summaryPlan.filterProps,
    modalActive,
    actions: [],
    actionsInToolbar: false,
  };
  const filterLayout = dashboardControlsLayout(filterControls);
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
  const selectedCounts = selected ? catalogCounts(selected.name) : undefined;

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
      selectedSurface: false,
    };
  };
  const compactActions = rows < 30;
  const headingActions = {
    ...makeActionControls('heading', [
      'back-to-catalog',
      'add-catalog',
      'presets',
      'refresh-all-catalogs',
      'import-catalogs',
      'export-catalogs',
    ]),
    compactActions,
    hideActionHeading: true,
  };
  const cardActions = {
    ...makeActionControls('card', ['edit-catalog', 'refresh-catalog', 'remove-catalog']),
    compactActions,
    hideActionHeading: true,
  };
  const headingActionRows = dashboardActionButtonRows(headingActions, contentWidth);
  const cardActionRows = dashboardActionButtonRows(cardActions, contentWidth);
  const shortcutLines = categorizedShortcutLines(
    {
      Actions: [
        ...(canAdd ? ['A add', 'P presets'] : []),
        ...(canEdit && selected ? ['E edit'] : []),
        ...(canRefresh && selected ? ['R refresh', 'Shift+R refresh all'] : []),
        ...(canRemove && selected ? ['Delete remove'] : []),
        ...(canTransfer ? ['Shift+I import', 'X export'] : []),
      ],
      Filters: ['F filter', 'Tab focus controls'],
      Display: ['? guide', 'D details'],
      Navigation: [...sectionNavigationHints, '↑↓ navigate', 'Esc back', 'Q quit'],
    },
    rows <= 40 || columns < 94 ? 'packed' : 'inline',
  );
  const chromeRows = DASHBOARD_HEADER_ROWS + controlsLayout.height + summaryPlan.summaryRows + filterLayout.height;
  let shortcutRows = shortcutsPanelRows(shortcutLines, columns - 2);
  const workspaceGap = rows < 30 || columns < 76 ? 0 : 1;
  let showShortcuts = shortcutRows > 0;
  const workspaceHeight = () =>
    Math.max(
      0,
      rows -
        chromeRows -
        headingActionRows -
        (showShortcuts ? shortcutRows : 0) -
        workspaceGap -
        (selected && !showDetails ? cardActionRows : 0) -
        2,
    );
  if (workspaceHeight() < 4 && showShortcuts) showShortcuts = false;
  const availableWorkspaceHeight = Math.max(4, workspaceHeight());
  const stackedWorkspace = columns < 94;
  const outerWorkspaceWidth = columns - 2;
  const showWorkspaceDetails = Boolean(showDetails && selected);
  const initialWorkspaceHeight = availableWorkspaceHeight;
  let workspaceLayout = joinedWorkspaceLayout(
    outerWorkspaceWidth,
    initialWorkspaceHeight,
    stackedWorkspace,
    showWorkspaceDetails,
    showWorkspaceDetails ? cardActionRows : 0,
  );
  const detailsContentWidth = Math.max(
    1,
    (workspaceLayout.detailsWidth || workspaceLayout.innerWidth) - Number(showWorkspaceDetails),
  );
  const detailsContent = selected
    ? SelectionDetails({
        kind: 'catalog',
        id: selected.name,
        description: '',
        width: detailsContentWidth,
        kindColor: DASHBOARD_THEME.semantic.accents.detailPanel,
        metadata: [
          ...detailField('catalog-repository', 'REPOSITORY', selected.repository, detailsContentWidth, Infinity),
          h(Text, { key: 'catalog-freshness-gap' }, ' '),
          ...detailField(
            'catalog-freshness',
            'FRESHNESS',
            freshnessLabels[freshnessOf(selected.name)],
            detailsContentWidth,
            Infinity,
            freshnessColors[freshnessOf(selected.name)],
          ),
          h(Text, { key: 'catalog-resources-gap' }, ' '),
          ...detailField(
            'catalog-resources',
            'RESOURCES',
            String(selectedCounts?.resources ?? 0),
            detailsContentWidth,
            Infinity,
          ),
          h(Text, { key: 'catalog-installed-gap' }, ' '),
          ...detailField(
            'catalog-installed',
            'INSTALLED',
            String(selectedCounts?.installed ?? 0),
            detailsContentWidth,
            Infinity,
          ),
        ],
      })
    : [];
  const detailActionRows =
    showWorkspaceDetails && rows >= 30 ? dashboardActionButtonRows(cardActions, detailsContentWidth) : 0;
  workspaceLayout = joinedWorkspaceLayout(
    outerWorkspaceWidth,
    initialWorkspaceHeight,
    stackedWorkspace,
    showWorkspaceDetails,
    detailActionRows,
  );
  const detailPaging = useDashboardDetailPaging({
    lines: detailsContent,
    viewport: workspaceLayout.detailsContentRows,
    enabled: showWorkspaceDetails && !modalActive,
    filterMode: false,
    focus: 'list',
    menuFilter: controls.menuFilter,
    resetKey: [
      selected?.name,
      selected ? freshnessOf(selected.name) : undefined,
      selectedCounts?.resources,
      selectedCounts?.installed,
      columns,
      rows,
      showWorkspaceDetails,
    ],
  });
  const workspaceTop = chromeRows + headingActionRows + workspaceGap + 1;
  const tableWidth = Math.max(1, workspaceLayout.listWidth);
  const compactTable = tableWidth < 58;
  const ultraCompactTable = tableWidth < 30;
  const widths = ultraCompactTable
    ? [0, tableWidth, 0, 0, 0]
    : adaptiveColumnWidths(tableWidth, [
        { contentWidth: 2, minWidth: compactTable ? 1 : 2, maxWidth: 2, shrinkWeight: 0 },
        { contentWidth: compactTable ? 8 : 18, minWidth: compactTable ? 5 : 10, growWeight: 1 },
        { contentWidth: 9, minWidth: compactTable ? 5 : 7, growWeight: 1 },
        { contentWidth: 9, minWidth: compactTable ? 5 : 7, growWeight: 1 },
        { contentWidth: 10, minWidth: compactTable ? 5 : 7, growWeight: 1 },
      ]);
  const [markerWidth, nameWidth, resourcesWidth, installedWidth, statusWidth] = widths;
  const tableHeader = ultraCompactTable
    ? fitText('CATALOG', tableWidth)
    : tableLine([
        ['', markerWidth],
        ['CATALOG', nameWidth],
        ['RESOURCES', resourcesWidth],
        ['INSTALLED', installedWidth],
        ['STATUS', statusWidth],
      ]);
  const loadingTop = Math.min(chromeRows, Math.max(0, rows - 3));
  const loadingRows = rows - loadingTop - (showShortcuts ? shortcutRows : 0);
  const { first, items: page } = useResourceTableWindow(catalogs, activeIndex, workspaceLayout.listRows);
  const catalogListRef = useRef<DOMElement>(null);
  const catalogRows = resourceTableRows({
    window: { first, items: page },
    selectedIndex: activeIndex,
    emptyMessage: 'No user catalogs connected. Connect a source to browse resources.',
    renderRow: (catalog, isSelected, absoluteIndex) => {
      const counts = catalogCounts(catalog.name);
      const status = freshnessOf(catalog.name);
      const text = ultraCompactTable
        ? fitText(`${isSelected ? '› ' : ''}${catalog.name}`, tableWidth)
        : tableLine([
            [isSelected ? '›' : '', markerWidth],
            [catalog.name, nameWidth],
            [String(counts.resources), resourcesWidth],
            [String(counts.installed), installedWidth],
            [status === 'checking' ? compactSleepingCat(loadingFrame) : freshnessLabels[status], statusWidth],
          ]);
      return {
        key: catalog.name,
        color: isSelected
          ? DASHBOARD_THEME.semantic.selectedForeground
          : tourStep === 2
            ? DASHBOARD_THEME.semantic.inventoryStatus.attention
            : freshnessColors[status],
        text,
      };
    },
  });
  const selectedDetails = showWorkspaceDetails ? detailPaging.visibleLines : [];
  const selectedActions = selected
    ? ActionButtons({
        controls: cardActions,
        width: showWorkspaceDetails ? detailsContentWidth : contentWidth,
      })
    : null;
  React.useLayoutEffect(() => {
    const mouse = controls.mouse;
    if (!mouse || modalActive) {
      mouse?.replace('catalog-rows', []);
      return;
    }
    const listNode = catalogListRef.current;
    const listBounds = listNode ? measureElement(listNode) : undefined;
    const selectableRegions =
      listBounds && catalogs.length
        ? page.map((_, index) => ({
            left: listBounds.x + 1,
            right: Math.min(columns, listBounds.x + listBounds.clientWidth),
            top: listBounds.y + index + (showWorkspaceDetails ? 4 : 2),
            bottom: listBounds.y + index + (showWorkspaceDetails ? 4 : 2),
            target: {
              type: 'row' as const,
              screen: 'catalogs' as const,
              index: catalogSourceIndexes[first + index] ?? first + index,
            },
          }))
        : [];
    mouse.replace('catalog-rows', selectableRegions);
    return () => {
      mouse.replace('catalog-rows', []);
      mouse.setScrollRegions([]);
    };
  });
  const heading = h(
    Box,
    { flexDirection: 'column', width: columns - 2, flexShrink: 0 },
    ActionButtons({ controls: headingActions, width: contentWidth }),
  );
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
    summaryPlan.summaryRows
      ? h(InventorySummaryCards, {
          resources: installedResources,
          width: columns - 2,
          compact: summaryPlan.compactSummary,
          ultraCompact: summaryPlan.ultraCompactSummary,
          marginTop: summaryPlan.ultraCompactSummary ? 0 : 1,
        })
      : null,
    h(Controls, filterControls),
    heading,

    availableWorkspaceHeight > 0
      ? h(
          Box,
          { width: columns - 2, marginTop: workspaceGap },
          h(JoinedWorkspace, {
            width: outerWorkspaceWidth,
            height: availableWorkspaceHeight,
            layout: workspaceLayout,
            showDetails: showWorkspaceDetails,
            listTitle: `CONNECTED CATALOGS ${catalogs.length}`,
            listMeta: '',
            listHeader: tableHeader,
            listRows: catalogRows,
            listRef: catalogListRef,
            detailsTitle: 'DETAILS',
            details: selectedDetails,
            detailsFooter: showWorkspaceDetails && rows >= 30 ? selectedActions : undefined,
            detailsHint: detailPaging.showPageHint ? 'PgUp/PgDn' : undefined,
            scroll:
              controls.mouse && controls.scrollList && !modalActive
                ? {
                    mouse: controls.mouse,
                    top: workspaceTop,
                    list: controls.scrollList,
                    details: detailPaging.scroll,
                  }
                : undefined,
            color: DASHBOARD_THEME.semantic.accents.detailPanel,
          }),
        )
      : null,
    !showWorkspaceDetails && selected ? selectedActions : null,
    showShortcuts ? h(Box, { flexGrow: 1 }) : null,
    showShortcuts ? h(ShortcutsPanel, { lines: shortcutLines, width: columns - 2 }) : null,
    loadingMessage && loadingRows > 0
      ? h(
          Box,
          { position: 'absolute', top: loadingTop, left: 0, width: columns, height: loadingRows },
          h(ModalOverlay, {
            modal: loadingModal({ message: loadingMessage, frame: loadingFrame, columns, maxRows: loadingRows }),
            columns,
            rows: loadingRows,
            backgroundRows: 0,
          }),
        )
      : null,
  );
}
