import { Text, useInput } from 'ink';
import { createElement as h, useState } from 'react';

import { DialogFrame, DialogLayout, dialogWidth, useDialogCancel } from './dialog.js';
import { wrapText } from './layout.js';
import { safeText } from './safe-text.js';
import { wrapHints } from './shortcuts.js';
import { useTerminalSize } from './size-gate.js';
import { DASHBOARD_THEME } from './theme.js';

const { semantic } = DASHBOARD_THEME;
const { background, foreground } = semantic.modal;
const maximumWidth = 88;
const closeHint = 'ENTER / ESC CLOSE';
// The frame of the dialog; then a blank row, the frame, the title, the rule and the heading of its keys.
const frameRows = 2;
const hintRows = 6;

function failureLines({ summary = 'Kitia could not complete this action.', message, details = [] }, width) {
  const reasons = safeText(message ?? '')
    .split(/\r?\n/)
    .filter(Boolean);
  const body = [
    { text: summary, color: semantic.danger, bold: true },
    ...(reasons.length ? reasons : ['No error details were provided.']).map((text) => ({ text })),
    ...(details.length ? [{ text: 'AUDIT REPORT', color: semantic.label, bold: true }] : []),
    ...details.map((text) => ({ text: safeText(text) })),
  ];
  return body.flatMap(({ text, ...style }) => wrapText(text, width).map((line) => ({ ...style, text: line })));
}

// The lines of each page, without the keys under the dialog once there are several.
function failurePages(lines, rows, width) {
  if (lines.length + frameRows + hintRows + wrapHints([closeHint], width).length <= rows) return [lines];
  const size = rows - 4;
  return Array.from({ length: Math.ceil(lines.length / size) }, (_value, index) =>
    lines.slice(index * size, (index + 1) * size),
  );
}

function FailureLine({ text, ...style }) {
  return h(Text, { color: foreground, backgroundColor: background, ...style }, text);
}

// An operation that failed: why, then the audit when it is the reason. Only its keys close it.
export function FailureDialog({ title, summary, message, details, onClose }) {
  const { columns, rows } = useTerminalSize();
  const [turned, turn] = useState(0);
  const width = dialogWidth(maximumWidth, columns);
  const pages = failurePages(failureLines({ summary, message, details }, width - 4), rows, width - 4);
  const page = Math.min(turned, pages.length - 1);
  useDialogCancel(onClose);
  useInput((input, key) => {
    if (key.return || key.escape || input === ' ') return onClose();
    const step = Number(Boolean(key.pageDown)) - Number(Boolean(key.pageUp));
    turn(Math.max(0, Math.min(page + step, pages.length - 1)));
  });
  return h(
    DialogLayout,
    { width },
    h(
      DialogFrame,
      { title, tone: 'danger', width, hint: pages.length === 1 ? closeHint : undefined },
      pages[page].map((line, index) => h(FailureLine, { key: index, ...line })),
      pages.length === 1
        ? null
        : [`Page ${page + 1}/${pages.length}`, 'PgUp/PgDn · Esc'].map((text) =>
            h(FailureLine, { key: text, text, dimColor: true }),
          ),
    ),
  );
}
