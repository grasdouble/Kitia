import { FitAddon } from '@xterm/addon-fit';
import { UnicodeGraphemesAddon } from '@xterm/addon-unicode-graphemes';
import { Terminal } from '@xterm/xterm';

import '@xterm/xterm/css/xterm.css';
import './style.css';
import { createConnection } from './connection.js';
import { handleClipboardKeys } from './copy.js';
import { fitTerminal } from './fit.js';
import { askToOpen } from './link.js';
import { showNotice } from './notice.js';
import { handleReloadKeys } from './reload.js';
import { theme } from './theme.js';

function openTerminal(container) {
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
  fitTerminal(terminal, () => fit.proposeDimensions());
  new ResizeObserver(() => fitTerminal(terminal, () => fit.proposeDimensions())).observe(container);
  handleClipboardKeys(terminal);
  terminal.focus();
  return terminal;
}

async function showDashboard(container, secret) {
  const connection = createConnection(secret);
  const terminal = openTerminal(container);
  terminal.onData((keys) => connection.type(keys));
  terminal.onResize(({ cols, rows }) => connection.resize({ columns: cols, rows }));
  const reason = await connection.attach(
    { columns: terminal.cols, rows: terminal.rows },
    (output) => new Promise((drawn) => terminal.write(output, drawn)),
  );
  terminal.options.disableStdin = true;
  showNotice(container, reason);
}

handleReloadKeys();
const container = document.getElementById('terminal');
const secret = location.hash.slice(1);
if (secret) void showDashboard(container, secret);
else showNotice(container, 'private');
