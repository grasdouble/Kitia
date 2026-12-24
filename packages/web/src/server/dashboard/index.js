import { spawn } from 'node:child_process';
import { once } from 'node:events';

import { createDashboardWorkspace, restartDashboardCommand } from '@grasdouble/kitia-node-adapters/dashboard';

import { startDashboardHttp } from './http.js';

function browserCommand(url) {
  if (process.platform === 'win32') return ['rundll32.exe', ['url.dll,FileProtocolHandler', url]];
  return [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
}

function showBrowser(url, stderr) {
  const [command, args] = browserCommand(url);
  const child = spawn(command, args, { stdio: 'ignore', windowsHide: true });
  const reportFailure = () => stderr.write('Could not open the browser automatically. Open the session URL above.\n');
  child.once('error', reportFailure);
  child.once('exit', (code) => {
    if (code !== 0) reportFailure();
  });
  child.unref();
}

export async function launchWeb(options, createRoutes) {
  const { openBrowser, clientRoot, stdout = process.stdout, stderr = process.stderr } = options;
  // Git would ask for credentials on the server's terminal and leave the browser waiting.
  process.env.GIT_TERMINAL_PROMPT = '0';
  const workspace = createDashboardWorkspace(options);
  let apply;
  const session = await startDashboardHttp({
    clientRoot,
    actions: workspace.actions,
    routes: createRoutes(workspace.context),
    onResponse() {
      const update = workspace.takeUpdate();
      if (!update) return;
      apply = update;
      session.server.close();
    },
  });
  const shutdown = () => session.server.close();
  const closed = once(session.server, 'close');
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  try {
    stdout.write(`Kitia web: ${session.url}\nKeep this session URL private. Press Ctrl+C to stop.\n`);
    if (openBrowser) showBrowser(session.url, stderr);
    await closed;
  } finally {
    workspace.close();
    process.off('SIGINT', shutdown);
    process.off('SIGTERM', shutdown);
  }
  if (!apply) return 0;
  stdout.write('Kitia web is closed. Updating Kitia.\n');
  const entry = await apply();
  stdout.write('Kitia is up to date. Starting a new web session.\n');
  return restartDashboardCommand(entry, openBrowser ? ['web'] : ['web', '--no-open']);
}
