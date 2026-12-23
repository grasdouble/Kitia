import { fileURLToPath } from 'node:url';

import { runCli } from '@grasdouble/kitia-cli/command-line';

import manifest from '../package.json' with { type: 'json' };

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
        version,
        clientRoot: fileURLToPath(new URL('../local-web/', import.meta.url)),
      });
    },
  });
}
