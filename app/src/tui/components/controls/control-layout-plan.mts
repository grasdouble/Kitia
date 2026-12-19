'use strict';

import type { InstallationScope } from '../../../core/installations/model.js';
import {
  dashboardSections,
  type DashboardControlFocus,
  type DashboardFilter,
  type DashboardMouseRegion,
  type DashboardMouseRegions,
  type DashboardSection,
} from '../../input-transport.mjs';
import { DASHBOARD_HEADER_ROWS } from '../../sections/header.mjs';

export interface DashboardControlButton {
  id: string;
  label: string;
  disabled?: boolean;
}

export interface DashboardControlFilter {
  id: DashboardFilter;
  value: string;
  options: string[];
}

export type DashboardControlPart = 'all' | 'tabs' | 'filters';
export type DashboardControlLayoutMode = 'stacked' | 'toolbar';

export interface ControlsProps {
  columns: number;
  rows?: number;
  section: DashboardSection;
  sectionCounts?: Partial<Record<DashboardSection, number>>;
  inventoryScope?: InstallationScope;
  focus: DashboardControlFocus;
  query: string;
  searchActive: boolean;
  showSearch?: boolean;
  filters?: DashboardControlFilter[];
  sort?: string;
  actionsUnderFilters?: DashboardControlButton[];
  filterActionsCompact?: boolean;
  underFilterActionIndex?: number;
  menuFilter?: DashboardFilter | null;
  menuOptions?: string[];
  menuIndex?: number;
  menuOverlayOnly?: boolean;
  modalActive?: boolean;
  /** Keep action pairs together when they fit, without mixing adjacent groups on narrow panels. */
  actionPairs?: boolean;
  /** Omit the heading row when contextual buttons directly follow selection details. */
  hideActionHeading?: boolean;
  /** Use single-line actions when the details pane cannot fit the boxed layout. */
  compactActions?: boolean;
  actions?: DashboardControlButton[];
  actionsInToolbar?: boolean;
  actionIndex?: number;
  mouse?: DashboardMouseRegions;
  scrollList?: (direction: -1 | 1) => void;
  part?: DashboardControlPart;
  /** Arrange search and filter controls on one row when they fit. */
  layout?: DashboardControlLayoutMode;
  /** Additional rows after the physical brand header, used for mouse hit testing. */
  rowOffset?: number;
  /** Use readable selected-card colors for contextual actions inside a selected surface. */
  selectedSurface?: boolean;
}

export interface ControlItem {
  id: string;
  label: string;
  target: DashboardMouseRegion['target'];
  text?: string;
}

export type LayoutItem = ControlItem & { text: string; width: number; disabled?: boolean };
export type ControlLineKind = 'tab-top' | 'tabs' | 'tab-underline' | 'labels' | 'fields' | 'actions';
export interface ControlMenu {
  left: number;
  top: number;
  width: number;
  first: number;
  count: number;
  selectedValue: string;
  allLabel: string;
}

export interface ControlLine {
  row: number;
  items: LayoutItem[];
  kind: ControlLineKind;
}

export interface ControlsLayout {
  width: number;
  height: number;
  compactFields: boolean;
  lines: ControlLine[];
  menu?: ControlMenu;
}

function splitControlLines(
  items: LayoutItem[],
  maxWidth: number,
  row: number,
  kind: ControlLineKind,
  stride = 1,
  gap = 1,
) {
  const lines: ControlLine[] = [];
  let lineItems: LayoutItem[] = [];
  let used = 0;
  const width = Math.max(1, maxWidth);
  for (const item of items) {
    const itemWidth = Math.max(1, Math.min(width, item.width));
    if (lineItems.length && used + gap + itemWidth > width) {
      lines.push({ row: row + lines.length * stride, kind, items: lineItems });
      lineItems = [];
      used = 0;
    }
    lineItems.push({ ...item, width: itemWidth });
    used += (lineItems.length > 1 ? gap : 0) + itemWidth;
  }
  if (lineItems.length) lines.push({ row: row + lines.length * stride, kind, items: lineItems });
  return lines;
}

export function sectionTabMetrics(width: number) {
  const compact = width < 62;
  return { inset: compact ? 0 : 1, itemPadding: compact ? 0 : 1, gap: compact ? 1 : 2 };
}

const filterLabels: Record<DashboardFilter, string> = {
  kind: 'Kind',
  catalog: 'Catalog',
  license: 'License',
  unmanaged: 'Unmanaged',
  client: 'Client',
  marketplace: 'Marketplace',
};

function filterLabel(filter: DashboardFilter) {
  return filterLabels[filter];
}

function filterValue(filter: DashboardControlFilter) {
  return filter.value === 'all' ? `All ${filterLabel(filter.id).toLowerCase()}s` : filter.value;
}

function filterWidth(filter: DashboardControlFilter, width: number) {
  if (filter.id === 'unmanaged') return Math.min(width, 13);
  return Math.min(width, Math.max(8, filterLabel(filter.id).length, Math.min(22, filterValue(filter).length + 5)));
}

function actionButtonLines(props: ControlsProps, width: number) {
  if (props.actionsInToolbar || !props.actions?.length) return [];
  const safeWidth = Math.max(1, width);
  const stride = props.compactActions ? 1 : 3;
  const items = props.actions.map((action): LayoutItem => ({
    id: action.id,
    label: action.label,
    text: action.label,
    width: Math.min(safeWidth, Math.max(1, action.label.length + (props.compactActions ? 2 : 4))),
    target: { type: 'action', action: action.id },
  }));
  if (!props.actionPairs) return splitControlLines(items, safeWidth, 0, 'actions', stride);
  const lines: ControlLine[] = [];
  for (let index = 0; index < items.length;) {
    const pair = items.slice(index, index + 2);
    if (pair.length === 2 && pair[0].width + 1 + pair[1].width <= safeWidth) {
      lines.push({ row: lines.length * stride, kind: 'actions', items: pair });
    } else {
      for (const item of pair) {
        lines.push({
          row: lines.length * stride,
          kind: 'actions',
          items: [{ ...item, width: Math.min(item.width, safeWidth) }],
        });
      }
    }
    index += pair.length;
  }
  return lines;
}

export function dashboardActionButtonRows(props: ControlsProps, width: number) {
  const rows = actionButtonLines(props, width).length;
  return rows ? Number(!props.hideActionHeading) + rows * (props.compactActions ? 1 : 3) : 0;
}

export function dashboardActionButtonLines(props: ControlsProps, width: number) {
  return actionButtonLines(props, width);
}

export function dashboardControlsLayout(props: ControlsProps): ControlsLayout {
  const width = Math.max(1, props.columns - 2);
  const compactFields =
    Boolean(props.rows && props.rows < 40) ||
    (props.columns < 64 && Boolean(props.filters?.some(({ id }) => id === 'unmanaged')));
  const fieldRows = compactFields ? 2 : 4;
  const lines: ControlLine[] = [];
  const part = props.part || 'all';
  let row = 0;
  if (part !== 'filters') {
    const compactTabs = props.columns < 43;
    const sectionNames = compactTabs
      ? { inventory: 'Inventory', catalog: 'Catalog', plugins: 'Plug', marketplace: 'Market' }
      : { inventory: 'Inventory', catalog: 'Catalog', plugins: 'Plugins', marketplace: 'Marketplace' };
    const tabMetrics = sectionTabMetrics(width);
    const availableTabWidth = Math.max(1, width - 2 - tabMetrics.inset * 2);
    const tabs: LayoutItem[] = dashboardSections.map((section) => {
      const label = sectionNames[section];
      const count = props.sectionCounts?.[section] ?? (section === 'marketplace' ? undefined : 0);
      const text = count === undefined ? label : `${label} ${count}`;
      return {
        id: section,
        label,
        text,
        width:
          text.length + tabMetrics.itemPadding * 2 + Number(props.focus === 'tabs' && props.section === section) * 2,
        target: { type: 'section', section },
      };
    });
    const tabLines = splitControlLines(tabs, availableTabWidth, row, 'tabs', 3, tabMetrics.gap);
    for (const tabLine of tabLines) {
      lines.push(
        { ...tabLine, kind: 'tab-top' },
        { ...tabLine, row: tabLine.row + 1 },
        { ...tabLine, row: tabLine.row + 2, kind: 'tab-underline' },
      );
    }
    row += tabLines.length * 3;
  }
  if (part === 'tabs') return { width, height: row, compactFields, lines, menu: undefined };

  const filters = ['kind', 'catalog', 'license', 'unmanaged', 'client', 'marketplace'].flatMap((id) =>
    (props.filters || []).filter((filter) => filter.id === id),
  );
  const showSearch = props.showSearch !== false;
  const searchItem = (fieldWidth: number): LayoutItem => ({
    id: 'search',
    label: 'Search',
    text: props.query || (props.searchActive ? '' : 'Search resources…'),
    width: fieldWidth,
    target: { type: 'focus', focus: 'search' },
  });
  const selectorItems: LayoutItem[] = filters.map((filter) => ({
    id: filter.id,
    label: filterLabel(filter.id),
    text: filterValue(filter),
    width: filterWidth(filter, width),
    target: { type: 'filter-open', filter: filter.id },
  }));
  const sortItem: LayoutItem | undefined = props.sort
    ? {
        id: 'sort',
        label: 'Sort by',
        text: props.sort,
        width: Math.min(
          width,
          selectorItems.length ? Math.max(16, props.sort.length + 4) : Math.max(16, Math.floor((width - 1) / 3)),
        ),
        target: { type: 'action', action: 'sort' },
      }
    : undefined;
  const selectors = sortItem ? [...selectorItems, sortItem] : selectorItems;
  const withSearch = props.layout === 'toolbar' && showSearch;
  let selectorWidth = selectors.reduce((total, item) => total + item.width + 1, 0);
  if (withSearch && sortItem && compactFields && selectorWidth + 18 > width) {
    const minimumWidth = selectorItems.reduce(
      (total, item) => total + Math.max(8, item.label.length) + 1,
      sortItem.width + 1,
    );
    if (minimumWidth + 18 <= width) {
      let excess = selectorWidth + 18 - width;
      for (const item of selectorItems) {
        const trim = Math.min(excess, Math.max(0, item.width - Math.max(8, item.label.length)));
        item.width -= trim;
        selectorWidth -= trim;
        excess -= trim;
        if (!excess) break;
      }
    }
  }
  const inline =
    withSearch && selectorWidth + 18 <= width
      ? selectors
      : withSearch && sortItem && sortItem.width + 19 <= width
        ? [sortItem]
        : [];
  if (showSearch) {
    const searchWidth = width - inline.reduce((total, item) => total + item.width + 1, 0);
    const items = [searchItem(searchWidth), ...inline];
    lines.push({ row, kind: 'labels', items }, { row: row + 1, kind: 'fields', items });
    row += fieldRows;
  }
  for (const selectorLine of splitControlLines(
    inline.length ? selectors.filter((item) => !inline.includes(item)) : selectors,
    width,
    row,
    'fields',
    fieldRows,
  )) {
    lines.push(
      { row: selectorLine.row, kind: 'labels', items: selectorLine.items },
      { ...selectorLine, row: selectorLine.row + 1 },
    );
    row += fieldRows;
  }

  const filterActions: LayoutItem[] = (props.actionsUnderFilters || []).map((action) => ({
    ...action,
    text: action.label,
    width: Math.min(width, action.label.length + 4),
    target: { type: 'action', action: action.id },
  }));
  for (const line of splitControlLines(filterActions, width, row, 'actions', props.filterActionsCompact ? 1 : 3)) {
    lines.push(line);
    row += props.filterActionsCompact ? 1 : 3;
  }

  let menu: ControlMenu | undefined;
  const options = !props.modalActive && props.menuFilter ? props.menuOptions || [] : [];
  if (props.menuFilter && options.length) {
    const filterLine = lines.find(
      (line) => line.kind === 'fields' && line.items.some((item) => item.id === props.menuFilter),
    );
    const filterIndex = filterLine?.items.findIndex((item) => item.id === props.menuFilter) ?? -1;
    const anchor = filterLine?.items[filterIndex];
    const filter = filters.find(({ id }) => id === props.menuFilter);
    if (filterLine && anchor && filter) {
      const left = 2 + filterLine.items.slice(0, filterIndex).reduce((used, item) => used + item.width + 1, 0);
      const localLeft = left - 2;
      const fieldBottom = filterLine.row + (compactFields ? 0 : 2);
      let top = fieldBottom;
      const terminalBottom = props.rows
        ? props.rows - DASHBOARD_HEADER_ROWS - (props.rowOffset || 0)
        : Number.POSITIVE_INFINITY;
      const availableRows = Math.max(0, terminalBottom - top);
      const count = Math.min(5, options.length, Math.max(1, availableRows - 2));
      const panelHeight = count + 2;
      if (availableRows < panelHeight) top = Math.max(0, terminalBottom - panelHeight);
      const allLabel = filterValue({ ...filter, value: 'all' });
      const longestOption = Math.max(...options.map((value) => Array.from(value === 'all' ? allLabel : value).length));
      const desiredWidth = Math.max(anchor.width, Math.min(32, longestOption + 7));
      const menuWidth = Math.min(width, desiredWidth);
      const first = Math.max(0, Math.min((props.menuIndex || 0) - count + 1, options.length - count));
      menu = {
        left: Math.min(localLeft, width - menuWidth),
        top,
        width: menuWidth,
        first,
        count,
        selectedValue: filter.value,
        allLabel,
      };
    }
  }

  if (props.actionsInToolbar && props.actions?.length) {
    const actionItems = props.actions.map((action): LayoutItem => ({
      id: action.id,
      label: action.label,
      text: action.label,
      width: Math.min(width, action.label.length + 4),
      target: { type: 'action', action: action.id },
    }));
    const actionLines = splitControlLines(actionItems, width, row, 'actions', 3);
    for (const actionLine of actionLines) {
      lines.push(actionLine);
      row += 3;
    }
  }
  return { width, height: row, compactFields, lines, menu };
}
