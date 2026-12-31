import { createContext, useCallback, useContext, useLayoutEffect, useSyncExternalStore } from 'react';

const Owners = createContext(null);

// The value, from `createKeyboardOwners`, is a set that lives as long as the frame.
export const KeyboardOwnersProvider = Owners.Provider;

export function createKeyboardOwners() {
  return Object.assign(new Set(), { listeners: new Set() });
}

// An owner is replaced by deleting and adding it: only what is left afterwards counts.
function announce({ listeners }) {
  queueMicrotask(() => listeners.forEach((listener) => listener()));
}

export function useKeyboardOwners() {
  return useContext(Owners);
}

// The rows of the shortcuts panel of the page, which a wait drawn over the page leaves in view.
const PanelRows = createContext(null);
export const PanelRowsProvider = PanelRows.Provider;
export const usePanelRows = () => useContext(PanelRows);

const owned = (owners) => Boolean(owners?.size);
const searching = (owners) => owned(owners) && [...owners].every(({ passesArrows }) => passesArrows);

function useOwners(read) {
  const owners = useContext(Owners);
  const subscribe = useCallback(
    (listener) => {
      owners?.listeners.add(listener);
      return () => owners?.listeners.delete(listener);
    },
    [owners],
  );
  return useSyncExternalStore(subscribe, () => read(owners));
}

// Whether something owns the keyboard, for what is drawn differently meanwhile.
export const useKeyboardOwned = () => useOwners(owned);

// Whether only a search field does.
export const useSearchEdited = () => useOwners(searching);

export const isSearching = searching;

// While something owns the keyboard (a text editor, an open menu, an inline prompt), page shortcuts and
// navigation keys are ignored, and a click on a control closes every owner before the control acts.
// `handlesEscape` keeps the surrounding dialog open: the owner consumes Escape itself. `passesArrows` leaves the
// arrows to the list behind, as a search field does. `blocksClicks` also keeps the pointer from every control. `unseen`
// tells a question that the user cannot see yet.
export function useKeyboardOwner(
  owns,
  { close, handlesEscape = true, passesArrows = false, blocksClicks = false, unseen = false } = {},
) {
  const owners = useContext(Owners);
  useLayoutEffect(() => {
    if (!owns || !owners) return;
    const owner = { close, handlesEscape, passesArrows, blocksClicks, unseen };
    owners.add(owner);
    announce(owners);
    return () => {
      owners.delete(owner);
      announce(owners);
    };
  }, [blocksClicks, close, handlesEscape, owners, owns, passesArrows, unseen]);
}

// Whether a question is open that the user cannot see yet: no key answers it, but Escape leaves it.
export const isUnseen = (owners) => Boolean(owners) && [...owners].some(({ unseen }) => unseen);

// As in the legacy TUI, the guide does not open from the pages of the native marketplaces.
export function useWithoutGuide() {
  const owners = useContext(Owners);
  useLayoutEffect(() => {
    if (!owners) return;
    owners.withoutGuide = true;
    return () => {
      owners.withoutGuide = false;
    };
  }, [owners]);
}
