'use strict';

import { Box, measureElement, Text } from 'ink';
import type { DOMElement } from 'ink';
import React from 'react';

import { DASHBOARD_THEME } from '../../colors.js';
import type { DashboardMouseRegion } from '../../input-transport.mjs';
import type { ControlsProps } from '../controls/control-layout-plan.mjs';
import { dashboardActionButtonLines } from '../controls/control-layout-plan.mjs';
import { ActionButtonRow } from './button-row.mjs';

const h = React.createElement;

// ActionButtons: optional ACTIONS heading → wrapped rows of action buttons.

export function ActionButtons({ controls, width }: { controls: ControlsProps; width: number }) {
  return h(ActionButtonsLayout, { key: 'dashboard-action-buttons', controls, width });
}

function ActionButtonsLayout({ controls, width }: { controls: ControlsProps; width: number }) {
  const lines = dashboardActionButtonLines(controls, width);
  const rowRefs = React.useRef<React.RefObject<DOMElement>[]>([]);
  if (rowRefs.current.length !== lines.length) {
    rowRefs.current = lines.map((_, index) => rowRefs.current[index] || React.createRef<DOMElement>());
  }
  React.useLayoutEffect(() => {
    if (controls.modalActive) return;
    const regions: DashboardMouseRegion[] = [];
    for (const [lineIndex, line] of lines.entries()) {
      const node = rowRefs.current[lineIndex]?.current;
      if (!node) continue;
      const { x, y, clientWidth, clientHeight } = measureElement(node);
      const bottom = Math.min(y + clientHeight, controls.rows ?? Infinity);
      let offset = 0;
      for (const [index, item] of line.items.entries()) {
        if (index) offset += 1;
        const itemWidth = Math.max(0, Math.min(item.width, clientWidth - offset, controls.columns - x - offset));
        if (itemWidth && bottom > y)
          regions.push({
            left: x + offset + 1,
            right: x + offset + itemWidth,
            top: y + 1,
            bottom,
            target: item.target,
          });
        offset += item.width;
      }
    }
    controls.mouse?.replace('actions', regions);
    return () => controls.mouse?.replace('actions', []);
  });
  const output: React.ReactNode[] = [];
  if (lines.length && !controls.hideActionHeading)
    output.push(
      h(
        Text,
        {
          key: 'action-heading',
          color: controls.selectedSurface
            ? DASHBOARD_THEME.semantic.selectedForeground
            : DASHBOARD_THEME.semantic.accents.shortcutCategory,
          bold: true,
        },
        'ACTIONS',
      ),
    );
  lines.forEach((line, lineIndex) =>
    output.push(
      h(ActionButtonRow, {
        key: `action-row-${line.row}`,
        line,
        controls,
        width,
        selectedSurface: Boolean(controls.selectedSurface),
        rowRef: rowRefs.current[lineIndex],
      }),
    ),
  );
  return output.length ? h(Box, { flexDirection: 'column' }, ...output) : null;
}
