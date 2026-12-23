import { PassThrough, Transform } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';

import { measureElement } from 'ink';
import { createContext, createElement, useContext, useLayoutEffect, useRef } from 'react';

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

function dispatch(regions, button, column, row, end) {
  const wheel = gestures[end][button & ~28];
  if (wheel === undefined) return;
  for (const handle of regions) if (handle(column, row, wheel)) return;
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

function inputDecoder(onReport) {
  const decoder = new StringDecoder('utf8');
  let pending = '';
  let timer;
  const reset = () => clearTimeout(timer);
  return new Transform({
    transform(chunk, _encoding, done) {
      reset();
      pending = scanMouse(pending + decoder.write(chunk), (text) => this.push(text), onReport);
      if (pending)
        timer = setTimeout(() => {
          if (!pending.startsWith(prefix)) this.push(pending);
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
  const regions = new Set();
  const transport = inputDecoder((button, column, row, end) => {
    if (!frame.current) return;
    const overflow = Math.max(0, measureElement(frame.current).height - (stdout.rows || 24));
    dispatch(regions, button, column, row + overflow, end);
  });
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

export function usePointer(active, action, scroll = false) {
  const element = useRef(null);
  const regions = useContext(Pointer);
  const clip = useContext(Clip);
  useLayoutEffect(() => {
    if (!active || !action || !regions) return;
    const hit = (column, row, wheel) => {
      if (!element.current || scroll !== Boolean(wheel)) return false;
      if (clip?.viewport.current && !within(measureElement(clip.viewport.current), column, row)) return false;
      if (!within(measureElement(element.current), column, row + (clip?.offset ?? 0))) return false;
      action(wheel);
      return true;
    };
    regions.add(hit);
    return () => regions.delete(hit);
  }, [active, action, clip, regions, scroll]);
  return element;
}
