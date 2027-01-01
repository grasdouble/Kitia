import './style.css';
import { createConnection } from './connection.js';
import { showNotice } from './notice.js';
import { handleReloadKeys } from './reload.js';
import { openTerminal } from './terminal.js';

async function showDashboard(container, secret) {
  const connection = createConnection(secret, { onInputLost: () => showNotice(container, 'input') });
  const terminal = openTerminal(container);
  terminal.focus();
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
