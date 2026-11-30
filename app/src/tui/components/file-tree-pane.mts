import { Box, Text, measureElement, type DOMElement } from 'ink';
import React, { useLayoutEffect, useRef } from 'react';

import { DASHBOARD_THEME } from '../colors.js';
import type { DashboardMouseRegions } from '../input-transport.mjs';
import { Panel } from './panel.mjs';

const h = React.createElement;
const { accents, selected } = DASHBOARD_THEME.semantic;

export type FileTreeRow = { label: string; directory: boolean; index?: number; status?: string };

export function FileTreePane({
  title,
  width,
  bodyRows,
  bordered,
  color = accents.primary,
  rows,
  selectedIndex,
  openIndex,
  statusColumn,
  search,
  mouse,
}: {
  title: string;
  width: number;
  bodyRows: number;
  bordered: boolean;
  color?: string;
  rows: FileTreeRow[];
  selectedIndex?: number;
  openIndex?: number;
  statusColumn?: boolean;
  search?: string;
  mouse?: DashboardMouseRegions;
}) {
  const body = useRef<DOMElement>(null);
  useLayoutEffect(() => {
    if (!mouse || !body.current) return;
    const { x, y, clientWidth } = measureElement(body.current);
    mouse.replace(
      'preview-tree',
      rows.flatMap(({ index }, row) =>
        index === undefined
          ? []
          : [
              {
                left: x + 1,
                right: x + clientWidth,
                top: y + row + 1,
                bottom: y + row + 1,
                target: { type: 'preview-tree-file', index },
              },
            ],
      ),
    );
    return () => mouse.replace('preview-tree', []);
  });
  return h(
    Panel,
    {
      title,
      width,
      color,
      bordered,
      separateHeader: true,
      headerContent: search === undefined ? undefined : h(Text, { color: selected, wrap: 'truncate-end' }, search),
    },
    h(
      Box,
      { ref: body, flexDirection: 'column' },
      ...Array.from({ length: bodyRows }, (_, index) => {
        const row = rows[index];
        const focused = row?.index !== undefined && row.index === selectedIndex;
        const status = statusColumn ? `${row?.status ?? ' '} ` : '';
        return h(
          Text,
          {
            key: index,
            wrap: 'truncate-end',
            bold: focused || row?.directory,
            color: focused ? selected : row?.directory ? accents.primary : accents.label,
          },
          row
            ? `${focused ? '›' : row.index !== undefined && row.index === openIndex ? '•' : ' '} ${status}${row.label}`
            : index === 0 && !rows.length
              ? 'No matching files'
              : ' ',
        );
      }),
    ),
  );
}
