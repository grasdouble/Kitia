import { createElement as h } from 'react';

import { wrapText } from '../dashboard/layout.js';
import { Pane, PaneLine } from './pane.js';

const unexplained = {
  'missing-entry': 'The main file was not found.',
  'unverifiable-source': 'Kitia cannot verify the pinned source.',
};

function findingLine({ severity = 'warning', path, line, code, message, reason }) {
  const place = path ? ` ${path}${line ? `:${line}` : ''}` : '';
  return `${severity.toUpperCase()}${place} [${code}] ${message ?? reason ?? unexplained[code] ?? ''}`.trim();
}

function conclusion({ analyzed, findings }) {
  if (!analyzed) return ['No text files were analyzed; coverage is incomplete.'];
  return findings.length ? [] : ['No configured audit rules matched. This is not a safety guarantee.'];
}

// The report of an audit: its coverage, what was left out, and every finding with its line and its message.
export function auditLines(audit) {
  if (!audit) return ['Audit report unavailable; no result was returned.'];
  const { analyzed = 0, discovered = 0, skipped = [], findings, complete } = audit;
  const coverage = complete ? 'no files skipped.' : 'coverage incomplete.';
  return [
    `Audit coverage: ${analyzed}/${discovered} files analyzed; ${coverage}`,
    ...skipped.map(({ path, reason }) => `Skipped ${path}: ${reason}.`),
    ...findings.map(findingLine),
    ...conclusion({ analyzed, findings }),
  ];
}

export function wrapAudit(lines, width) {
  return lines.flatMap((line) => wrapText(line, width));
}

export function AuditPane({ lines, page, pageCount, bodyRows, ...pane }) {
  const start = page * bodyRows;
  return h(
    Pane,
    { ...pane, title: `AUDIT REPORT · PAGE ${page + 1}/${pageCount}` },
    Array.from({ length: bodyRows }, (_value, index) => h(PaneLine, { key: index }, lines[start + index])),
  );
}
