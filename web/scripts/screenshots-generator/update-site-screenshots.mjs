import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';

import { seedShowcase } from './showcase.mjs';

// Captures the screenshots of the site from the built Kitia package, as `kitia web` shows it, over sample files. Nothing
// is replaced unless every capture shows what it must.

const require = createRequire(import.meta.url);
const { launchBrowser, openTerminal } = require('@grasdouble/kitia/scripts/browser-terminal.js');
const command = require.resolve('@grasdouble/kitia/dist/kitia.js');
const assets = fileURLToPath(new URL('../../assets/', import.meta.url));

// xterm.js shows it for a moment after another size.
const scrollbar = '.xterm .scrollbar { display: none }';
const size = { width: 1200, height: 940 };
const offline = encodeURIComponent('globalThis.fetch = () => Promise.reject(new Error("offline"))');

// Kitia finds no command to run, neither `git` nor a plugin client, and its own requests fail: it reaches nothing.
function environment({ home, config }) {
  return {
    HOME: home,
    USERPROFILE: home,
    KITIA_CONFIG_DIR: config,
    PATH: home,
    NODE_OPTIONS: `--import=data:text/javascript,${offline}`,
  };
}

async function startKitia(showcase, cleanups) {
  const kitia = spawn(process.execPath, [command, 'web', '--no-open'], {
    cwd: showcase.project,
    env: environment(showcase),
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const closed = once(kitia, 'close');
  cleanups.push(() => {
    kitia.kill('SIGTERM');
    return closed;
  });
  for await (const line of createInterface({ input: kitia.stdout })) {
    const address = /^Kitia web: (\S+)/.exec(line)?.[1];
    if (address) return new URL(address);
  }
  throw new Error('Kitia ended before it printed its address.');
}

// What brings each screen up, and what it must show.
const captures = [
  {
    file: 'terminal-inventory.webp',
    keys: ['ArrowUp', 'ArrowUp'],
    shows: ['INSTALLED RESOURCES', 'Update resource', 'local-testing'],
  },
  { file: 'terminal-add.webp', keys: ['a', 'ArrowUp'], shows: ['ADD FROM CATALOG', '5 results', 'Explain a release'] },
  {
    file: 'local-web.webp',
    keys: ['Escape', 'p'],
    shows: ['SOURCE TREE', 'checklist.md', 'Audit coverage: 4/4', '# Code review'],
  },
];

async function capture(directory, cleanups) {
  const showcase = await seedShowcase(directory);
  const address = await startKitia(showcase, cleanups);
  const context = await launchBrowser({ after: (cleanup) => cleanups.push(cleanup) });
  const { page, press, wait, failures } = await openTerminal(context, address);
  await page.setViewportSize(size);
  await wait('INSTALLED RESOURCES');
  for (const { file, keys, shows } of captures) {
    await press(...keys);
    await wait(shows);
    const picture = await page.screenshot({ style: scrollbar });
    await sharp(picture).webp({ lossless: true, effort: 6 }).toFile(join(directory, file));
  }
  assert.deepEqual(failures, []);
}

const cleanups = [];
const directory = await mkdtemp(join(tmpdir(), 'kitia-site-capture-'));
try {
  await capture(directory, cleanups);
  for (const { file } of captures) {
    await copyFile(join(directory, file), join(assets, file));
    console.log(`Captured web/assets/${file}`);
  }
} finally {
  for (const cleanup of cleanups.reverse()) await cleanup();
  await rm(directory, { recursive: true, force: true });
}
