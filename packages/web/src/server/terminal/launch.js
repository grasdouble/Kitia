import { restartDashboardCommand } from '@grasdouble/kitia-node-adapters/dashboard';

import { showBrowser } from '../dashboard/browser.js';
import { startDashboardHttp } from '../dashboard/http.js';
import { createTerminalRoute } from './route.js';
import { createTerminalSession } from './session.js';

// Serves the dashboard that `runSession` draws until the user leaves it or stops the server. Returns the update that
// the user asked for, if any, with nothing left open.
async function serveDashboard({ runSession, clientRoot, openBrowser, stdout, stderr }) {
  const session = createTerminalSession(runSession);
  const { server, url } = await startDashboardHttp({ clientRoot, routes: [createTerminalRoute(session)] });
  const stop = () => session.stop();
  // Not `once`: Ink ends the process at a signal that nothing else listens to any more, before the page is told.
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  try {
    stdout.write(`Kitia web: ${url}\nKeep this session URL private. Press Ctrl+C to stop.\n`);
    if (openBrowser) showBrowser(url, stderr);
    return await session.ended;
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    server.close();
    server.closeAllConnections();
  }
}

export async function runLocalWeb({ stdout = process.stdout, stderr = process.stderr, ...options }) {
  const update = await serveDashboard({ ...options, stdout, stderr });
  if (!update) return 0;
  stdout.write('Kitia web is closed. Updating Kitia.\n');
  const entry = await update();
  stdout.write('Kitia is up to date. Starting a new web session.\n');
  return restartDashboardCommand(entry, options.openBrowser ? ['web'] : ['web', '--no-open']);
}
