import { useInput, usePaste, useStdin } from 'ink';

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

/**
 * Keeps every paste of the dashboard apart from the keys, so that a pasted text never answers a question nor starts an
 * action. The terminal has to support it, as almost all do. A field takes pastes with `usePastedText`.
 */
export function usePastesApart() {
  const { isRawModeSupported } = useStdin();
  usePaste(() => {}, { isActive: isRawModeSupported });
}

/** Gives a pasted text to a field while `isActive`. Only its line breaks and its tabs are kept of the control characters. */
export function usePastedText(handler, options) {
  usePaste((text) => {
    const kept = text.replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n\t]/gu, '');
    if (kept) handler(kept);
  }, options);
}

// A pasted text in a field of one line.
export const onOneLine = (text) => text.trim().replace(/\s*[\n\t]\s*/g, ' ');
