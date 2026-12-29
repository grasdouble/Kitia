import { useInput } from 'ink';

// Whether a key comes with Alt. Terminals send Alt as an Escape before the key, so Escape and the key right after it can
// be read as one: it must not answer the question that the Escape was closing. Escape pressed twice is still Escape.
export const isAltKey = (key) => key.meta && !key.escape;

// The keys that choose, consent or start an action.
export function useAnswerKeys(handler, options) {
  useInput((input, key) => {
    if (!isAltKey(key)) handler(input, key);
  }, options);
}

// What the up and down arrows ask inside a dialog: -1, 1 or 0. With Shift they scroll the dialog instead.
export function verticalStep({ shift, downArrow, upArrow }) {
  return shift ? 0 : Number(Boolean(downArrow)) - Number(Boolean(upArrow));
}
