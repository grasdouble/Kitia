import {
  createDashboardMarketplace,
  createDashboardWorkspace,
  restartDashboardCommand,
} from '@grasdouble/kitia-node-adapters/dashboard';

import { createTuiContributionActions } from '../contributions/index.js';
import { drawDashboard } from './session.js';

// Git asks for credentials on the controlling terminal, over the dashboard drawn there. Returns what allows it again.
function silenceGitPrompt() {
  const { GIT_TERMINAL_PROMPT } = process.env;
  process.env.GIT_TERMINAL_PROMPT = '0';
  return () => {
    if (GIT_TERMINAL_PROMPT === undefined) delete process.env.GIT_TERMINAL_PROMPT;
    else process.env.GIT_TERMINAL_PROMPT = GIT_TERMINAL_PROMPT;
  };
}

const endings = ['SIGHUP', 'SIGINT', 'SIGTERM'];

// Keeps the terminal of the process from writing what it is sent, as Ink does while it draws. A signal that ends the
// process gives it back first: nobody else would.
function holdTerminal(stdin) {
  const end = (signal) => {
    hold(false);
    process.kill(process.pid, signal);
  };
  function hold(held) {
    stdin.setRawMode(held);
    for (const signal of endings) process[held ? 'on' : 'off'](signal, end);
  }
  return hold;
}

// Runs the dashboard of the workspace that `options` describe. For a host that draws it elsewhere than on the terminal
// of the process, and applies the update itself: returns the one the user asked for, if any, once nothing is left open.
export async function runDashboardSession(options) {
  const { stdin = process.stdin, stdout = process.stdout, stderr = process.stderr } = options;
  const { signal, titleInterval, titleRest, reportsCursor } = options;
  const allowGitPrompt = silenceGitPrompt();
  const workspace = createDashboardWorkspace(options);
  const { actions, context } = workspace;
  // What the process logs only lands over the dashboard when both use the terminal of the process.
  const patchConsole = stdout === process.stdout;
  const io = { stdin, stdout, stderr, signal, titleInterval, titleRest, reportsCursor, patchConsole };
  if (stdin === process.stdin) io.holdInput = holdTerminal(stdin);
  try {
    await drawDashboard(io, {
      actions,
      marketplace: createDashboardMarketplace(context),
      contributions: createTuiContributionActions(context),
    });
  } finally {
    workspace.close();
    allowGitPrompt();
  }
  return workspace.takeUpdate();
}

export async function runDashboard(options) {
  const { stdout = process.stdout } = options;
  const apply = await runDashboardSession(options);
  if (!apply) return 0;
  stdout.write('Kitia dashboard is closed. Updating Kitia.\n');
  const entry = await apply();
  stdout.write('Kitia is up to date. Restarting the dashboard.\n');
  return restartDashboardCommand(entry, ['dashboard']);
}
