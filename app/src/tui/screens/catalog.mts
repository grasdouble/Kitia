'use strict';

import { Box, Text } from 'ink';
import React from 'react';

import { inventoryCatalogLabels, type InventoryCatalogConfiguration } from '../../core/inventory/view.js';
import { pluginClients, type PluginInventory } from '../../core/plugins/model.js';
import { catalogCandidateLabel } from '../../core/resources/catalog-view.js';
import type { CatalogResource } from '../../core/resources/model.js';
import {
  catalogPluginState,
  catalogPluginSummary,
  type CatalogPluginGroup,
} from '../../presentation/catalog-plugins.js';
import { adaptiveColumnWidths } from '../../presentation/table-layout.js';
import { DASHBOARD_THEME, resolveRowColor } from '../colors.js';
import { ActionButtons } from '../components/button/button-layout.mjs';
import type { ControlsProps } from '../components/controls/control-layout-plan.mjs';
import { detailField } from '../components/detail-fields.mjs';
import { ResourceBrowserChrome, resourceBrowserPlan } from '../components/resource-browser.mjs';
import { SelectionDetails, useDashboardDetailPaging } from '../components/selection-details.mjs';
import { categorizedShortcutLines, sectionNavigationHints } from '../components/shortcuts/shortcut-lines.mjs';
import { ShortcutsPanel, shortcutsPanelRows } from '../components/shortcuts/shortcuts-panel.mjs';
import { resourceTableRows, useResourceTableWindow } from '../components/table/resource-table.mjs';
import { Controls } from '../controls.mjs';
import { fitText, tableLine } from '../helpers.mjs';
import { JoinedWorkspace } from '../layouts/joined-workspace.mjs';
import { DashboardHeader } from '../sections/header.mjs';
const h = React.createElement;
export function CatalogScreen({
  candidates,
  visible,
  pluginInventory,
  resources,
  catalogs,
  query,
  filterMode,
  catalogFilter,
  kindFilter,
  licenseFilter,
  selectedIndex,
  versionLabel,
  actionMessage = '',
  showDetails,
  columns,
  rows,
  controls,
  modalActive = false,
  tourStep,
}: {
  candidates: CatalogResource[];
  visible: (CatalogResource | CatalogPluginGroup)[];
  pluginInventory?: PluginInventory | null;
  resources: CatalogResource[];
  catalogs: InventoryCatalogConfiguration[];
  query: string;
  filterMode: boolean;
  catalogFilter: string;
  kindFilter: string;
  licenseFilter: string;
  selectedIndex: number;
  versionLabel: string;
  actionMessage?: string;
  showDetails: boolean;
  columns: number;
  rows: number;
  controls: ControlsProps;
  modalActive?: boolean;
  tourStep?: number | null;
}) {
  const candidateLabels = inventoryCatalogLabels(candidates, catalogs);
  const candidateLabel = (resource: CatalogResource | CatalogPluginGroup) =>
    resource.kind === 'plugin' ? resource.catalog : catalogCandidateLabel(resource, candidateLabels);
  const rowId = (resource: CatalogResource | CatalogPluginGroup) => resource.id;
  const activeIndex = Math.min(selectedIndex, Math.max(0, visible.length - 1));
  const selected = visible[activeIndex];
  const compactShortcuts = rows < 30 || columns < 76;
  const activeAction = controls.actions?.[controls.actionIndex ?? 0];
  const resourceActions = controls.actions?.filter(({ id }) => id !== 'manage-catalogs');
  const shortcutLines = modalActive
    ? []
    : categorizedShortcutLines(
        filterMode
          ? { Filters: ['TYPE to search', 'BACKSPACE edit', 'ENTER apply', 'ESC clear'], Navigation: ['↑↓ navigate'] }
          : {
              Actions: [
                'G manage catalogs',
                ...(selected?.kind === 'plugin'
                  ? [
                      'ENTER install plugin',
                      ...(controls.actions?.some(({ id }) => id === 'plugin-revisions') ? ['V revisions'] : []),
                      ...(controls.actions?.some(({ id }) => id === 'browse-plugin') ? ['P preview/audit'] : []),
                    ]
                  : ['ENTER install', 'V revisions', 'P preview/audit']),
              ],
              Filters: ['F filter', 'C catalog', 'K kind', 'L license'],
              Display: ['? guide', 'D details'],
              Navigation: [...sectionNavigationHints, rows < 30 ? '↑↓ move' : '↑↓ navigate', 'Q quit'],
            },
        rows <= 45 || columns < 94 ? 'packed' : 'inline',
      );
  const browserPlan = resourceBrowserPlan({
    controls: {
      ...controls,
      actions: resourceActions,
      actionIndex: resourceActions?.findIndex(({ id }) => id === activeAction?.id),
      underFilterActionIndex: activeAction?.id === 'manage-catalogs' ? 0 : -1,
    },
    modalActive,
    columns,
    rows,
    warningRows: 0,
    shortcutRows: shortcutsPanelRows(shortcutLines, columns - 2, compactShortcuts),
    showDetails,
    priorityDetailRows: selected?.kind === 'plugin' ? 9 : 0,
  });
  const {
    controlsState,
    workspaceGap,
    workspaceHeight,
    workspaceTop,
    showWorkspaceDetails,
    showShortcuts,
    outerWorkspaceWidth,
    actionRows,
    workspaceLayout,
    listContentWidth,
    detailsContentWidth,
  } = browserPlan;
  const visibleSourceWidth = visible.reduce((width, resource) => Math.max(width, candidateLabel(resource).length), 8);
  const visibleIdWidth = visible.reduce((width, resource) => Math.max(width, rowId(resource).length), 8);
  const compactTable = listContentWidth < 58;
  const ultraCompactTable = listContentWidth < 28;
  const widths = ultraCompactTable
    ? [0, listContentWidth, 0, 0, 0]
    : adaptiveColumnWidths(listContentWidth, [
        { contentWidth: 2, minWidth: compactTable ? 1 : 2, maxWidth: 2, shrinkWeight: 0 },
        {
          contentWidth: Math.max(12, visibleIdWidth),
          minWidth: compactTable ? 4 : 8,
          growWeight: 4,
        },
        { contentWidth: compactTable ? 5 : 11, minWidth: compactTable ? 3 : 5, growWeight: 1 },
        {
          contentWidth: Math.max(8, visibleSourceWidth),
          minWidth: compactTable ? 5 : 8,
          growWeight: 2,
        },
        { contentWidth: compactTable ? 8 : 10, minWidth: compactTable ? 4 : 6, growWeight: 1 },
      ]);
  const tableWindow = useResourceTableWindow(visible, activeIndex, workspaceLayout.listRows);
  const [markerWidth, resourceWidth, kindWidth, catalogWidth, installedWidth] = widths;
  const tableHeader = ultraCompactTable
    ? fitText('RESOURCE', listContentWidth)
    : tableLine([
        ['', markerWidth],
        ['RESOURCE', resourceWidth],
        ['KIND', kindWidth],
        ['CATALOG', catalogWidth],
        ['INSTALLED', installedWidth],
      ]);
  const installedScopesFor = (resource: CatalogResource) =>
    resources
      .filter((entry) => entry.catalog === resource.catalog && entry.kind === resource.kind && entry.id === resource.id)
      .map((entry) => entry.scope);
  const tableRows = resourceTableRows({
    window: tableWindow,
    selectedIndex: activeIndex,
    emptyMessage: 'No matching catalog resources.',
    renderRow: (resource, selectedRow: boolean) => {
      const plugin = resource.kind === 'plugin' ? resource : undefined;
      const scopes = resource.kind === 'plugin' ? [] : installedScopesFor(resource);
      const installed = plugin
        ? catalogPluginSummary(plugin, pluginInventory)
        : scopes.includes('project') && scopes.includes('user')
          ? 'both'
          : scopes[0] || 'no';
      const row = ultraCompactTable
        ? fitText(`${selectedRow ? '› ' : ''}${rowId(resource)}`, listContentWidth)
        : tableLine([
            [selectedRow ? '›' : '', markerWidth],
            [rowId(resource), resourceWidth],
            [resource.kind, kindWidth],
            [candidateLabel(resource), catalogWidth],
            [installed, installedWidth],
          ]);
      return {
        key: plugin ? plugin.key : `${resource.catalog}:${resource.kind}:${resource.id}`,
        color: resolveRowColor(
          resource.kind,
          selectedRow,
          resource.kind !== 'plugin' && resource.license_status === 'Proprietary'
            ? DASHBOARD_THEME.semantic.inventoryStatus.attention
            : undefined,
        ),
        text: row,
      };
    },
  });
  const selectedPlugin = selected?.kind === 'plugin' ? selected : undefined;
  const standalone = selected?.kind === 'plugin' ? undefined : selected;
  const installedScopes = standalone ? installedScopesFor(standalone) : [];
  const installedIn =
    installedScopes.includes('project') && installedScopes.includes('user') ? 'both' : installedScopes[0] || 'none';
  const description = selected?.description || 'No description available.';
  const source = selectedPlugin
    ? `${selectedPlugin.repository}${selectedPlugin.sourcePath ? `/${selectedPlugin.sourcePath}` : ''}@${selectedPlugin.ref}`
    : standalone?.source_repository
      ? `${standalone.source_repository}/${standalone.source_path || 'unknown'}@${standalone.source_ref || 'unknown'}`
      : undefined;
  const metadata = selectedPlugin
    ? selectedPlugin.targets.flatMap((target, index) =>
        detailField(
          `catalog-entry-client-${index}`,
          pluginClients[target.client],
          catalogPluginState(target, pluginInventory).text,
          detailsContentWidth,
          Infinity,
        ),
      )
    : [
        ...detailField(
          'catalog-entry-license',
          'LICENSE',
          standalone?.license_status || 'not declared',
          detailsContentWidth,
          Infinity,
        ),
        h(Text, { key: 'catalog-entry-installed-gap' }, ' '),
        ...detailField('catalog-entry-installed', 'INSTALLED IN', installedIn, detailsContentWidth, Infinity),
      ];
  const entryContent = selected
    ? SelectionDetails({
        kind: selected.kind,
        id: selected.id,
        description,
        width: detailsContentWidth,
        kindColor: resolveRowColor(
          selected.kind,
          false,
          standalone?.license_status === 'Proprietary' ? DASHBOARD_THEME.semantic.inventoryStatus.attention : undefined,
        ),
        leadingMetadata: selectedPlugin
          ? metadata
          : (columns < 94 || rows < 50) && source
            ? [
                h(Text, { key: 'catalog-entry-leading-source-gap' }, ' '),
                ...detailField('catalog-entry-leading-source', 'PINNED SOURCE', source, detailsContentWidth, Infinity),
              ]
            : [],
        metadata: [
          ...detailField('catalog-entry-catalog', 'CATALOG', candidateLabel(selected), detailsContentWidth, Infinity),
          h(Text, { key: 'catalog-entry-metadata-gap' }, ' '),
          ...(selectedPlugin ? [] : metadata),
          ...((selectedPlugin || (columns >= 94 && rows >= 50)) && source
            ? [
                h(Text, { key: 'catalog-entry-source-gap' }, ' '),
                ...detailField('catalog-entry-source', 'PINNED SOURCE', source, detailsContentWidth, Infinity),
              ]
            : []),
          ...(!modalActive && actionMessage
            ? [
                h(Text, { key: 'catalog-entry-action-gap' }, ' '),
                ...detailField('catalog-entry-action', 'MESSAGE', actionMessage, detailsContentWidth, Infinity),
              ]
            : []),
        ],
      })
    : [
        h(
          Text,
          {
            key: 'catalog-entry-empty',
            color: DASHBOARD_THEME.semantic.accents.muted,
          },
          'No matching catalog resources.',
        ),
      ];
  const detailPaging = useDashboardDetailPaging({
    lines: entryContent,
    viewport: workspaceLayout.detailsContentRows,
    enabled: showDetails && !modalActive,
    filterMode,
    focus: controls.focus,
    menuFilter: controls.menuFilter,
    resetKey: [
      selected?.id,
      selected?.kind,
      selectedPlugin?.key,
      query,
      catalogFilter,
      kindFilter,
      licenseFilter,
      columns,
      rows,
      showDetails,
    ],
  });
  const actionButtons = actionRows ? ActionButtons({ controls: controlsState, width: detailsContentWidth }) : null;
  const firstResourceRow = workspaceTop + workspaceLayout.firstResourceRowOffset;
  React.useLayoutEffect(() => {
    const mouse = controls.mouse;
    if (!mouse || modalActive || !workspaceHeight) return;
    mouse.replace(
      'browse-rows',
      tableWindow.items.map((_, index) => ({
        left: 3,
        right: workspaceLayout.listWidth + 2,
        top: firstResourceRow + index,
        bottom: firstResourceRow + index,
        target: { type: 'row', screen: 'browse', index: tableWindow.first + index },
      })),
    );
    return () => mouse.replace('browse-rows', []);
  });
  return h(
    Box,
    { width: columns, height: rows, flexDirection: 'column', paddingX: 1, position: 'relative' },
    h(DashboardHeader, { versionLabel, columns }),
    h(ResourceBrowserChrome, { plan: browserPlan, resources, columns }),
    workspaceHeight
      ? h(
          Box,
          { width: columns - 2, marginTop: workspaceGap },
          h(JoinedWorkspace, {
            width: outerWorkspaceWidth,
            height: workspaceHeight,
            layout: workspaceLayout,
            showDetails: showWorkspaceDetails,
            listTitle: 'CATALOG RESOURCES',
            listMeta: `${visible.length} results`,
            listHeader: tableHeader,
            listRows: tableRows,
            detailsTitle: 'SELECTION DETAILS',
            details: detailPaging.visibleLines,
            detailsFooter: actionButtons,
            detailsHint: detailPaging.canPage ? 'PgUp/PgDn' : undefined,
            scroll:
              controls.mouse && !modalActive && !controls.menuFilter
                ? { mouse: controls.mouse, top: workspaceTop, list: controls.scrollList, details: detailPaging.scroll }
                : undefined,
            color:
              tourStep === 1
                ? DASHBOARD_THEME.semantic.inventoryStatus.attention
                : DASHBOARD_THEME.semantic.accents.detailPanel,
          }),
        )
      : null,
    showShortcuts ? h(ShortcutsPanel, { lines: shortcutLines, width: columns - 2, compact: compactShortcuts }) : null,
    controls.menuFilter ? h(Controls, { ...browserPlan.filterProps, menuOverlayOnly: true }) : null,
  );
}
