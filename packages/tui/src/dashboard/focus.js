import { measureElement, useFocus, useFocusManager, useInput } from 'ink';
import {
  createContext,
  createElement as h,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useAnswerKeys } from './dialog-keys.js';
import { useKeyboardOwners } from './ownership.js';

const Active = createContext(true);
const Group = createContext(null);
const List = createContext(null);

export const ActiveProvider = Active.Provider;

export function useDashboardActive() {
  return useContext(Active);
}

// As in the legacy TUI, the control that had the focus stays marked behind a dialog.
export function useMarkedFocus(isFocused) {
  const active = useDashboardActive();
  const marked = useRef(false);
  if (active) marked.current = isFocused;
  return marked.current;
}

// Reading order, wherever the actions are drawn on the page.
function orderedActions(items) {
  return [...items]
    .map(([id, item]) => ({ id, ...item, place: measureElement(item.element.current) }))
    .sort((left, right) => left.place.y - right.place.y || left.place.x - right.place.x);
}

// The actions of a page are one Tab stop, `ActionStop`; without it each one is a stop of its own.
export function PageFocus({ children }) {
  const [items] = useState(() => new Map());
  const [stop, setStop] = useState(null);
  const [current, setCurrent] = useState(null);
  const list = useRef(null);
  const { activeId } = useFocusManager();
  const focused = stop !== null && activeId === stop;
  const group = useMemo(
    () => ({ items, stop, setStop, current, setCurrent, focused }),
    [items, stop, current, focused],
  );
  return h(List.Provider, { value: list }, h(Group.Provider, { value: group }, children));
}

// A dialog has its own controls: they do not join the actions of the page behind it.
export function SeparateFocus({ children }) {
  return h(List.Provider, { value: null }, h(Group.Provider, { value: null }, children));
}

export function useActionFocus(element, activate, { enabled, standalone }) {
  const id = useId();
  const group = useContext(Group);
  const grouped = Boolean(group?.stop) && !standalone;
  const { isFocused, focus } = useFocus({ id, isActive: enabled && !grouped });
  useLayoutEffect(() => {
    if (!grouped || !enabled) return;
    group.items.set(id, { element, activate });
    return () => group.items.delete(id);
  });
  const focused = grouped ? enabled && group.focused && group.current === id : isFocused;
  return { grouped, focus: () => focus(id), isFocused: focused, marked: useMarkedFocus(focused) };
}

// Rendered after the actions of the page and before its list, which gives it the legacy place in the Tab order.
export function ActionStop() {
  const group = useContext(Group);
  return group && h(GroupStop, { group });
}

function GroupStop({ group }) {
  const id = useId();
  const active = useDashboardActive();
  const owners = useKeyboardOwners();
  const { items, setStop, current, setCurrent } = group;
  const { isFocused } = useFocus({ id, isActive: active });
  const index = useRef(0);
  useLayoutEffect(() => {
    setStop(id);
    return () => {
      setStop(null);
      setCurrent(null);
    };
  }, [id, setCurrent, setStop]);
  // The current action can disappear, for example with another selection: its place is then kept. By now every action
  // of this render has registered.
  useEffect(() => {
    if (!isFocused || !items.size) return;
    const actions = orderedActions(items);
    const place = actions.findIndex((action) => action.id === current);
    if (place < 0) setCurrent(actions[Math.min(index.current, actions.length - 1)].id);
    else index.current = place;
  });
  useAnswerKeys(
    (input, key) => {
      if (owners?.size || !items.size) return;
      const actions = orderedActions(items);
      const place = actions.findIndex((action) => action.id === current);
      const step = Number(key.rightArrow) - Number(key.leftArrow);
      if (step) return setCurrent(actions[(place + step + actions.length) % actions.length].id);
      if (key.return || input === ' ') actions[place]?.activate?.();
    },
    { isActive: active && isFocused },
  );
  return null;
}

// The list of a page is its last Tab stop, and has the focus when nothing else does.
export function ListStop({ id }) {
  const active = useDashboardActive();
  const list = useContext(List);
  const { activeId, focus } = useFocusManager();
  // A list drawn outside a page has no other control to share the focus with.
  const shared = active && Boolean(list);
  useFocus({ id, isActive: shared });
  // A page that opens starts from its list, whatever had the focus on the one before.
  const opened = useRef(false);
  useEffect(() => {
    if (!shared || (activeId && opened.current)) return;
    opened.current = true;
    focus(id);
  }, [activeId, focus, id, shared]);
  // Escape only leaves a search. Ink drops the focus of any other control on it, which then goes back where it was.
  const owners = useKeyboardOwners();
  const held = useRef(null);
  useEffect(() => {
    if (activeId) held.current = activeId;
  }, [activeId]);
  useInput((_input, key) => key.escape && !owners?.size && held.current && focus(held.current), { isActive: shared });
  useLayoutEffect(() => {
    if (!list) return;
    list.current = { id, focus: () => focus(id) };
    return () => {
      list.current = null;
    };
  }, [focus, id, list]);
  return null;
}

// Gives the focus back to the list of the page; undefined where there is none.
export function useListFocus() {
  const list = useContext(List);
  return () => list?.current?.focus();
}

// Whether a control other than the list has the focus.
export function useControlFocused() {
  const list = useContext(List);
  const { activeId } = useFocusManager();
  return () => Boolean(activeId) && activeId !== list?.current?.id;
}

// Whether the actions of the page have the focus.
export function useActionsFocused() {
  return Boolean(useContext(Group)?.focused);
}

// As in the legacy TUI, the page keys work from the list and the actions, not from another control.
export function usePagingFocus() {
  const list = useContext(List);
  const group = useContext(Group);
  const { activeId } = useFocusManager();
  return !activeId || !list || activeId === list.current?.id || activeId === group?.stop;
}

// A page gets its focus back when the dialog over it closes.
export function useRestoredFocus(enabled) {
  const { activeId, focus } = useFocusManager();
  const held = useRef(null);
  useEffect(() => {
    if (enabled && held.current) focus(held.current);
  }, [enabled, focus]);
  useEffect(() => {
    if (enabled && activeId) held.current = activeId;
  }, [activeId, enabled]);
}
