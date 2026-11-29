'use strict';

const { mkdtemp, rename, rm, writeFile } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const { chromium } = require('playwright');
const sharp = require('sharp');

const { resources, seedShowcase } = require('./site-showcase-fixture.js');

const assets = path.resolve(__dirname, '../../assets');
const filename = 'local-web-catalog.webp';

async function main() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'kitia-web-screenshot-'));
  try {
    const fixture = await seedShowcase(directory);
    process.env.HOME = fixture.home;
    process.env.USERPROFILE = fixture.home;
    process.env.KITIA_CONFIG_DIR = fixture.config;
    process.env.KITIA_INSTALLED_VERSION = 'unknown';
    await writeFile(path.join(fixture.config, 'onboarding-complete'), '1\n');

    const { startWebSession } = require('@grasdouble/kitia/dist/web/server/session.js');
    const { server, url } = await startWebSession({ project: fixture.project, user: fixture.home });
    try {
      const browser = await chromium.launch();
      try {
        const page = await browser.newPage({
          viewport: { width: 1280, height: 900 },
          locale: 'en-US',
          colorScheme: 'dark',
        });
        page.setDefaultTimeout(10_000);
        await page.goto(url);
        await page.getByRole('button', { name: 'Getting started' }).waitFor();
        await page.getByRole('button', { name: 'Browse resources', exact: true }).click();
        await page.getByText(`${resources.length} of ${resources.length} resources`, { exact: true }).waitFor();
        await page.getByRole('button', { name: 'plan-review', exact: true }).click();
        await page.getByRole('heading', { name: 'plan-review', exact: true }).waitFor();
        await page.getByRole('button', { name: 'Preview / audit', exact: true }).waitFor();
        await page.mouse.move(0, 0);

        const capture = await page.screenshot({ animations: 'disabled' });
        const staging = await mkdtemp(path.join(assets, '.local-web-capture-'));
        try {
          const staged = path.join(staging, filename);
          await sharp(capture).webp({ quality: 85 }).toFile(staged);
          await rename(staged, path.join(assets, filename));
        } finally {
          await rm(staging, { recursive: true, force: true });
        }
      } finally {
        await browser.close();
      }
    } finally {
      await server[Symbol.asyncDispose]();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
  console.log(`Captured ${filename}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
