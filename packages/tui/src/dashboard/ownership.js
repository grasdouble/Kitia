import { createContext, useContext, useLayoutEffect } from 'react';

const Owners = createContext(null);

// The value is a set that lives as long as the frame.
export const KeyboardOwnersProvider = Owners.Provider;

export function useKeyboardOwners() {
  return useContext(Owners);
}

// While something owns the keyboard (a text editor, an open menu, an inline prompt), page shortcuts and
// navigation keys are ignored, and a click on a control closes every owner before the control acts.
// `handlesEscape` keeps the surrounding dialog open: the owner consumes Escape itself. `passesArrows` leaves the
// arrows to the list behind, as a search field does. `blocksClicks` also keeps the pointer from every control.
export function useKeyboardOwner(
  owns,
  { close, handlesEscape = true, passesArrows = false, blocksClicks = false } = {},
) {
  const owners = useContext(Owners);
  useLayoutEffect(() => {
    if (!owns || !owners) return;
    const owner = { close, handlesEscape, passesArrows, blocksClicks };
    owners.add(owner);
    return () => owners.delete(owner);
  }, [blocksClicks, close, handlesEscape, owners, owns, passesArrows]);
}
