'use strict';

import { Box, Text } from 'ink';
import type { DOMElement } from 'ink';
import React from 'react';

import { DASHBOARD_THEME } from '../../colors.js';
import { ActionButton } from '../button/button.mjs';
import type { ControlLine, ControlsProps } from '../controls/control-layout-plan.mjs';

const h = React.createElement;

function actionColor(id: string) {
  const { accents } = DASHBOARD_THEME.semantic;
  if (id === 'remove' || id === 'remove-catalog') return accents.danger;
  if (id === 'install' || id === 'update' || id === 'add-catalog' || id === 'refresh-catalog') return accents.primary;
  return accents.neutral;
}

// ActionButtonRow: one horizontal row of boxed or compact ActionButtons.
export function ActionButtonRow({
  line,
  controls,
  width,
  selectedSurface = false,
  rowRef,
  toolbar = false,
}: {
  line: ControlLine;
  controls: ControlsProps;
  width: number;
  selectedSurface?: boolean;
  rowRef?: React.Ref<DOMElement>;
  toolbar?: boolean;
}) {
  const compact =
    !toolbar &&
    (controls.compactActions ||
      (controls.filterActionsCompact &&
        line.items.every(({ id }) => controls.actionsUnderFilters?.some((action) => action.id === id))));
  const height = compact ? 1 : 3;
  const buttons: React.ReactNode[] = [];
  for (const [index, item] of line.items.entries()) {
    if (toolbar && index) buttons.push(h(Text, { key: `toolbar-action-gap-${line.row}-${index}` }, ' '));
    const underFilters = controls.actionsUnderFilters?.some(({ id }) => id === item.id);
    const active =
      !item.disabled &&
      controls.focus === 'actions' &&
      (underFilters
        ? controls.actionsUnderFilters?.[controls.underFilterActionIndex || 0]?.id === item.id
        : controls.actions?.[controls.actionIndex || 0]?.id === item.id);
    buttons.push(
      h(
        Box,
        {
          key: toolbar ? `toolbar-action-${line.row}-${item.id}` : `action-button-${item.id}`,
          flexDirection: 'column',
          width: item.width,
          height,
          marginRight: index < line.items.length - 1 ? 1 : 0,
        },
        h(ActionButton, {
          id: item.id,
          label: item.label,
          width: item.width,
          active,
          color: item.disabled ? DASHBOARD_THEME.semantic.accents.muted : actionColor(item.id),
          activeColor: DASHBOARD_THEME.semantic.selected,
          selectedForeground: DASHBOARD_THEME.semantic.selectedForeground,
          selectedSurface,
          compact,
        }),
      ),
    );
  }
  return h(
    Box,
    {
      key: toolbar ? `toolbar-actions-${line.row}` : `action-row-${line.row}`,
      ref: rowRef,
      flexDirection: 'row',
      height,
      width,
    },
    ...buttons,
  );
}
