// The most characters of one request. In JSON a character takes six bytes at most, and the server reads 1 MiB.
const largest = 128 * 1024;
// Longer than any escape sequence that a terminal sends.
const longestSequence = 64;
const sequence = /\x1b?\x1b(?:\[\[?[0-?]*[ -/]*[@-~]|O[0-9;]*[@-~]|[^[O])/uy;

const isPair = (before, after) => before === '\r' && after === '\n';
const isSurrogatePair = (text, index) => text.codePointAt(index - 1) > 0xffff;

function sequenceAround(text, end) {
  const last = text.lastIndexOf('\x1b', end - 1);
  if (last < 0 || last < end - longestSequence) return end;
  const start = text[last - 1] === '\x1b' ? last - 1 : last;
  sequence.lastIndex = start;
  return sequence.test(text) && sequence.lastIndex > end ? start : end;
}

// Where to cut a text, at `end` or just before: never inside a character, a line break or an escape sequence.
function cutBefore(text, end) {
  if (end >= text.length) return text.length;
  const cut = sequenceAround(text, end);
  return isPair(text[cut - 1], text[cut]) || isSurrogatePair(text, cut) ? cut - 1 : cut;
}

/** What the user typed or pasted, in parts that each fit in a request. They are of similar sizes: a short one at the end could be read as a key. */
export function inputParts(text) {
  const parts = [];
  let rest = text;
  while (rest.length > largest) {
    const end = cutBefore(rest, Math.ceil(rest.length / Math.ceil(rest.length / largest)));
    parts.push(rest.slice(0, end));
    rest = rest.slice(end);
  }
  return [...parts, rest];
}

export const pasteEnd = '\x1b[201~';

/** Whether a paste goes on after these keys, which follow an open paste or not. */
export const leavesPasteOpen = (keys, isOpen) =>
  keys.reduce((open, key) => {
    const [start, end] = [key.lastIndexOf('\x1b[200~'), key.lastIndexOf(pasteEnd)];
    return start === end ? open : start > end;
  }, isOpen);

/** Takes from `keys` the first ones that fit together in a request. */
export function takeRequest(keys) {
  let size = 0;
  const end = keys.findIndex((key) => (size += key.length + 1) > largest + 1);
  return keys.splice(0, end < 0 ? keys.length : Math.max(1, end));
}
