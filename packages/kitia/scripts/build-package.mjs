import { chmod, copyFile, mkdir } from 'node:fs/promises';
import { builtinModules } from 'node:module';
import { fileURLToPath } from 'node:url';

import { build } from 'vite';

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const externals = new Set([...builtinModules, 'ink', 'react', 'react/jsx-runtime']);
const aliases = {
  '@grasdouble/kitia-cli/command-line': path('../../cli/src/command-line/index.js'),
  '@grasdouble/kitia-tui/dashboard': path('../../tui/src/dashboard/launch.js'),
  '@grasdouble/kitia-local-web/server': path('../../web/src/server/terminal/launch.js'),
};

await build({
  configFile: false,
  logLevel: 'warn',
  root: path('../'),
  publicDir: false,
  resolve: { alias: aliases },
  build: {
    ssr: path('../src/package-entry.mjs'),
    target: 'node26',
    outDir: path('../dist/runtime/'),
    emptyOutDir: true,
    rolldownOptions: {
      external: (id) => id.startsWith('node:') || externals.has(id),
      output: { format: 'es', entryFileNames: 'entry.mjs', chunkFileNames: '[name]-[hash].mjs' },
    },
  },
  ssr: { noExternal: true, external: ['ink', 'react'] },
});

await build({
  configFile: false,
  logLevel: 'warn',
  root: path('../../web/src/client/terminal/'),
  base: '/',
  publicDir: false,
  build: {
    outDir: path('../dist/local-web/'),
    emptyOutDir: true,
    // xterm.js is part of these files, and its license asks for its notice.
    rolldownOptions: { output: { comments: { legal: true } } },
  },
});

const output = path('../dist/kitia.js');
await mkdir(path('../dist/'), { recursive: true });
await copyFile(path('../src/package-bin.cjs'), output);
await chmod(output, 0o755);
