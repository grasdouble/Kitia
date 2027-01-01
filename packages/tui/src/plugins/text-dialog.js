import { Text, useInput } from 'ink';
import { createElement as h, useState } from 'react';

import { isAltKey, onOneLine, usePastedText } from '../dashboard/dialog-keys.js';
import { Dialog, dialogWidth } from '../dashboard/dialog.js';
import { useKeyboardOwner } from '../dashboard/ownership.js';
import { safeText } from '../dashboard/safe-text.js';
import { useTerminalSize } from '../dashboard/size-gate.js';
import { DASHBOARD_THEME } from '../dashboard/theme.js';
import { DialogLine } from './review.js';

const { semantic } = DASHBOARD_THEME;
const longest = 4096;

// The end of a value that is longer than its line, where typing goes, before the caret.
function shownValue(value, width) {
  const characters = [...safeText(value)];
  if (characters.length < width) return characters.join('') || '…';
  return `…${characters.slice(2 - width).join('')}`;
}

function edited(value, input, key) {
  if (key.backspace || key.delete) return [...value].slice(0, -1).join('');
  if (input < ' ' || key.ctrl || key.meta) return value;
  return (value + input).slice(0, longest);
}

// Asks for one line of text. Enter does nothing until there is one.
export function TextDialog({ title, heading, label, submitLabel = 'Continue', onSubmit, onClose }) {
  const { columns } = useTerminalSize();
  const [value, setValue] = useState('');
  const submit = () => {
    if (value.trim()) onSubmit(value.trim());
  };
  // Every letter goes to the text; Escape still closes.
  useKeyboardOwner(true, { handlesEscape: false });
  useInput((input, key) => {
    if (key.return) return isAltKey(key) ? undefined : submit();
    if (!key.escape && !key.tab) setValue((current) => edited(current, input, key));
  });
  usePastedText((text) => setValue((current) => edited(current, onOneLine(text), {})));
  return h(
    Dialog,
    {
      title,
      kind: 'confirm',
      tone: 'selected',
      right: true,
      closeLabel: 'Cancel',
      start: 1,
      passive: true,
      exits: 'interrupt',
      hint: null,
      actions: [{ label: submitLabel, bold: true, onActivate: submit }],
      onClose,
    },
    heading && h(DialogLine, null, heading),
    h(DialogLine, { color: semantic.label }, label),
    h(Text, { color: semantic.selected }, `${shownValue(value, dialogWidth(64, columns) - 4)}▏`),
  );
}
