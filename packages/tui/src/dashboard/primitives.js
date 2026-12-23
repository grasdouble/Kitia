import { Box as InkBox, Text as InkText, useBoxMetrics, useFocus, useFocusManager, useInput, useWindowSize } from 'ink';
import { createContext, createElement as h, useContext, useId, useRef, useState } from 'react';

import { PointerClip, PointerEnabled, usePointer } from './pointer.js';

const Active = createContext(true);
const terminalControlCharacters = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;

export function safeText(value) {
  return typeof value === 'string' ? value.replace(terminalControlCharacters, ' ') : value;
}

export function useDashboardActive() {
  return useContext(Active);
}

export function Enabled({ active, children }) {
  const enabled = useContext(Active) && active;
  return h(Active.Provider, { value: enabled }, h(PointerEnabled, { active: enabled }, children));
}

export function Frame({ overlay, children }) {
  const { rows } = useWindowSize();
  return h(
    InkBox,
    {
      flexDirection: 'column',
      height: overlay ? rows : undefined,
      overflow: overlay ? 'hidden' : undefined,
    },
    children,
  );
}

export function Overlay({ mode, children }) {
  const { rows, columns } = useWindowSize();
  const top = Math.min(8, Math.max(0, rows - 16));
  const inset = columns >= 36 ? 2 : 0;
  return h(
    InkBox,
    {
      position: 'absolute',
      top,
      left: inset,
      right: inset,
      flexDirection: 'column',
      // Ink fills the underlying cells without applying a foreground/background palette.
      backgroundColor: 'default',
    },
    mode === 'native' || mode === 'contribution' ? h(DialogContent, { key: mode }, children) : children,
  );
}

export function Box({ row, label, children }) {
  return h(
    InkBox,
    {
      flexDirection: row ? 'row' : 'column',
      flexWrap: row ? 'wrap' : undefined,
      columnGap: row ? 1 : 0,
      'aria-label': label,
    },
    children,
  );
}

export function Text({ children }) {
  return h(InkText, null, safeText(children));
}

export function Busy({ children }) {
  return h(
    InkBox,
    { gap: 1, alignItems: 'center' },
    h(InkText, { dimColor: true }, ' /\\_/\\\n( -.- ) zZ\n (___)'),
    h(Text, null, children),
  );
}

export function Heading({ children }) {
  return h(InkText, { bold: true }, safeText(children));
}

export function Action({ label, onActivate, shortcut, disabled = false, selected = false, fullWidth, children }) {
  const active = useContext(Active) && !disabled;
  const { isFocused } = useFocus({ isActive: active });
  const { activeId } = useFocusManager();
  const hit = usePointer(active, onActivate);
  useInput(
    (input, key) => {
      if (!active) return;
      if ((isFocused && key.return) || (shortcut && input === shortcut && !activeId?.startsWith('kitia-field-')))
        onActivate?.();
    },
    { isActive: active },
  );
  return h(
    InkBox,
    { ref: hit, alignSelf: fullWidth ? 'stretch' : 'flex-start' },
    children
      ? children(isFocused)
      : h(
          InkText,
          { dimColor: disabled, inverse: isFocused, bold: selected },
          `[${safeText(label)}${shortcut ? ` (${shortcut})` : ''}]`,
        ),
  );
}

export function Field({ label, value, onChange }) {
  const active = useContext(Active);
  const id = `kitia-field-${useId()}`;
  const { isFocused } = useFocus({ isActive: active, id });
  const { focus } = useFocusManager();
  const hit = usePointer(active, () => focus(id));
  useInput(
    (input, key) => {
      if (!active || !isFocused) return;
      if (key.backspace || key.delete) return onChange(value.slice(0, -1));
      if (input && !key.ctrl && !key.meta) onChange(value + input);
    },
    { isActive: active && isFocused },
  );
  return h(
    InkBox,
    { ref: hit, alignSelf: 'flex-start' },
    h(InkText, { inverse: isFocused }, `${label}: ${safeText(value) || '…'}`),
  );
}

function nextOption(options, value, delta) {
  return options[(options.findIndex((option) => option.value === value) + options.length + delta) % options.length];
}

export function Select({ label, options, value, onChange, shortcuts }) {
  const active = useContext(Active);
  const id = useId();
  const { isFocused } = useFocus({ isActive: active, id });
  const { activeId, focus } = useFocusManager();
  const directShortcuts = activeId?.startsWith('kitia-field-') ? undefined : shortcuts;
  const hit = usePointer(active, () => focus(id));
  useInput(
    (input, key) => {
      if (!active) return;
      const direct = directShortcuts?.indexOf(input);
      if (direct >= 0) return onChange(options[direct].value);
      if (!isFocused) return;
      if (key.leftArrow) onChange(nextOption(options, value, -1).value);
      if (key.rightArrow || key.return) onChange(nextOption(options, value, 1).value);
    },
    { isActive: active },
  );
  const choice = options.find((option) => option.value === value);
  return h(
    InkBox,
    { ref: hit, alignSelf: 'flex-start' },
    h(
      InkText,
      { inverse: isFocused },
      `${label}: ${safeText(choice?.label ?? value)}${shortcuts ? ' (1 User / 2 Project)' : ' (←/→)'}`,
    ),
  );
}

function DialogContent({ children }) {
  const [offset, setOffset] = useState(0);
  const { rows } = useWindowSize();
  const content = useRef(null);
  const { height } = useBoxMetrics(content);
  const limit = Math.max(0, height - Math.max(1, rows - 12));
  const position = Math.min(offset, limit);
  const move = (delta) => setOffset(Math.max(0, Math.min(position + delta, limit)));
  const viewport = usePointer(limit > 0, move, true);
  useInput((_input, key) => {
    if (!key.shift) return;
    if (key.upArrow) move(-1);
    if (key.downArrow) move(1);
  });
  return h(
    InkBox,
    { flexDirection: 'column' },
    h(
      InkBox,
      {
        ref: viewport,
        flexDirection: 'column',
        maxHeight: Math.max(1, rows - 12),
        overflow: 'hidden',
        contentOffsetY: -position,
      },
      h(
        PointerClip,
        { value: { viewport, offset: position } },
        h(InkBox, { ref: content, flexShrink: 0, flexDirection: 'column' }, children),
      ),
    ),
    limit > 0 ? h(Text, null, `Scroll: Shift+↑/↓ or wheel (${position + 1}/${limit + 1})`) : null,
  );
}

export function Dialog({ title, subtitle, closeLabel = 'Cancel', onClose, children }) {
  useInput((_input, key) => {
    if (key.escape) onClose?.();
  });
  return h(
    InkBox,
    { flexDirection: 'column', borderStyle: 'round', paddingX: 1 },
    h(Heading, null, title),
    subtitle ? h(Text, null, subtitle) : null,
    h(DialogContent, { key: title }, children),
    onClose ? h(Action, { label: closeLabel, shortcut: 'q', onActivate: onClose }) : null,
  );
}
