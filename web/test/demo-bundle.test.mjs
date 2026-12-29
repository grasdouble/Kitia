import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { build } from 'vite';

const root = fileURLToPath(new URL('../../', import.meta.url)).replaceAll('\\', '/');

// Every module of this repository that the site sends to a browser, by its path in the repository.
async function bundledModules() {
  const { output } = await build({
    configFile: fileURLToPath(new URL('../vite.config.mts', import.meta.url)),
    logLevel: 'silent',
    build: { write: false, minify: false },
  });
  return output
    .flatMap(({ modules = {} }) => Object.keys(modules))
    .map((id) => id.replaceAll('\\', '/'))
    .filter((id) => id.startsWith(root) && !id.includes('/node_modules/'))
    .map((id) => id.slice(root.length));
}

test('the site bundles the dashboard of packages/tui, without the legacy application or an adapter for Node', async () => {
  const modules = await bundledModules();
  const from = (...directories) =>
    modules.filter((path) => directories.some((directory) => path.startsWith(directory)));
  assert.deepEqual(from('app/'), []);
  assert.deepEqual(
    from('packages/node-adapters/', 'packages/cli/', 'packages/kitia/src/', 'packages/web/src/server/'),
    [],
  );
  assert.ok(modules.includes('packages/tui/src/dashboard/session.js'), 'the demo draws the dashboard itself');
  assert.ok(modules.includes('packages/web/src/client/terminal/terminal.js'), 'in the terminal of the local Web');
});
