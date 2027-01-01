import { openTerminal } from '@grasdouble/kitia-local-web/terminal';
import { drawDashboard } from '@grasdouble/kitia-tui/dashboard-session';
import { version } from '@grasdouble/kitia/package.json';
import { Readable, Writable } from 'readable-stream';

import { createDemoHost } from './demoHost.ts';

// Milliseconds between two colors of the title, as in `kitia web`: each one is a whole frame to draw.
const titleInterval = 500;

export interface DemoTerminal {
  type(keys: string): void;
  focus(): void;
  /** Settles once the user has left the dashboard, or fails with what stopped it. */
  ended: Promise<void>;
}

/** Runs the dashboard over the samples of the demo, in a terminal of its own that ends with it or with `signal`. */
export async function openDemo(container: HTMLElement, signal: AbortSignal): Promise<DemoTerminal> {
  const host = await createDemoHost(version);
  signal.throwIfAborted();
  const frame = container.appendChild(document.createElement('div'));
  frame.style.height = '100%';
  // The next terminal can open before this one has drawn its last frame.
  signal.addEventListener('abort', () => frame.remove(), { once: true });
  const terminal = openTerminal(frame);
  terminal.options.screenReaderMode = true;
  terminal.textarea.setAttribute('aria-label', 'Kitia terminal input');
  container.style.background = terminal.options.theme.background;

  const stdin = Object.assign(new Readable({ read() {} }), { isTTY: true, setRawMode() {}, ref() {}, unref() {} });
  const stdout = Object.assign(
    new Writable({
      decodeStrings: false,
      write: (chunk, _encoding, drawn) => terminal.write(chunk, () => drawn()),
    }),
    { isTTY: true, columns: terminal.cols, rows: terminal.rows },
  );
  terminal.onData((keys: string) => stdin.push(keys));
  terminal.onResize(({ cols, rows }: { cols: number; rows: number }) => {
    Object.assign(stdout, { columns: cols, rows });
    stdout.emit('resize');
  });
  const ended = drawDashboard({ stdin, stdout, stderr: stdout, signal, titleInterval }, host).finally(() => {
    terminal.dispose();
    frame.remove();
  });
  return { type: (keys) => stdin.push(keys), focus: () => terminal.focus(), ended };
}
