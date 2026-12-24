import { Box as InkBox, Text as InkText, useBoxMetrics, useFocus, useFocusManager, useInput } from 'ink';
import { createContext, createElement as h, useContext, useId, useLayoutEffect, useRef, useState } from 'react';

import { Panel } from './chrome.js';
import { KeyboardOwnersProvider, useKeyboardOwner, useKeyboardOwners } from './ownership.js';
import { PointerClip, PointerEnabled, usePointer } from './pointer.js';
import { useTerminalSize } from './size-gate.js';
import { DASHBOARD_THEME } from './theme.js';

const Active = createContext(true);
const FramedControls = createContext(false);
const OverlayPublisher = createContext(null);
const OverlayVisible = createContext(false);
const NavigationLocks = createContext(null);
const BoundedPage = createContext(false);
const RoomForFrames = createContext(true);
const Listed = createContext(true);
const terminalControlCharacters = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;

// False where framed action buttons would crowd out the content they act on.
export const ActionFrames = RoomForFrames.Provider;

// False around a row its list keeps mounted without showing it: it renders nothing and is no Tab stop.
export const RowListed = Listed.Provider;

export function safeText(value) {
  return typeof value === 'string' ? value.replace(terminalControlCharacters, ' ') : value;
}

export function useDashboardActive() {
  return useContext(Active);
}

// True when the page must lay itself out within the terminal height instead of scrolling past it.
export function useBoundedPage() {
  return useContext(BoundedPage);
}

// Nothing under a dialog drawn over the page takes focus, keys or clicks.
export function Enabled({ active, children }) {
  const covered = useContext(OverlayVisible);
  const enabled = useContext(Active) && active && !covered;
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

export function Frame({ page, children }) {
  const { rows } = useTerminalSize();
  const [localOverlay, publish] = useState(null);
  const navigationLocks = useRef(0);
  const [keyboardOwners] = useState(() => new Set());
  const boundedPage = ['browse', 'inventory', 'catalogs'].includes(page);
  return h(
    InkBox,
    {
      flexDirection: 'column',
      height: rows,
      overflow: 'hidden',
    },
    h(
      KeyboardOwnersProvider,
      { value: keyboardOwners },
      h(
        OverlayPublisher.Provider,
        { value: publish },
        h(
          OverlayVisible.Provider,
          { value: Boolean(localOverlay) },
          h(
            NavigationLocks.Provider,
            { value: navigationLocks },
            h(BoundedPage.Provider, { value: boundedPage }, children),
          ),
        ),
      ),
      localOverlay ? h(Overlay, { mode: 'workspace-dialog' }, localOverlay) : null,
    ),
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
  const owners = useKeyboardOwners();
  return () => Boolean(locks?.current || owners?.size);
}

// A dialog owns the input, including one drawn inside the page, such as an inline prompt.
export function useDialogOpen() {
  const locks = useContext(NavigationLocks);
  return () => Boolean(locks?.current);
}

// Only a search field is being edited: as in the legacy TUI, the arrows still move through its results.
export function useSearching() {
  const owners = useKeyboardOwners();
  return () => Boolean(owners?.size) && [...owners].every(({ passesArrows }) => passesArrows);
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
  const { rows, columns } = useTerminalSize();
  if (isInspection(mode) || mode === 'contribution') return h(FullscreenView, { version, rows, Brand }, children);
  return h(CenteredOverlay, { mode, columns, rows }, children);
}

function inventoryFlex(inventory, bounded) {
  if (!inventory) return null;
  // A bounded page takes the height left by the fixed chrome, whatever its content.
  if (bounded) return { flexGrow: 1, flexShrink: 1, flexBasis: 0 };
  return { flexGrow: 1, flexShrink: 1 };
}

function boxLayout(row, label, controls, flush) {
  const direction = row ? { flexDirection: 'row', flexWrap: 'wrap', columnGap: 2 } : { flexDirection: 'column' };
  return {
    ...direction,
    marginTop: controls && !flush ? 1 : 0,
    'aria-label': label,
  };
}

export function Box({ row, label, controls, flush, inventory, maxWidth, children }) {
  const bounded = useBoundedPage();
  const roomForFrames = useContext(RoomForFrames);
  return h(
    InkBox,
    { ...boxLayout(row, label, controls, flush), ...inventoryFlex(inventory, bounded), maxWidth },
    controls === 'details' || controls === 'toolbar'
      ? h(FramedControls.Provider, { value: roomForFrames }, children)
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

function actionStyle(fullWidth, framed, focused, tone) {
  const { semantic } = DASHBOARD_THEME;
  return {
    alignSelf: fullWidth ? 'stretch' : 'flex-start',
    borderStyle: framed ? 'round' : undefined,
    borderColor: focused ? semantic.primary : (tone ?? semantic.muted),
    paddingX: framed ? 1 : 0,
  };
}

function actionLabel(label, shortcut) {
  return `[${safeText(label)}${shortcut ? ` (${shortcut})` : ''}]`;
}

export function Action({ label, onActivate, shortcut, disabled = false, selected = false, fullWidth, tone, children }) {
  const active = useContext(Active) && !disabled;
  const listed = useContext(Listed);
  const framed = useContext(FramedControls);
  const { semantic } = DASHBOARD_THEME;
  const { isFocused } = useFocus({ isActive: active && listed });
  const owners = useKeyboardOwners();
  const hit = usePointer(active, onActivate);
  useInput(
    (input, key) => {
      if (owners?.size) return;
      if ((isFocused && key.return) || (shortcut && input === shortcut)) onActivate?.();
    },
    { isActive: active },
  );
  // Laying out hidden rows would slow every key press in a long list.
  if (!listed) return null;
  return h(
    InkBox,
    { ref: hit, ...actionStyle(fullWidth, framed, isFocused, tone) },
    children
      ? children(isFocused)
      : h(
          InkText,
          { dimColor: disabled, inverse: isFocused, bold: selected, color: selected ? semantic.selected : tone },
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

function fieldInput(input, key, field, { focus, blur }) {
  const { focused, search, value, onChange } = field;
  if (!focused) {
    if (search && input === 'f') focus();
    return;
  }
  if (search && key.return) return blur();
  if (key.escape) return search && onChange('');
  editField(input, key, value, onChange);
}

export function Field({ label, value, onChange }) {
  const active = useContext(Active);
  const id = useId();
  const { isFocused } = useFocus({ isActive: active, id });
  const { focus, disableFocus, enableFocus } = useFocusManager();
  const select = () => focus(id);
  const blur = () => {
    disableFocus();
    enableFocus();
  };
  const search = label === 'Search';
  useKeyboardOwner(isFocused, { close: blur, handlesEscape: false, passesArrows: search });
  const hit = usePointer(active, select);
  useInput(
    (input, key) => fieldInput(input, key, { focused: isFocused, search, value, onChange }, { focus: select, blur }),
    {
      isActive: active,
    },
  );
  if (label === 'Search') {
    const shown = isFocused ? `${safeText(value)}▏` : safeText(value) || 'Search resources…';
    return h(Control, { label, value: shown, focused: isFocused, hit, grow: true });
  }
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
    h(
      InkText,
      { bold: selected, color: selected ? semantic.selectedForeground : undefined },
      `${selected ? '›' : ' '} ${option.label}`,
    ),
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
  const selectedLabel = safeText(choice?.label ?? value);
  if (shortcuts) {
    return h(
      InkBox,
      {
        ref: hit,
        alignSelf: 'flex-start',
        borderStyle: 'round',
        borderColor: isFocused ? DASHBOARD_THEME.semantic.primary : DASHBOARD_THEME.semantic.muted,
        columnGap: 1,
      },
      options.map((option) =>
        h(ScopeChoice, { key: option.value, option, onChange, active, selected: option.value === value }),
      ),
    );
  }
  if (['Kind', 'Catalog', 'License', 'Sort by', 'Client', 'Marketplace'].includes(label)) {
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
  const { focus } = useFocusManager();
  const owners = useKeyboardOwners();
  const hit = usePointer(active, () => focus(id));
  useInput(
    (input, key) => {
      if (!active) return;
      const direct = owners?.size ? -1 : shortcuts?.indexOf(input);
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

function scrollDirection(key, pageKeys) {
  if (pageKeys) return Number(key.pageDown) - Number(key.pageUp);
  return key.shift ? Number(key.downArrow) - Number(key.upArrow) : 0;
}

// Brings the followed line back into view when it moves outside, without stopping the user from scrolling away.
function useFollowedLine(line, viewportHeight, setOffset) {
  useLayoutEffect(() => {
    if (line === undefined || line < 0) return;
    setOffset((offset) => Math.min(line, Math.max(offset, line - viewportHeight + 1)));
  }, [line, viewportHeight, setOffset]);
}

export function ScrollContent({ children, maxHeight, pageKeys, follow, paged }) {
  const active = useDashboardActive();
  const owners = useKeyboardOwners();
  const [offset, setOffset] = useState(0);
  const { rows } = useTerminalSize();
  const content = useRef(null);
  const { height } = useBoxMetrics(content);
  const viewportHeight = maxHeight ?? Math.max(1, rows - 12);
  useFollowedLine(follow, viewportHeight, setOffset);
  const limit = Math.max(0, height - viewportHeight);
  const position = Math.min(offset, limit);
  // Tells the list beside the details whether the page keys are taken.
  if (paged) paged.current = limit > 0;
  const move = (delta) => setOffset(Math.max(0, Math.min(position + delta, limit)));
  const viewport = usePointer(active && limit > 0, move, true);
  useInput(
    (_input, key) => {
      // Page keys belong to the page: they do nothing behind a text editor or an open menu.
      if (pageKeys && owners?.size) return;
      const direction = scrollDirection(key, pageKeys);
      if (direction) move(direction * (pageKeys ? viewportHeight : 1));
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
        contentOffsetY: position,
      },
      h(
        PointerClip,
        { value: { viewport, offset: position } },
        h(InkBox, { ref: content, flexShrink: 0, flexDirection: 'column' }, children),
      ),
    ),
    limit > 0
      ? h(
          InkText,
          { wrap: 'truncate-end' },
          `Scroll: ${pageKeys ? 'PgUp/PgDn' : 'Shift+↑/↓'}, wheel (${position + 1}/${limit + 1})`,
        )
      : null,
  );
}

export function InspectionFrame(props) {
  const { rows } = useTerminalSize();
  // The dashboard art and the dialog frame take ten rows.
  return h(Dialog, { ...props, closeLabel: 'Back to dashboard', maxHeight: rows - 10 });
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
  const owners = useKeyboardOwners();
  useInput((_input, key) => {
    if (key.escape && ![...(owners ?? [])].some(({ handlesEscape }) => handlesEscape)) onClose?.();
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
