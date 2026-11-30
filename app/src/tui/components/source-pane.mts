import { Box, Text } from 'ink';
import React from 'react';

import type { SyntaxLine } from '../../presentation/source-highlighting.mjs';
import { DASHBOARD_THEME } from '../colors.js';
import { fitText } from '../helpers.mjs';
import { PanelHeader } from './panel-header.mjs';

const h = React.createElement;

export type SourceContent = { lines: string[]; syntax?: SyntaxLine[] };
type LineGutter = { digits: number; numbers: (number | undefined)[] };

export function wrapSourceLine(line: string, width: number): string[] {
  if (line.length <= width) return [line];
  const characters = Array.from(line);
  const lines: string[] = [];
  for (let offset = 0; offset < characters.length; offset += width)
    lines.push(characters.slice(offset, offset + width).join(''));
  return lines;
}

export function wrapSource(
  content: SourceContent,
  width: number,
  numbered = false,
): SourceContent & { gutter?: LineGutter } {
  const lines: string[] = [];
  const syntax: SyntaxLine[] | undefined = content.syntax ? [] : undefined;
  const digits = String(content.lines.length).length;
  const gutter: LineGutter | undefined = numbered && width > digits + 3 ? { digits, numbers: [] } : undefined;
  const textWidth = gutter ? width - digits - 3 : width;
  for (const [index, line] of content.lines.entries()) {
    const rows = wrapSourceLine(line, textWidth);
    for (const [part, row] of rows.entries()) {
      lines.push(row);
      gutter?.numbers.push(part === 0 ? index + 1 : undefined);
    }
    if (!syntax) continue;
    const spans = content.syntax![index];
    if (rows.length === 1) {
      syntax.push(spans);
      continue;
    }
    let spanIndex = 0;
    let offset = 0;
    for (const row of rows) {
      const parts: SyntaxLine = [];
      let remaining = row.length;
      while (remaining > 0 && spanIndex < spans.length) {
        const span = spans[spanIndex];
        const length = Math.min(remaining, span.text.length - offset);
        parts.push(
          offset === 0 && length === span.text.length
            ? span
            : { ...span, text: span.text.slice(offset, offset + length) },
        );
        remaining -= length;
        offset += length;
        if (offset === span.text.length) {
          spanIndex++;
          offset = 0;
        }
      }
      syntax.push(parts);
    }
  }
  return { lines, syntax, gutter };
}

export function SourcePane({
  title,
  filename,
  width,
  bodyRows,
  bordered,
  color,
  lines,
  syntax,
  gutter,
}: SourceContent & {
  title: string;
  filename?: string;
  width: number;
  bodyRows: number;
  bordered: boolean;
  color: string;
  gutter?: LineGutter;
}) {
  const inner = Math.max(1, width - 4);
  return h(
    Box,
    {
      flexDirection: 'column',
      width,
      flexShrink: 0,
      borderStyle: bordered ? 'single' : undefined,
      borderColor: color,
      paddingX: bordered ? 1 : 2,
    },
    h(
      PanelHeader,
      { title: fitText(title, inner), color },
      filename &&
        h(
          Text,
          {
            color: DASHBOARD_THEME.semantic.accents.label,
            wrap: 'truncate-end',
          },
          fitText(filename, inner),
        ),
    ),
    ...Array.from({ length: bodyRows }, (_, index) => {
      const spans = lines[index] ? syntax?.[index] : undefined;
      const number = gutter?.numbers[index];
      return h(
        Text,
        { key: index, wrap: 'truncate-end' },
        gutter &&
          h(
            Text,
            { color: DASHBOARD_THEME.semantic.accents.muted },
            `${(number === undefined ? '' : String(number)).padStart(gutter.digits)} │ `,
          ),
        spans?.length
          ? spans.map((span, part) =>
              span.role
                ? h(Text, { key: part, color: DASHBOARD_THEME.semantic.syntax[span.role] }, span.text)
                : span.text,
            )
          : lines[index] || ' ',
      );
    }),
  );
}
