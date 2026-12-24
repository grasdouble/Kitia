import { PassThrough, Transform } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';

import { measureElement } from 'ink';
import { createContext, createElement, useContext, useLayoutEffect, useRef } from 'react';

import { useKeyboardOwners } from './ownership.js';
import { isTooSmall } from './size-gate.js';

const Pointer = createContext(null);
const Clip = createContext(null);
const prefix = '\x1b[<';
const report = /^\x1b\[<(\d{1,5});(\d{1,5});(\d{1,5})([Mm])/;
const partialReport = /^\x1b\[<\d{0,5}(?:;\d{0,5}){0,2}$/;

export const PointerProvider = Pointer.Provider;
export const PointerClip = Clip.Provider;

export function PointerEnabled({ active, children }) {
  const regions = useContext(Pointer);
  return createElement(PointerProvider, { value: active ? regions : null }, children);
}

function within({ x, y, width, height }, column, row) {
  return column >= x && row >= y && column < x + width && row < y + height;
}

const gestures = { M: { 64: -1, 65: 1 }, m: { 0: 0, 3: 0 } };

function claimed(handles, column, row, wheel) {
  for (const handle of handles) if (handle(column, row, wheel)) return true;
  return false;
}

function dispatch(regions, button, column, row, end) {
  const wheel = gestures[end][button & ~28];
  if (wheel === undefined) return;
  // Layers are drawn over the page, so they see the pointer before the controls under them.
  if (!claimed(regions.layers, column, row, wheel)) claimed(regions.controls, column, row, wheel);
}

function scanMouse(input, emit, onReport) {
  let cursor = 0;
  for (let marker = input.indexOf('\x1b'); marker !== -1; marker = input.indexOf('\x1b', cursor)) {
    if (marker > cursor) emit(input.slice(cursor, marker));
    const remainder = input.slice(marker);
    const match = report.exec(remainder);
    if (match) {
      onReport(Number(match[1]), Number(match[2]) - 1, Number(match[3]) - 1, match[4]);
      cursor = marker + match[0].length;
      continue;
    }
    if (prefix.startsWith(remainder) || partialReport.test(remainder)) return remainder;
    emit('\x1b');
    cursor = marker + 1;
  }
  if (cursor < input.length) emit(input.slice(cursor));
  return '';
}

// While the dashboard is hidden its input is dropped, never queued; only quitting gets through, as Ctrl+C.
function keysFor(text, hidden) {
  if (!hidden) return text;
  return text === 'q' || text === '\x03' ? '\x03' : '';
}

function inputDecoder(onReport, hidden) {
  const decoder = new StringDecoder('utf8');
  let pending = '';
  let timer;
  const reset = () => clearTimeout(timer);
  return new Transform({
    transform(chunk, _encoding, done) {
      reset();
      const emit = (text) => {
        const keys = keysFor(text, hidden());
        if (keys) this.push(keys);
      };
      pending = scanMouse(pending + decoder.write(chunk), emit, onReport);
      if (pending)
        timer = setTimeout(() => {
          if (!pending.startsWith(prefix)) emit(pending);
          pending = '';
        }, 25);
      done();
    },
    destroy(error, done) {
      reset();
      done(error);
    },
  });
}

export function createTerminalPointer(stdin, stdout, frame) {
  const regions = { layers: new Set(), controls: new Set() };
  const hidden = () => isTooSmall(stdout);
  const report = (button, column, row, end) => {
    if (!frame.current || hidden()) return;
    const overflow = Math.max(0, measureElement(frame.current).height - (stdout.rows || 24));
    dispatch(regions, button, column, row + overflow, end);
  };
  const transport = inputDecoder(report, hidden);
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

export function usePointer(active, action, scroll = false) {
  const element = useRef(null);
  const regions = useContext(Pointer);
  const clip = useContext(Clip);
  const owners = useKeyboardOwners();
  useLayoutEffect(() => {
    if (!active || !action || !regions) return;
    const hit = (column, row, wheel) => {
      if (!element.current || scroll !== Boolean(wheel)) return false;
      if (!pointedAt(element.current, clip, column, row)) return false;
      if (!wheel) for (const { close } of owners ?? []) close?.();
      action(wheel);
      return true;
    };
    regions.controls.add(hit);
    return () => regions.controls.delete(hit);
  }, [active, action, clip, owners, regions, scroll]);
  return element;
}

// A surface drawn over the page. It keeps the clicks and wheel inside it; `onClick` receives the clicked line, and
// `onOutside` a click elsewhere, which then reaches the control under it.
export function usePointerLayer({ onClick, onOutside }) {
  const element = useRef(null);
  const regions = useContext(Pointer);
  useLayoutEffect(() => {
    if (!regions) return;
    const hit = (column, row, wheel) => {
      if (!element.current) return false;
      const box = measureElement(element.current);
      const inside = within(box, column, row);
      if (wheel) return inside;
      if (inside) onClick(row - box.y);
      else onOutside();
      return inside;
    };
    regions.layers.add(hit);
    return () => regions.layers.delete(hit);
  }, [onClick, onOutside, regions]);
  return element;
}
