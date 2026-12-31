import { FitAddon } from '@xterm/addon-fit';
import { UnicodeGraphemesAddon } from '@xterm/addon-unicode-graphemes';
import { Terminal } from '@xterm/xterm';

import '@xterm/xterm/css/xterm.css';
import './link.css';
import { handleClipboardKeys } from './copy.js';
import { fitTerminal } from './fit.js';
import { askToOpen } from './link.js';
import { handlePastes } from './paste.js';
import { reportCursorOnceShown } from './shown.js';
import { theme } from './theme.js';

// The terminal that shows the dashboard in a page, wherever its output comes from. It follows the size of `container`,
// and leaves nothing behind once it is disposed of.
export function openTerminal(container) {
  const terminal = new Terminal({
    // Ink ends its lines as a program does, and leaves the carriage return to the terminal.
    convertEol: true,
    scrollback: 0,
    // Frames meet only when lines touch.
    lineHeight: 1,
    fontFamily: 'Menlo, Consolas, "DejaVu Sans Mono", "Liberation Mono", monospace',
    // The dashboard uses the mouse. As in a terminal, Shift selects text instead, and Option on macOS.
    macOptionClickForcesSelection: true,
    allowProposedApi: true,
    linkHandler: { activate: (_event, address) => askToOpen(address) },
    theme,
  });
  const fit = new FitAddon();
  terminal.loadAddon(fit);
  // Ink counts two columns for an emoji, also when it is made of several. xterm.js does it with this only.
  terminal.loadAddon(new UnicodeGraphemesAddon());
  terminal.open(container);
  // A line that is still too long, because the two do not agree on a character, must not push the others down.
  terminal.write('\x1b[?7l');
  // Out of the page, or hidden in it, the terminal keeps its size.
  const measure = () => (container.clientWidth ? fit.proposeDimensions() : undefined);
  fitTerminal(terminal, measure);
  const observer = new ResizeObserver(() => fitTerminal(terminal, measure));
  observer.observe(container);
  terminal.loadAddon({ activate() {}, dispose: () => observer.disconnect() });
  terminal.loadAddon({ activate() {}, dispose: handlePastes(container, terminal) });
  handleClipboardKeys(terminal);
  reportCursorOnceShown(terminal);
  return terminal;
}
