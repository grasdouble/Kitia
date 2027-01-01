import {
  Box as InkBox,
  measureElement,
  Text as InkText,
  useApp,
  useBoxMetrics,
  useFocus,
  useFocusManager,
  useInput,
  useStdout,
} from 'ink';
import {
  Children,
  createContext,
  createElement as h,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { onOneLine, useAnswerKeys, usePastedText } from './dialog-keys.js';
import {
  ActiveProvider,
  PageFocus,
  SeparateFocus,
  useActionFocus,
  useDashboardActive,
  useListFocus,
  useMarkedFocus,
  usePagingFocus,
  useRestoredFocus,
} from './focus.js';
import { actionLines, controlWidth, sortWidth, wrapText } from './layout.js';
import {
  createKeyboardOwners,
  isSearching,
  KeyboardOwnersProvider,
  PanelRowsProvider,
  useKeyboardOwner,
  useKeyboardOwners,
} from './ownership.js';
import { PointerClip, PointerEnabled, usePointer } from './pointer.js';
import { safeText } from './safe-text.js';
import { isTooSmall, useTerminalSize } from './size-gate.js';
import { DASHBOARD_THEME } from './theme.js';

const FramedControls = createContext(false);
const OverlayPublisher = createContext(null);
const OverlayVisible = createContext(false);
const NavigationLocks = createContext(null);
const BoundedPage = createContext(false);
// The open dialogs, the last one on top. Ctrl+C belongs to it.
export const OpenDialogs = createContext(null);
// Publishes the message of a wait, drawn over everything else, and tells the dialogs below to step aside.
export const LoadingPublisher = createContext(null);
export const LoadingVisible = createContext(false);
// The rows above the workspace, which a dialog leaves in view where it fits below them.
const PageTop = createContext({ rows: 0 });
const Listed = createContext(true);
// The color and the width of the text of a dialog.
export const DialogText = createContext(null);

// The rows and columns of a details pane, which decide how its actions are drawn.
export const DetailActionsRoom = createContext({ rows: Infinity, width: 80, priorityRows: 0 });

// False around a row its list keeps mounted without showing it: it renders nothing and is no Tab stop.
export const RowListed = Listed.Provider;

export { safeText, useDashboardActive };

// True when the page must lay itself out within the terminal height instead of scrolling past it.
export function useBoundedPage() {
  return useContext(BoundedPage);
}

// Nothing under a dialog drawn over the page takes focus, keys or clicks.
export function Enabled({ active, children }) {
  const covered = useContext(OverlayVisible);
  const enabled = useDashboardActive() && active && !covered;
  useRestoredFocus(enabled);
  return h(ActiveProvider, { value: enabled }, h(PointerEnabled, { active: enabled }, children));
}

export function DashboardOverlay({ children }) {
  const publish = useContext(OverlayPublisher);
  useLayoutEffect(() => {
    publish?.(children);
  }, [publish, children]);
  useLayoutEffect(() => () => publish?.(null), [publish]);
  return publish ? null : children;
}

// Ctrl+C cancels the open dialog, or leaves. While an operation runs nothing can be cancelled, so it leaves too.
function useInterrupt(dialogs) {
  const { exit } = useApp();
  const { stdout } = useStdout();
  useInput((input, key) => {
    if (!key.ctrl || input !== 'c') return;
    const cancel = isTooSmall(stdout) ? undefined : dialogs.current.at(-1)?.cancel;
    if (cancel) cancel();
    else exit();
  });
}

function DialogLayers({ dialogs, top, loading, publishLoading, children }) {
  return h(
    OpenDialogs.Provider,
    { value: dialogs },
    h(
      PageTop.Provider,
      { value: top },
      h(
        LoadingPublisher.Provider,
        { value: publishLoading },
        h(LoadingVisible.Provider, { value: Boolean(loading) }, children),
      ),
    ),
  );
}

// Rows of the title, the tabs, the tallies, the filters, the actions and the scope of each page. The legacy TUI leaves
// the tallies of Add and all the controls of Manage Catalog out.
const pageTops = { inventory: 23, browse: 15, catalogs: 8, marketplace: 18 };

export function usePageTop() {
  return useContext(PageTop).rows;
}

export function useOpenPage() {
  return useContext(PageTop).page;
}

// A page with several views tells the rows above the workspace of the one it shows.
export function usePageTopChange(rows) {
  const { change } = useContext(PageTop);
  useLayoutEffect(() => {
    if (!change) return;
    change(rows);
    return () => change(null);
  }, [change, rows]);
}

const PanelTone = createContext('panel');

// The color of the frames of a page, which the guide changes on the page it presents.
export function usePanelColor() {
  return DASHBOARD_THEME.semantic[useContext(PanelTone)];
}

const Presented = createContext(false);

// Whether the guide presents the page. Manage Catalog marks its rows then, and not its frames.
export const usePresented = () => useContext(Presented);

function PageProviders({ keyboardOwners, panelRows, page, highlighted, children }) {
  return h(
    PanelRowsProvider,
    { value: panelRows },
    h(
      PanelTone.Provider,
      { value: highlighted && page !== 'catalogs' ? 'warning' : 'panel' },
      h(
        Presented.Provider,
        { value: Boolean(highlighted) },
        h(KeyboardOwnersProvider, { value: keyboardOwners }, children),
      ),
    ),
  );
}

export function Frame({ page, highlighted, children }) {
  const { rows } = useTerminalSize();
  const dialogs = useRef([]);
  const [loading, publishLoading] = useState(null);
  const [viewTop, changeTop] = useState(null);
  const rowsAbove = viewTop ?? pageTops[page] ?? 0;
  const top = useMemo(() => ({ rows: rowsAbove, change: changeTop, page }), [page, rowsAbove]);
  useInterrupt(dialogs);
  const [localOverlay, publish] = useState(null);
  const navigationLocks = useRef(0);
  const [keyboardOwners] = useState(createKeyboardOwners);
  const panelRows = useRef(0);
  const boundedPage = ['browse', 'inventory', 'catalogs'].includes(page);
  // A wait or a dialog is drawn over the page from an effect. Without it the page would look ready for one frame.
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => setReady(true), []);
  return h(
    InkBox,
    {
      display: ready ? 'flex' : 'none',
      flexDirection: 'column',
      height: rows,
      overflow: 'hidden',
    },
    h(
      PageProviders,
      { keyboardOwners, panelRows, page, highlighted },
      h(
        OverlayPublisher.Provider,
        { value: publish },
        h(
          OverlayVisible.Provider,
          { value: Boolean(localOverlay) },
          h(
            NavigationLocks.Provider,
            { value: navigationLocks },
            h(
              BoundedPage.Provider,
              { value: boundedPage },
              h(DialogLayers, { dialogs, top, loading, publishLoading }, h(PageFocus, null, children)),
            ),
          ),
        ),
      ),
      localOverlay
        ? h(
            DialogLayers,
            { dialogs, top, loading, publishLoading },
            h(Overlay, { mode: 'workspace-dialog' }, localOverlay),
          )
        : null,
      loading
        ? h(
            PanelRowsProvider,
            { value: panelRows },
            h(DialogLayers, { dialogs, top, loading, publishLoading }, loading),
          )
        : null,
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
  return () => isSearching(owners);
}

function isInspection(mode) {
  return mode === 'local' || mode === 'source';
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

// A dialog places its own frame.
function CenteredOverlay({ columns, rows, children }) {
  return h(
    InkBox,
    {
      position: 'absolute',
      top: 0,
      left: 0,
      width: columns,
      height: rows,
      flexDirection: 'column',
      alignItems: 'center',
    },
    children,
  );
}

export function Overlay({ mode, ready, version, Brand, children }) {
  const { rows, columns } = useTerminalSize();
  const view =
    (isInspection(mode) && ready) || mode === 'contribution'
      ? h(FullscreenView, { version, rows, Brand }, children)
      : h(CenteredOverlay, { columns, rows }, children);
  return h(SeparateFocus, null, view);
}

function inventoryFlex(inventory, bounded) {
  if (!inventory) return null;
  // A bounded page takes the height left by the fixed chrome, whatever its content.
  if (bounded) return { flexGrow: 1, flexShrink: 1, flexBasis: 0 };
  return { flexGrow: 1, flexShrink: 1 };
}

function boxLayout(row, label, controls, flush, gap = 2) {
  const direction = row ? { flexDirection: 'row', flexWrap: 'wrap', columnGap: gap } : { flexDirection: 'column' };
  return {
    ...direction,
    marginTop: controls && !flush ? 1 : 0,
    'aria-label': label,
  };
}

export function Box({ row, label, controls, together, flush, gap, inventory, maxWidth, children }) {
  const bounded = useBoundedPage();
  if (controls === 'details') return h(DetailActions, { together }, children);
  return h(
    InkBox,
    { ...boxLayout(row, label, controls, flush, gap), ...inventoryFlex(inventory, bounded), maxWidth },
    controls === 'toolbar' ? h(FramedControls.Provider, { value: true }, children) : children,
  );
}

const framePadding = 4;
const markerPadding = 2;

// The actions under the details, two by two where they fit, or as many as `together` says. Framed ones take three rows each: they give way to plain
// ones when they would leave too little to the details.
function DetailActions({ together, children }) {
  const { rows, width, priorityRows } = useContext(DetailActionsRoom);
  const listed = useContext(Listed);
  const actions = Children.toArray(children);
  const labels = actions.map(({ props }) => props.label);
  const framed = rows - 3 * actionLines(labels, width, framePadding, together).length >= Math.max(4, priorityRows);
  const lines = actionLines(labels, width, framed ? framePadding : markerPadding, together);
  // Out of sight, the actions stay for their keys.
  if (!listed) return actions;
  return h(
    FramedControls.Provider,
    { value: framed },
    lines.map((line) =>
      h(
        InkBox,
        { key: line[0], gap: 1, flexShrink: 0 },
        line.map((index) => actions[index]),
      ),
    ),
  );
}

export function Text({ children }) {
  const dialog = useContext(DialogText);
  const text = safeText(children);
  if (!dialog || typeof text !== 'string') return h(InkText, { color: dialog?.color }, text);
  return wrapText(text, dialog.width).map((line, index) =>
    h(InkText, { key: index, color: dialog.color }, line || ' '),
  );
}

export function Heading({ children }) {
  return h(InkText, { bold: true, color: useContext(DialogText)?.color }, safeText(children));
}

// A tone is a semantic role, such as `primary` or `danger`.
function toneColor(tone, disabled) {
  const { semantic } = DASHBOARD_THEME;
  if (disabled) return semantic.muted;
  return semantic[tone] ?? tone ?? semantic.neutral;
}

// The marker takes the place of the padding. A control on its own keeps the padding and grows instead.
function framedLabel(label, focused, standalone) {
  if (standalone) return ` ${focused ? '› ' : ''}${label} `;
  return focused ? `› ${label}` : ` ${label} `;
}

function ActionLabel({ label, framed, focused, standalone, selected, color }) {
  const text = safeText(label);
  if (framed) return h(InkText, { color, wrap: 'truncate-end' }, framedLabel(text, focused, standalone));
  return h(
    InkText,
    { bold: selected, color: selected ? DASHBOARD_THEME.semantic.selected : color },
    `${focused ? '› ' : '  '}${text}`,
  );
}

const isActivation = (input, key) => key.return || input === ' ';

// Shift+U updates every skill, and U the selected one.
const ownCapitals = ['U'];

// As in the legacy TUI, a letter works with Shift or Caps Lock too, unless the capital has its own command.
function matchesKey(input, shortcut) {
  if (!shortcut) return false;
  return input === shortcut || (!ownCapitals.includes(input) && input.toLocaleLowerCase() === shortcut);
}

export function Action({ label, onActivate, shortcut, disabled = false, selected = false, standalone = false, tone }) {
  const active = useDashboardActive() && !disabled;
  const listed = useContext(Listed);
  const framed = useContext(FramedControls);
  const owners = useKeyboardOwners();
  const activate = () => {
    if (standalone) focus();
    onActivate?.();
  };
  const hit = usePointer(active, activate);
  const { grouped, isFocused, marked, focus } = useActionFocus(hit, onActivate, {
    enabled: active && listed,
    standalone,
  });
  // Some actions change files without a question, such as the update of every skill.
  useAnswerKeys(
    (input, key) => {
      if (owners?.size) return;
      const chosen = isFocused && !grouped && isActivation(input, key);
      if (chosen || matchesKey(input, shortcut)) activate();
    },
    { isActive: active },
  );
  // Laying out hidden rows would slow every key press in a long list.
  if (!listed) return null;
  const color = toneColor(tone, disabled);
  const frame = framed ? { borderStyle: 'round', borderColor: color, flexShrink: 0 } : null;
  return h(
    InkBox,
    { ref: hit, alignSelf: 'flex-start', ...frame },
    h(ActionLabel, { label, framed, focused: marked, standalone, selected, color }),
  );
}

// The end of a value that is longer than its field, where typing goes.
function fieldEnd(value, width) {
  const characters = [...value];
  return characters.length > width ? `…${characters.slice(-Math.max(0, width - 1)).join('')}` : value;
}

function cutValue(value, width) {
  const characters = [...value];
  return characters.length > width ? `${characters.slice(0, Math.max(0, width - 1)).join('')}…` : value;
}

// The label over a framed value. Without a width the control takes the room left in its row.
export function Control({ label, value: given, focused, hit, width, arrow }) {
  const { semantic } = DASHBOARD_THEME;
  const value = safeText(given);
  const { width: measured } = useBoxMetrics(hit);
  const inner = Math.max(0, (width ?? measured) - framePadding);
  const shown = arrow ? `${cutValue(value, inner - 1)}▾` : fieldEnd(value, inner);
  const sizing = width ? { width, flexShrink: 0 } : { flexGrow: 1, flexShrink: 1, flexBasis: 0 };
  const [labelColor, borderColor] = focused ? [semantic.primary, semantic.primary] : [semantic.label, semantic.muted];
  return h(
    InkBox,
    { ref: hit, flexDirection: 'column', ...sizing },
    h(InkText, { bold: true, wrap: 'truncate-end', color: labelColor }, focused ? `› ${label}` : label),
    h(
      InkBox,
      { borderStyle: 'round', borderColor, paddingX: 1 },
      h(InkText, { color: semantic.label, wrap: 'truncate-end' }, measured || width ? shown : value),
    ),
  );
}

function editField(input, key, value, onChange) {
  if (key.backspace || key.delete) return onChange(value.slice(0, -1));
  if (input && !key.ctrl && !key.meta && !key.return) onChange(value + input);
}

const opensSearch = (input, slash) => matchesKey(input, 'f') || (slash && input === '/');

// `slash` also opens the search with `/`, and then Escape keeps its text, as on the legacy marketplace pages.
function fieldInput(input, key, field, { focus, blur }) {
  const { focused, search, slash, clearable, value, onChange, onClear = () => onChange('') } = field;
  if (!focused) return search && opensSearch(input, slash) ? focus() : undefined;
  if (search && key.return) return blur();
  if (key.escape) return clearable && onClear();
  editField(input, key, value, onChange);
}

// A field with the focus is edited, unless it `rests`: Tab then only marks it, until its key or a click.
function useEdited(isFocused, rests) {
  const [opened, open] = useState(false);
  useEffect(() => {
    if (!isFocused) open(false);
  }, [isFocused]);
  return { edited: isFocused && (opened || !rests), open: () => open(true) };
}

// `onClear` replaces what Escape does to the query.
export function Field({ label, value, onChange, onClear, slash, rests }) {
  const active = useDashboardActive();
  const id = useId();
  const { isFocused } = useFocus({ isActive: active, id });
  const { focus, disableFocus, enableFocus } = useFocusManager();
  const focusList = useListFocus();
  const marked = useMarkedFocus(isFocused);
  const { edited, open } = useEdited(isFocused, rests);
  const select = () => {
    open();
    focus(id);
  };
  const blur = () => {
    disableFocus();
    enableFocus();
    focusList();
  };
  const search = label === 'Search';
  useKeyboardOwner(edited, { close: blur, handlesEscape: false, passesArrows: search });
  const hit = usePointer(active, select);
  useInput(
    (input, key) =>
      fieldInput(
        input,
        key,
        { focused: edited, search, slash, clearable: search && !slash, value, onChange, onClear },
        { focus: select, blur },
      ),
    {
      isActive: active,
    },
  );
  usePastedText((text) => onChange(value + onOneLine(text)), { isActive: active && edited });
  if (label === 'Search') {
    const shown = edited ? `${safeText(value)}▏` : safeText(value) || 'Search resources…';
    return h(Control, { label, value: shown, focused: marked, hit });
  }
  return h(
    InkBox,
    { ref: hit, alignSelf: 'flex-start' },
    h(InkText, { inverse: isFocused }, `${label}: ${safeText(value) || '…'}`),
  );
}

// One half of the switch, with its left border: the whole of it is clickable.
function ScopeChoice({ option, selected, active, first, last, border, onChange }) {
  const hit = usePointer(active, () => onChange(option.value));
  const { semantic } = DASHBOARD_THEME;
  const label = `${selected ? '› ' : '  '}${option.label} `;
  const rule = '─'.repeat(label.length);
  const frame = { color: border };
  const left = first ? '╭│╰' : '┬│┴';
  const right = last ? '╮│╯' : '';
  return h(
    InkBox,
    { ref: hit, flexDirection: 'column' },
    h(InkText, frame, left[0] + rule + right.charAt(0)),
    h(
      InkText,
      frame,
      left[1],
      h(
        InkText,
        {
          bold: selected,
          color: selected ? semantic.selectedForeground : semantic.neutral,
          backgroundColor: selected ? semantic.selected : undefined,
        },
        label,
      ),
      right.charAt(1),
    ),
    h(InkText, frame, left[2] + rule + right.charAt(2)),
  );
}

function ScopeSwitch({ options, value, active, focused, hit, onChange }) {
  const { semantic } = DASHBOARD_THEME;
  const border = focused ? semantic.selected : semantic.muted;
  return h(
    InkBox,
    { ref: hit, alignSelf: 'flex-start', flexShrink: 0 },
    options.map((option, index) =>
      h(ScopeChoice, {
        key: option.value,
        option,
        onChange,
        active,
        border,
        first: index === 0,
        last: index === options.length - 1,
        selected: option.value === value,
      }),
    ),
  );
}

function controlValue(label, value, selectedLabel) {
  return !value && label !== 'Sort by' ? `All ${label.toLowerCase()}s` : selectedLabel;
}

function SelectAppearance({
  label,
  choice,
  value,
  shortcuts,
  options,
  onChange,
  active,
  isFocused,
  hit,
  alone,
  onFocus,
}) {
  const { columns } = useTerminalSize();
  const selectedLabel = safeText(choice?.label ?? value);
  if (shortcuts) {
    const choose = (next) => {
      onFocus();
      onChange(next);
    };
    return h(ScopeSwitch, { options, value, active, focused: isFocused, hit, onChange: choose });
  }
  if (['Kind', 'Catalog', 'License', 'Sort by', 'Client', 'Marketplace'].includes(label)) {
    const arrow = label !== 'Sort by';
    const shown = controlValue(label, value, selectedLabel);
    const width = arrow ? controlWidth(label, shown) : sortWidth(shown, columns, alone);
    return h(Control, { label, value: shown, arrow, width, focused: isFocused, hit });
  }
  return h(
    InkBox,
    { ref: hit, alignSelf: 'flex-start' },
    h(InkText, { bold: isFocused }, `${isFocused ? '› ' : ''}${label}: ${selectedLabel} (←/→)`),
  );
}

function nextOption(options, value, delta) {
  return options[(options.findIndex((option) => option.value === value) + options.length + delta) % options.length];
}

// How far a key moves the choice of a focused control. Enter and Space take the next one, but not on a switch.
function choiceStep(input, key, shortcuts) {
  if (key.leftArrow) return -1;
  return Number(key.rightArrow || (!shortcuts && isActivation(input, key)));
}

// `alone`: the only control beside the search, which gives it a third of the row.
export function Select({ label, options, value, onChange, shortcuts, alone }) {
  const active = useDashboardActive();
  const id = useId();
  const { isFocused } = useFocus({ isActive: active, id });
  const { focus } = useFocusManager();
  const focusList = useListFocus();
  const owners = useKeyboardOwners();
  // The two halves of a switch are places, so its arrows do not wrap.
  const next = (step) => {
    const target = shortcuts ? options.at(step < 0 ? 0 : -1) : nextOption(options, value, step);
    if (!shortcuts || target.value !== value) onChange(target.value);
  };
  const hit = usePointer(active, () => {
    focus(id);
    // As in the legacy TUI, a click on the order takes the next one.
    if (label === 'Sort by') next(1);
  });
  useInput(
    (input, key) => {
      if (owners?.size) return;
      const direct = shortcuts?.indexOf(input);
      if (direct >= 0) {
        focusList();
        return onChange(options[direct].value);
      }
      const step = isFocused ? choiceStep(input, key, shortcuts) : 0;
      if (step) next(step);
    },
    { isActive: active },
  );
  const choice = options.find((option) => option.value === value);
  const onFocus = () => focus(id);
  const state = { active, isFocused: useMarkedFocus(isFocused), hit, onFocus };
  return h(SelectAppearance, { label, choice, value, shortcuts, options, onChange, alone, ...state });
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

const FollowedRow = createContext(null);

// Brings a row of the content into view.
function useFollowedRow(content, viewportHeight, setOffset) {
  return useCallback(
    (element) => {
      if (!content.current || !element) return;
      const row = measureElement(element).y - measureElement(content.current).y;
      setOffset((offset) => Math.max(0, Math.min(row, Math.max(offset, row - viewportHeight + 1))));
    },
    [content, setOffset, viewportHeight],
  );
}

// Keeps the row that holds the choice in view while it changes.
export function useRevealed(element, revealed, change) {
  const reveal = useContext(FollowedRow);
  useEffect(() => {
    if (revealed) reveal?.(element.current);
  }, [change, element, reveal, revealed]);
}

// `silent` leaves the scroll position to the caller, which `onOverflow` tells whether there is more to see.
export function ScrollContent({
  children,
  maxHeight,
  pageKeys,
  keepPages,
  follow,
  paged,
  silent,
  onOverflow,
  background,
}) {
  const active = useDashboardActive();
  const owners = useKeyboardOwners();
  const [offset, setOffset] = useState(0);
  const { rows } = useTerminalSize();
  const content = useRef(null);
  const { height } = useBoxMetrics(content);
  const viewportHeight = maxHeight ?? Math.max(1, rows - 12);
  const reveal = useFollowedRow(content, viewportHeight, setOffset);
  useFollowedLine(follow, viewportHeight, setOffset);
  const limit = Math.max(0, height - viewportHeight);
  const position = Math.min(offset, limit);
  const pages = usePagingFocus();
  useLayoutEffect(() => onOverflow?.(limit > 0, position, limit), [limit, onOverflow, position]);
  // Tells the list beside the details whether the page keys are taken.
  if (paged) paged.current = limit > 0;
  const move = (delta) => setOffset(Math.max(0, Math.min(position + delta, limit)));
  const viewport = usePointer(active && limit > 0, move, true);
  useInput(
    (_input, key) => {
      // Page keys belong to the page: they do nothing behind a text editor or an open menu.
      if (pageKeys && !keepPages && (owners?.size || !pages)) return;
      const direction = scrollDirection(key, pageKeys);
      // A page keeps the last line of the one before.
      if (direction) move(direction * (pageKeys ? Math.max(1, viewportHeight - 1) : 1));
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
        backgroundColor: background,
      },
      h(
        PointerClip,
        { value: { viewport, offset: position } },
        h(
          InkBox,
          { ref: content, flexShrink: 0, flexDirection: 'column' },
          h(FollowedRow.Provider, { value: reveal }, children),
        ),
      ),
    ),
    limit > 0 && !silent
      ? h(
          InkText,
          { wrap: 'truncate-end' },
          `Scroll: ${pageKeys ? 'PgUp/PgDn' : 'Shift+↑/↓'}, wheel (${position + 1}/${limit + 1})`,
        )
      : null,
  );
}
