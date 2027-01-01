import { Box, Text } from 'ink';
import { createElement as h, useContext, useRef } from 'react';

import { ButtonFace, ButtonRow, DialogFrame, DialogLayout, dialogWidth } from '../dashboard/dialog.js';
import { wrapText } from '../dashboard/layout.js';
import { usePointer } from '../dashboard/pointer.js';
import { DialogText, safeText, useRevealed } from '../dashboard/primitives.js';
import { QuestionGate } from '../dashboard/question-gate.js';
import { useTerminalSize } from '../dashboard/size-gate.js';
import { DASHBOARD_THEME } from '../dashboard/theme.js';

const { semantic } = DASHBOARD_THEME;

export const cancel = { label: 'Cancel', key: { escape: true } };
export const back = { label: 'Back', key: { escape: true } };
export const close = { label: 'Close', key: { escape: true } };
export const accept = (label) => ({ label, key: { return: true } });

function DialogLine({ text, ...style }) {
  const { width } = useContext(DialogText);
  return wrapText(text, width).map((row, index) =>
    h(Text, { key: index, color: semantic.modal.foreground, ...style }, row || ' '),
  );
}

export function line(text, style, key = text) {
  return h(DialogLine, { key, ...style, text: safeText(text) });
}

export function warning(message) {
  return message ? line(message, { color: semantic.warning }) : null;
}

// The text being typed. The dialog keeps its end in view, where typing goes.
function TypedLine({ text }) {
  const element = useRef(null);
  useRevealed(element, true, text);
  return h(Box, { ref: element, flexShrink: 0 }, h(Text, { color: semantic.selected, bold: true }, text));
}

export function field(label, value) {
  return h(TypedLine, { key: label, text: `${safeText(label)}: ${safeText(value) || '…'}▏` });
}

export const blank = h(Text, { key: 'blank' }, ' ');

function Button({ label, tone, active, onPress }) {
  const hit = usePointer(true, onPress);
  return h(ButtonFace, { hit, label, tone, active });
}

export function choices(labels, selected, onPick) {
  return h(ButtonRow, {
    key: 'choices',
    children: labels.map((label, index) =>
      h(Button, { key: label, label, active: index === selected, onPress: () => onPick(index) }),
    ),
  });
}

// A button stands for the key that does the same: `press` hands it to the dialog. `active` is the highlighted one,
// which Enter takes. They are on the `right`, unless the dialog follows one whose button would be in the same place: a
// double click takes one only. `question` names what the dialog asks, which takes no answer before the user can see it.
export function Modal(props) {
  const { title, tone, body, buttons = [], active = 0, right = true, hint, width = 80, question, press } = props;
  const { columns } = useTerminalSize();
  return h(
    DialogLayout,
    { width },
    h(
      DialogFrame,
      { title, tone, width: dialogWidth(width, columns), hint },
      body,
      question ? h(QuestionGate, { key: question }) : null,
      buttons.length
        ? h(ButtonRow, {
            right,
            children: buttons.map(({ label, input = '', key = {}, tone: color }, index) =>
              h(Button, { key: label, label, tone: color, active: index === active, onPress: () => press(input, key) }),
            ),
          })
        : null,
    ),
  );
}

// A change can clone repositories: the dialog waits for it, and nothing repeats or leaves it meanwhile.
export function commit(set, working, change, done, failed, onSuccess) {
  set(working);
  Promise.resolve()
    .then(change)
    .then(
      (result) => {
        if (onSuccess) {
          Promise.resolve(onSuccess(result)).catch(() => {
            /* Refresh failure is non-fatal; the result dialog remains visible. */
          });
        }
        set(done(result));
      },
      (error) => set(failed(error instanceof Error ? error.message : String(error))),
    );
}
