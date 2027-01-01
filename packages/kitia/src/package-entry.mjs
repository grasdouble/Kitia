import { fileURLToPath } from 'node:url';

import { runCli } from '@grasdouble/kitia-cli/command-line';

import manifest from '../package.json' with { type: 'json' };

// Milliseconds between two colors of the title in the browser. Each one is a whole frame to draw, send and draw again.
const browserTitleInterval = 500;

// The colors of the dashboard are chosen once, when it is loaded, from the terminal of the process. The browser draws
// all of them, whatever that terminal is.
async function loadBrowserDashboard() {
  const { FORCE_COLOR } = process.env;
  process.env.FORCE_COLOR = '3';
  try {
    return await import('@grasdouble/kitia-tui/dashboard');
  } finally {
    if (FORCE_COLOR === undefined) delete process.env.FORCE_COLOR;
    else process.env.FORCE_COLOR = FORCE_COLOR;
  }
}

export function main(args = process.argv.slice(2)) {
  const version = manifest.version;
  return runCli(args, {
    version,
    launchDashboard: async ({ target }) => {
      const { runDashboard } = await import('@grasdouble/kitia-tui/dashboard');
      return runDashboard({ project: target, version });
    },
    launchWeb: async (openBrowser) => {
      const { runLocalWeb } = await import('@grasdouble/kitia-local-web/server');
      return runLocalWeb({
        openBrowser,
        clientRoot: fileURLToPath(new URL('../local-web/', import.meta.url)),
        runSession: async (io) => {
          const { runDashboardSession } = await loadBrowserDashboard();
          // The terminal of the page always reports its cursor, even late.
          return runDashboardSession({ ...io, version, titleInterval: browserTitleInterval, reportsCursor: true });
        },
      });
    },
  });
}
