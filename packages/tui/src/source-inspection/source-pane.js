import { Text } from 'ink';
import { createElement as h } from 'react';

import { fitText } from '../dashboard/layout.js';
import { safeText } from '../dashboard/safe-text.js';
import { DASHBOARD_THEME } from '../dashboard/theme.js';
import { highlightSource } from './highlight.js';
import { Pane, PaneLine } from './pane.js';

const { semantic } = DASHBOARD_THEME;
const gutterColumns = 3;

// Cuts the spans of a line into rows of `width` characters.
export function wrapSpans(spans, width) {
  const rows = [[]];
  let room = width;
  const append = (role, text) => {
    if (!room) {
      rows.push([]);
      room = width;
    }
    rows.at(-1).push({ role, text });
  };
  for (const { text, role } of spans) {
    const characters = Array.from(text);
    for (let start = 0; start < characters.length;) {
      const end = start + (room || width);
      append(role, characters.slice(start, end).join(''));
      room -= Math.min(end, characters.length) - start;
      start = end;
    }
  }
  return rows;
}

// These lines of spans in a pane this wide, as rows `{ number, spans }`: only the first row of a line has its number.
export function numberedRows(lines, width) {
  const digits = String(lines.length).length;
  const rows = lines.flatMap((line, index) =>
    wrapSpans(line, Math.max(1, width - digits - gutterColumns)).map((spans, part) => ({
      number: part ? undefined : index + 1,
      spans,
    })),
  );
  return { digits, rows };
}

export const textLines = (text) => text.split(/\r?\n/).map((line) => safeText(line.replaceAll('\t', '    ')));

export function sourceRows({ path, contents }, width) {
  if (contents === undefined) {
    return { digits: 0, rows: [{ spans: [{ text: 'Source content unavailable; no preview was returned.' }] }] };
  }
  const lines = contents ? textLines(contents) : ['(empty file)'];
  return numberedRows(highlightSource(path, lines), width);
}

export function SourceRow({ row, digits }) {
  return h(
    PaneLine,
    null,
    digits ? h(Text, { color: semantic.muted }, `${String(row?.number ?? '').padStart(digits)} │ `) : null,
    row?.spans.length
      ? row.spans.map(({ text, role }, index) => h(Text, { key: index, color: semantic.syntax[role] }, text))
      : ' ',
  );
}

export function SourcePane({ path, source, page, pageCount, bodyRows, ...pane }) {
  const start = page * bodyRows;
  const part = pageCount > 1 ? ` · PART ${page + 1}/${pageCount}` : '';
  return h(
    Pane,
    {
      ...pane,
      title: `SOURCE · PAGE ${page + 1}/${pageCount}`,
      header: h(PaneLine, { color: semantic.label }, fitText(`FILE ${safeText(path)}${part}`, pane.width - 4)),
    },
    Array.from({ length: bodyRows }, (_value, index) =>
      h(SourceRow, { key: index, row: source.rows[start + index], digits: source.digits }),
    ),
  );
}
