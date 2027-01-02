import { PassThrough, Transform } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';

import { measureElement } from 'ink';
import { createContext, createElement, useContext, useLayoutEffect, useRef } from 'react';

import { useKeyboardOwners } from './ownership.js';
import { cursorReport, partialReport as partialCursorReport } from './shown-frames.js';
import { isTooSmall } from './size-gate.js';

const Pointer = createContext(null);
const Clip = createContext(null);
const prefix = '\x1b[<';
const report = /^\x1b\[<(\d{1,5});(\d{1,5});(\d{1,5})([Mm])/;
const partialReport = /^\x1b\[<\d{0,5}(?:;\d{0,5}){0,2}$/;
// What goes on until the end of a report of the terminal, and is no key without it.
const isPartialReport = (text) => partialReport.test(text) || partialCursorReport.test(text);
// The keys in a text: an escape sequence, a key with Alt, an erase, or a run of plain text, which a paste keeps whole.
// Some terminals send Alt with an arrow as an Escape before its sequence: the two stay together.
const keyPresses =
  /\x1b?\x1b\[\[[A-E]|\x1b?\x1b\[[0-?]*[ -/]*[@-~]|\x1b?\x1bO[ -~]|\x1b[^\x1b[O]|[\x7f\b]|\x1b?[^\x1b\x7f\b]+|\x1b/gu;

export const PointerProvider = Pointer.Provider;
export const PointerClip = Clip.Provider;

export function PointerEnabled({ active, children }) {
  const regions = useContext(Pointer);
  return createElement(PointerProvider, { value: active ? regions : null }, children);
}

function within({ x, y, width, height }, column, row) {
  return column >= x && row >= y && column < x + width && row < y + height;
}

// A report with Shift, Alt or Ctrl is not here: terminals keep it for shortcuts such as the selection of text.
const gestures = { M: { 64: -1, 65: 1 }, m: { 0: 0, 3: 0 } };

function claimed(handles, column, row, wheel) {
  for (const handle of handles) if (handle(column, row, wheel)) return true;
  return false;
}

function dispatch(regions, button, column, row, end) {
  const wheel = gestures[end][button];
  if (wheel === undefined) return;
  // Layers are drawn over the page, so they see the pointer before the controls under them.
  if (!claimed(regions.layers, column, row, wheel)) claimed(regions.controls, column, row, wheel);
}

function scanMouse(input, emit, onReport) {
  let start = 0;
  let cursor = 0;
  for (let marker = input.indexOf('\x1b'); marker !== -1; marker = input.indexOf('\x1b', cursor)) {
    const remainder = input.slice(marker);
    const match = report.exec(remainder);
    if (match) {
      emit(input.slice(start, marker));
      onReport(Number(match[1]), Number(match[2]) - 1, Number(match[3]) - 1, match[4]);
      start = marker + match[0].length;
      cursor = start;
      continue;
    }
    if (prefix.startsWith(remainder) || pasteStart.startsWith(remainder) || isPartialReport(remainder)) {
      emit(input.slice(start, marker));
      return remainder;
    }
    cursor = marker + 1;
  }
  emit(input.slice(start));
  return '';
}

// A held key or a slow link delivers several keys at once. Each must act on the screen the previous one left: React
// renders before the next turn of the event loop, and what it adds listens one turn later.
function createTurns() {
  const actions = [];
  let busy = false;
  const next = () => {
    const action = actions.shift();
    busy = Boolean(action);
    if (!busy) return;
    action();
    setImmediate(() => setImmediate(next));
  };
  return {
    add(action) {
      actions.push(action);
      if (!busy) next();
    },
    clear() {
      actions.length = 0;
    },
  };
}

// While the dashboard is hidden its input is dropped, never queued; only quitting gets through, as Ctrl+C.
function keysFor(text, hidden) {
  if (!hidden) return text;
  return text === 'q' || text === '\x03' ? '\x03' : '';
}

const pasteStart = '\x1b[200~';
const pasteEnd = '\x1b[201~';
const escapeSequences = /\x1b(?:\[[0-?]*[ -/]*[@-~])?/g;
// Escape and Ctrl+C, pressed alone: they leave a paste whose end does not come. A lone Escape can also be the first byte
// of the end mark, for as long as it can start any other sequence.
const leaving = new Set(['\x1b[27u', '\x03']);
const loneEscapes = /^\x1b+$/;
// How long a sequence can take to go on.
const sequencePatience = 25;
// How long the input is silent before the text of a paste is given up, and then again before the input is read as keys.
// Meanwhile what comes is dropped: it can be the rest of the paste.
const pastePatience = 5000;

// Where the paste ends in a text, or -1. A copied text can hold the mark too: only the last one, before another paste, is
// the terminal's.
function pasteEndIn(text) {
  const [first] = text.split(pasteStart, 1);
  return first.lastIndexOf(pasteEnd);
}

// Collects a pasted text, which can arrive in many parts, and gives it whole to `onPaste`.
function createPasteReader(onPaste) {
  // Undefined out of a paste, and null in one whose text is given up.
  let parts;
  let tail = '';
  function open() {
    parts = [];
    tail = '';
  }
  function finish(text, joined, end) {
    const whole = parts && parts.join('') + text;
    parts = undefined;
    if (whole) onPaste(whole.slice(0, whole.length - joined.length + end));
    return joined.slice(end + pasteEnd.length);
  }
  return {
    open,
    isOpen: () => parts !== undefined,
    close: () => (parts = undefined),
    // Gives the text up first, then the paste.
    waitedFor: () => (parts = parts ? null : undefined),
    // Returns what follows the paste, or nothing while it goes on.
    read(text) {
      const joined = tail + text;
      const end = pasteEndIn(joined);
      if (end >= 0) return finish(text, joined, end);
      const next = joined.indexOf(pasteStart);
      if (next >= 0) {
        // The end of this one is lost.
        open();
        return joined.slice(next + pasteStart.length);
      }
      parts?.push(text);
      tail = joined.slice(1 - pasteEnd.length);
      return '';
    },
  };
}

function inputDecoder({ onReport, onCursor, onKey, hidden, turns }) {
  const decoder = new StringDecoder('utf8');
  let pending = '';
  let timer;
  let output;
  const reset = () => clearTimeout(timer);
  const push = (text) =>
    turns.add(() => {
      onKey();
      output.push(text);
    });
  const emit = (text) => keysFor(text, hidden()).match(keyPresses)?.forEach(push);
  const point = (...gesture) => turns.add(() => onReport(...gesture));
  // It goes on between its marks: Ink reads it apart from the keys. The escape sequences of a copied text would end it.
  const paste = createPasteReader((text) => {
    if (!hidden()) push(pasteStart + text.replace(escapeSequences, '') + pasteEnd);
  });

  // Returns the end of the text when it can be the start of a longer sequence.
  function read(text) {
    if (paste.isOpen() && loneEscapes.test(text)) return text;
    if (leaving.has(text)) paste.close();
    let rest = text;
    while (rest) {
      if (paste.isOpen()) {
        rest = paste.read(rest);
        continue;
      }
      const start = rest.indexOf(pasteStart);
      if (start < 0) return scanMouse(rest, emit, point);
      emit(scanMouse(rest.slice(0, start), emit, point));
      paste.open();
      rest = rest.slice(start + pasteStart.length);
    }
    return '';
  }

  // The start of a sequence that did not go on is a key, unless only a report starts like it.
  function flush() {
    if (!isPartialReport(pending)) emit(pending);
    pending = '';
  }

  function expire() {
    flush();
    paste.close();
  }

  // Takes the reports of the cursor out of the text, even out of a paste that goes on. Each one waits for its turn, behind
  // the keys that came before.
  function readAround(text) {
    let rest = text;
    for (let match = cursorReport.exec(rest); match; match = cursorReport.exec(rest)) {
      const [report, column] = match;
      pending = read(rest.slice(0, match.index));
      if (!paste.isOpen()) flush();
      turns.add(() => onCursor(Number(column)));
      rest = pending + rest.slice(match.index + report.length);
    }
    pending = read(rest);
  }

  function waitForPaste() {
    paste.waitedFor();
    if (paste.isOpen()) timer = setTimeout(waitForPaste, pastePatience);
  }

  return new Transform({
    transform(chunk, _encoding, done) {
      output = this;
      const text = decoder.write(chunk);
      // Only what is typed or pasted tells that a paste goes on.
      const goesOn = pending || text.replace(cursorReport, '');
      if (goesOn) reset();
      readAround(pending + text);
      if (!goesOn) return done();
      if (pending) timer = setTimeout(expire, sequencePatience);
      else if (paste.isOpen()) timer = setTimeout(waitForPaste, pastePatience);
      done();
    },
    flush(done) {
      turns.add(done);
    },
    destroy(error, done) {
      reset();
      turns.clear();
      done(error);
    },
  });
}

const isWheel = (button) => button >= 64;

// A click is taken when the button is released. `drop` leaves out the ones that have begun, if any: some terminals do not
// tell that a button is pressed.
function createPress() {
  const held = new Set();
  const dropped = new Set();
  return {
    drop: () => held.forEach((button) => dropped.add(button)),
    // Whether a report of the mouse is to be read: the wheel, or the end of a click.
    takes(button, end) {
      if (isWheel(button)) return true;
      if (end === 'M') {
        held.add(button);
        dropped.delete(button);
        return false;
      }
      held.delete(button);
      return !dropped.delete(button);
    },
  };
}

// `onCursor` gets the column of each report of the cursor. `onActivity` is told of each key, paste and click that is not
// dropped because the dashboard is hidden, whether or not something takes it. The wheel is not one of them.
export function createTerminalPointer(stdin, stdout, frame, onCursor = () => {}, onActivity = () => {}) {
  const turns = createTurns();
  const regions = { layers: new Set(), controls: new Set() };
  const hidden = () => isTooSmall(stdout);
  const press = createPress();
  const onReport = (button, column, row, end) => {
    if (!isWheel(button) && !hidden()) onActivity();
    if (!press.takes(button, end)) return;
    if (!frame.current || hidden()) return;
    const overflow = Math.max(0, measureElement(frame.current).height - (stdout.rows || 24));
    dispatch(regions, button, column, row + overflow, end);
  };
  const transport = inputDecoder({ onReport, onCursor, onKey: onActivity, hidden, turns });
  const input = new PassThrough();
  input.isTTY = true;
  input.setRawMode = (mode) => stdin.setRawMode(mode);
  input.ref = () => stdin.ref?.();
  input.unref = () => stdin.unref?.();
  const onError = (error) => input.destroy(error);
  stdin.once('error', onError);
  stdin.pipe(transport).pipe(input);
  stdout.write('\x1b[?1000h\x1b[?1006h');
  return {
    input,
    regions,
    // Runs an action once the keys and clicks received so far have acted.
    received: turns.add,
    // A click that has begun is not one on what is shown from now on.
    dropPress: press.drop,
    close() {
      stdout.write('\x1b[?1006l\x1b[?1000l');
      stdin.off('error', onError);
      stdin.unpipe(transport);
      transport.destroy();
      input.destroy();
      stdin.pause();
    },
  };
}

// A control inside a scrolled area is hit only where the area's viewport shows it.
function pointedAt(element, clip, column, row) {
  if (clip?.viewport.current && !within(measureElement(clip.viewport.current), column, row)) return false;
  return within(measureElement(element), column, row + (clip?.offset ?? 0));
}

// A click ends what owns the keyboard, unless that is a running operation.
function releaseKeyboard(owners) {
  const held = [...(owners ?? [])];
  if (held.some(({ blocksClicks }) => blocksClicks)) return false;
  for (const { close } of held) close?.();
  return true;
}

// The first control under the pointer takes a gesture, and a control registers before the one around it. A new `action`
// must not register it again: it would come after.
export function usePointer(active, action, scroll = false) {
  const element = useRef(null);
  const latest = useRef(action);
  latest.current = action;
  const enabled = Boolean(active && action);
  const regions = useContext(Pointer);
  const clip = useContext(Clip);
  const owners = useKeyboardOwners();
  useLayoutEffect(() => {
    if (!enabled || !regions) return;
    const hit = (column, row, wheel) => {
      if (!element.current || scroll !== Boolean(wheel)) return false;
      if (!pointedAt(element.current, clip, column, row)) return false;
      if (!wheel && !releaseKeyboard(owners)) return true;
      latest.current(wheel);
      return true;
    };
    regions.controls.add(hit);
    return () => regions.controls.delete(hit);
  }, [enabled, clip, owners, regions, scroll]);
  return element;
}

// A surface drawn over the page. It keeps the clicks and wheel inside it; `onClick` receives the clicked line, `onWheel`
// the direction, and `onOutside` a click elsewhere, which goes no further. Without it, that click reaches the control
// under it.
export function usePointerLayer({ onClick, onWheel, onOutside }) {
  const element = useRef(null);
  const regions = useContext(Pointer);
  useLayoutEffect(() => {
    if (!regions) return;
    const hit = (column, row, wheel) => {
      if (!element.current) return false;
      const box = measureElement(element.current);
      const inside = within(box, column, row);
      if (wheel) {
        if (inside) onWheel?.(wheel);
        return inside;
      }
      if (inside) onClick(row - box.y);
      else onOutside?.();
      return inside || Boolean(onOutside);
    };
    regions.layers.add(hit);
    return () => regions.layers.delete(hit);
  }, [onClick, onWheel, onOutside, regions]);
  return element;
}
