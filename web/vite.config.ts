import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vite';

import { browserInkPlugins } from './browserInkPlugin';

const root = fileURLToPath(new URL('.', import.meta.url));
const require = createRequire(import.meta.url);
const terminalPackage = dirname(require.resolve('@grasdouble/kitia/package.json'));

export default defineConfig({
  root,
  base: '/',
  plugins: browserInkPlugins(),
  resolve: {
    // The browser runs the live dashboard source, not a previous CLI build.
    alias: { '@grasdouble/kitia/src': resolve(terminalPackage, 'src') },
    dedupe: ['ink', 'react', 'react-dom'],
  },
  server: {
    host: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rolldownOptions: {
      input: {
        home: fileURLToPath(new URL('./index.html', import.meta.url)),
        changelog: fileURLToPath(new URL('./changelog/index.html', import.meta.url)),
        demo: fileURLToPath(new URL('./demo/index.html', import.meta.url)),
        'demo-keep': fileURLToPath(new URL('./demo-keep/index.html', import.meta.url)),
      },
    },
  },
});
