import { Box as InkBox, Text as InkText, useBoxMetrics, useFocus, useFocusManager, useInput, useWindowSize } from 'ink';
import { createContext, createElement as h, useContext, useId, useLayoutEffect, useRef, useState } from 'react';

import { Panel, useSpaciousDashboard } from './chrome.js';
import { PointerClip, PointerEnabled, usePointer } from './pointer.js';
import { DASHBOARD_THEME } from './theme.js';

const Active = createContext(true);
const FramedControls = createContext(false);
const OverlayPublisher = createContext(null);
const OverlayVisible = createContext(false);
const NavigationLocks = createContext(null);
const terminalControlCharacters = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;

export function safeText(value) {
  return typeof value === 'string' ? value.replace(terminalControlCharacters, ' ') : value;
}

export function useDashboardActive() {
  return useContext(Active);
}

export function Enabled({ active, navigation, children }) {
  const blocked = useContext(OverlayVisible);
  const enabled = useContext(Active) && active && !(navigation && blocked);
  return h(Active.Provider, { value: enabled }, h(PointerEnabled, { active: enabled }, children));
}

export function DashboardOverlay({ children }) {
  const publish = useContext(OverlayPublisher);
  useLayoutEffect(() => {
    publish?.(children);
  }, [publish, children]);
  useLayoutEffect(() => () => publish?.(null), [publish]);
  return publish ? null : children;
}

export function Frame({ overlay, children }) {
  const { rows } = useWindowSize();
  const [localOverlay, publish] = useState(null);
  const navigationLocks = useRef(0);
  const bounded = useSpaciousDashboard() || overlay || localOverlay;
  return h(
    InkBox,
    {
      flexDirection: 'column',
      height: bounded ? rows : undefined,
      overflow: bounded ? 'hidden' : undefined,
    },
    h(
      OverlayPublisher.Provider,
      { value: publish },
      h(
        OverlayVisible.Provider,
        { value: Boolean(localOverlay) },
        h(NavigationLocks.Provider, { value: navigationLocks }, children),
      ),
    ),
    localOverlay ? h(Overlay, { mode: 'workspace-dialog' }, localOverlay) : null,
  );
}

export function useBlockNavigation(blocked) {
  const locks = useContext(NavigationLocks);
  useLayoutEffect(() => {
    if (!blocked || !locks) return;
    locks.current += 1;
    return () => {
      locks.current -= 1;
    };
  }, [blocked, locks]);
}

export function useNavigationBlocked() {
  const locks = useContext(NavigationLocks);
  const { activeId } = useFocusManager();
  return () => Boolean(locks?.current || activeId?.startsWith('kitia-field-'));
}

function isInspection(mode) {
  return mode === 'local' || mode === 'source' || mode === 'history';
}

function FullscreenView({ Brand = Heading, version, rows, children }) {
  const label = version ? `Kitia ${version}` : 'Kitia';
  return h(
    InkBox,
    {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      height: rows,
      flexDirection: 'column',
      backgroundColor: 'default',
      overflow: 'hidden',
    },
    h(Brand, { label }, label),
    children,
  );
}

const overlayWidths = { guide: 72, 'workspace-dialog': 82 };

function CenteredOverlay({ mode, columns, rows, children }) {
  const width = Math.min(overlayWidths[mode] ?? 64, columns);
  return h(
    InkBox,
    {
      position: 'absolute',
      top: 0,
      left: 0,
      width: columns,
      height: rows,
      alignItems: 'center',
      justifyContent: 'center',
    },
    h(
      InkBox,
      { width, maxHeight: rows, flexDirection: 'column', backgroundColor: 'default' },
      mode === 'native' ? h(Panel, { tone: 'primary' }, h(ScrollContent, { key: mode }, children)) : children,
    ),
  );
}

export function Overlay({ mode, version, Brand, children }) {
  const { rows, columns } = useWindowSize();
  if (isInspection(mode) || mode === 'contribution') return h(FullscreenView, { version, rows, Brand }, children);
  return h(CenteredOverlay, { mode, columns, rows }, children);
}

function boxLayout(row, label, controls, inventory, spacious) {
  const flex = spacious && inventory ? 1 : undefined;
  const columnGap = spacious ? 2 : 1;
  const direction = row ? { flexDirection: 'row', flexWrap: 'wrap', columnGap } : { flexDirection: 'column' };
  return {
    ...direction,
    marginTop: spacious && controls ? 1 : 0,
    flexGrow: flex,
    flexShrink: flex,
    'aria-label': label,
  };
}

export function Box({ row, label, controls, inventory, maxWidth, children }) {
  const spacious = useSpaciousDashboard();
  const { rows } = useWindowSize();
  return h(
    InkBox,
    { ...boxLayout(row, label, controls, inventory, spacious), maxWidth },
    controls === 'details' || controls === 'toolbar'
      ? h(FramedControls.Provider, { value: spacious && rows >= 50 }, children)
      : children,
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

function actionStyle(fullWidth, framed, focused) {
  const { semantic } = DASHBOARD_THEME;
  return {
    alignSelf: fullWidth ? 'stretch' : 'flex-start',
    borderStyle: framed ? 'round' : undefined,
    borderColor: focused ? semantic.primary : semantic.muted,
    paddingX: framed ? 1 : 0,
  };
}

function actionLabel(label, shortcut) {
  return `[${safeText(label)}${shortcut ? ` (${shortcut})` : ''}]`;
}

export function Action({
  label,
  onActivate,
  shortcut,
  deleteKey,
  disabled = false,
  selected = false,
  fullWidth,
  children,
}) {
  const active = useContext(Active) && !disabled;
  const framed = useContext(FramedControls);
  const { semantic } = DASHBOARD_THEME;
  const { isFocused } = useFocus({ isActive: active });
  const { activeId } = useFocusManager();
  const hit = usePointer(active, onActivate);
  useInput(
    (input, key) => {
      const matches = input === shortcut || (deleteKey && key.delete);
      if ((isFocused && key.return) || (shortcut && matches && !activeId?.startsWith('kitia-field-'))) onActivate?.();
    },
    { isActive: active },
  );
  return h(
    InkBox,
    { ref: hit, ...actionStyle(fullWidth, framed, isFocused) },
    children
      ? children(isFocused)
      : h(
          InkText,
          { dimColor: disabled, inverse: isFocused, bold: selected, color: selected ? semantic.selected : undefined },
          actionLabel(label, shortcut),
        ),
  );
}

function Control({ label, value, focused, hit, grow }) {
  return h(
    InkBox,
    { ref: hit, flexDirection: 'column', flexGrow: grow ? 1 : 0 },
    h(InkText, { bold: true }, focused ? `› ${label}` : label),
    h(
      InkBox,
      {
        borderStyle: 'round',
        borderColor: focused ? DASHBOARD_THEME.semantic.primary : DASHBOARD_THEME.semantic.muted,
        paddingX: 1,
      },
      h(InkText, { inverse: focused }, value),
    ),
  );
}

function editField(input, key, value, onChange) {
  if (key.backspace || key.delete) return onChange(value.slice(0, -1));
  if (input && !key.ctrl && !key.meta && !key.return) onChange(value + input);
}

function fieldInput(input, key, field, focusManager) {
  const { focused, search, value, onChange, id } = field;
  if (!focused) {
    if (search && input === 'f') focusManager.focus(id);
    return;
  }
  if (search && key.return) {
    focusManager.disableFocus();
    return focusManager.enableFocus();
  }
  if (key.escape) return search && onChange('');
  editField(input, key, value, onChange);
}

export function Field({ label, value, onChange }) {
  const active = useContext(Active);
  const id = `kitia-field-${useId()}`;
  const { isFocused } = useFocus({ isActive: active, id });
  const focusManager = useFocusManager();
  const hit = usePointer(active, () => focusManager.focus(id));
  const search = label === 'Search';
  useInput((input, key) => fieldInput(input, key, { focused: isFocused, search, value, onChange, id }, focusManager), {
    isActive: active,
  });
  const spacious = useSpaciousDashboard();
  if (spacious && label === 'Search')
    return h(Control, { label, value: safeText(value) || 'Search resources…', focused: isFocused, hit, grow: true });
  return h(
    InkBox,
    { ref: hit, alignSelf: 'flex-start' },
    h(InkText, { inverse: isFocused }, `${label}: ${safeText(value) || '…'}`),
  );
}

function ScopeChoice({ option, selected, active, onChange }) {
  const hit = usePointer(active, () => onChange(option.value));
  const { semantic } = DASHBOARD_THEME;
  return h(
    InkBox,
    { ref: hit, paddingX: 1, backgroundColor: selected ? semantic.selected : undefined },
    h(InkText, { bold: selected, color: selected ? semantic.selectedForeground : undefined }, option.label),
  );
}

function controlValue(label, value, selectedLabel) {
  return !value && label !== 'Sort by' ? `All ${label.toLowerCase()}s` : selectedLabel;
}

function framedSelectValue(label, value, selectedLabel) {
  const display = controlValue(label, value, selectedLabel);
  return label === 'Sort by' ? display : `${display} ▾`;
}

function SelectAppearance({ label, choice, value, shortcuts, options, onChange, active, isFocused, hit }) {
  const spacious = useSpaciousDashboard();
  const selectedLabel = safeText(choice?.label ?? value);
  if (spacious && shortcuts) {
    return h(
      InkBox,
      {
        ref: hit,
        alignSelf: 'flex-start',
        borderStyle: 'round',
        borderColor: DASHBOARD_THEME.semantic.muted,
        columnGap: 1,
      },
      options.map((option) =>
        h(ScopeChoice, { key: option.value, option, onChange, active, selected: option.value === value }),
      ),
    );
  }
  if (spacious && ['Kind', 'Catalog', 'License', 'Sort by', 'Client', 'Marketplace'].includes(label)) {
    return h(Control, { label, value: framedSelectValue(label, value, selectedLabel), focused: isFocused, hit });
  }
  return h(
    InkBox,
    { ref: hit, alignSelf: 'flex-start' },
    h(
      InkText,
      { inverse: isFocused },
      `${isFocused ? '› ' : ''}${label}: ${selectedLabel}${shortcuts ? ' (1 User / 2 Project)' : ' (←/→)'}`,
    ),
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
  return h(SelectAppearance, { label, choice, value, shortcuts, options, onChange, active, isFocused, hit });
}

export function ScrollContent({ children, maxHeight, pageKeys }) {
  const active = useDashboardActive();
  const [offset, setOffset] = useState(0);
  const { rows } = useWindowSize();
  const content = useRef(null);
  const { height } = useBoxMetrics(content);
  const viewportHeight = maxHeight ?? Math.max(1, rows - 12);
  const limit = Math.max(0, height - viewportHeight);
  const position = Math.min(offset, limit);
  const move = (delta) => setOffset(Math.max(0, Math.min(position + delta, limit)));
  const viewport = usePointer(active && limit > 0, move, true);
  useInput(
    (_input, key) => {
      if (pageKeys) {
        if (key.pageUp) move(-viewportHeight);
        if (key.pageDown) move(viewportHeight);
        return;
      }
      if (key.shift && key.upArrow) move(-1);
      if (key.shift && key.downArrow) move(1);
    },
    { isActive: active && limit > 0 },
  );
  return h(
    InkBox,
    { flexDirection: 'column' },
    h(
      InkBox,
      {
        ref: viewport,
        flexDirection: 'column',
        maxHeight: viewportHeight,
        overflow: 'hidden',
        contentOffsetY: -position,
      },
      h(
        PointerClip,
        { value: { viewport, offset: position } },
        h(InkBox, { ref: content, flexShrink: 0, flexDirection: 'column' }, children),
      ),
    ),
    limit > 0
      ? h(Text, null, `Scroll: ${pageKeys ? 'PgUp/PgDn' : 'Shift+↑/↓'} or wheel (${position + 1}/${limit + 1})`)
      : null,
  );
}

export function InspectionFrame(props) {
  const { rows, columns } = useWindowSize();
  const artHeight = columns >= 48 && rows >= (columns >= 88 ? 20 : 28) ? 6 : 1;
  return h(Dialog, { ...props, closeLabel: 'Back to dashboard', maxHeight: Math.max(1, rows - artHeight - 4) });
}

function DialogHeader({ title, width }) {
  const text = `┌─ ${safeText(title)} `;
  return h(
    InkText,
    { bold: true, color: DASHBOARD_THEME.semantic.primary, wrap: 'truncate-end' },
    `${text}${'─'.repeat(Math.max(0, width - text.length - 1))}┐`,
  );
}

export function Dialog({ title, subtitle, closeLabel = 'Cancel', onClose, children, maxHeight }) {
  useInput((_input, key) => {
    if (key.escape) onClose?.();
  });
  const frame = useRef(null);
  const { width } = useBoxMetrics(frame);
  return h(
    InkBox,
    { ref: frame, flexDirection: 'column' },
    h(DialogHeader, { title, width }),
    h(
      Panel,
      { tone: 'primary', borderTop: false },
      subtitle ? h(Text, null, subtitle) : null,
      h(ScrollContent, { key: title, maxHeight }, children),
      onClose ? h(Action, { label: closeLabel, shortcut: 'q', onActivate: onClose }) : null,
    ),
  );
}
