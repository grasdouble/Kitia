import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { prepareFirstRunGuide } from '@grasdouble/kitia-application/onboarding';

import * as maintenance from '../index.js';

function createAdapter(options) {
  assert.equal(
    typeof maintenance.createOnboardingAdapter,
    'function',
    'maintenance exports the shared onboarding marker adapter',
  );
  return maintenance.createOnboardingAdapter(options);
}

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'kitia-onboarding-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  return root;
}

test('first run persists the legacy marker in the configured Kitia config home', async (t) => {
  const root = await fixture(t);
  const configHome = join(root, 'custom-config');
  const adapter = createAdapter({ env: { KITIA_CONFIG_DIR: configHome }, home: root });

  assert.equal(await adapter.hasSeenOnboarding(), false);
  await adapter.markOnboardingComplete();
  assert.equal(await adapter.hasSeenOnboarding(), true);
  assert.equal(await readFile(join(configHome, 'onboarding-complete'), 'utf8'), '1\n');
});

test('the marker persists across adapter instances and defaults to ~/.config/kitia', async (t) => {
  const root = await fixture(t);
  const home = join(root, 'home');
  const firstLaunch = createAdapter({ env: {}, home });
  const secondLaunch = createAdapter({ env: {}, home });

  assert.equal(await prepareFirstRunGuide({ onboarding: firstLaunch }), true);
  assert.equal(await prepareFirstRunGuide({ onboarding: secondLaunch }), false);
  assert.equal(await secondLaunch.hasSeenOnboarding(), true);
  assert.equal(await readFile(join(home, '.config', 'kitia', 'onboarding-complete'), 'utf8'), '1\n');
});

test('reopening the guide after first run leaves its shared marker unchanged', async (t) => {
  const root = await fixture(t);
  const configHome = join(root, 'config');
  const adapter = createAdapter({ env: { KITIA_CONFIG_DIR: configHome }, home: root });
  assert.equal(await prepareFirstRunGuide({ onboarding: adapter }), true);
  const marker = join(configHome, 'onboarding-complete');
  const before = await readFile(marker);
  const beforeStat = await stat(marker);

  assert.equal(await prepareFirstRunGuide({ onboarding: adapter }), false);
  assert.deepEqual(await readFile(marker), before);
  const afterStat = await stat(marker);
  assert.equal(afterStat.mtimeMs, beforeStat.mtimeMs);
});

test('the onboarding adapter propagates config-home read and marker-write errors', async () => {
  const readFailure = Object.assign(new Error('config home is not readable'), { code: 'EACCES' });
  const readAdapter = createAdapter({
    env: { KITIA_CONFIG_DIR: '/unused' },
    home: '/unused',
    access: async () => {
      throw readFailure;
    },
  });
  await assert.rejects(readAdapter.hasSeenOnboarding(), (error) => error === readFailure);

  const writeFailure = new Error('marker is not writable');
  const writeAdapter = createAdapter({
    env: { KITIA_CONFIG_DIR: '/unused' },
    home: '/unused',
    mkdir: async () => {},
    writeFile: async () => {
      throw writeFailure;
    },
  });
  await assert.rejects(writeAdapter.markOnboardingComplete(), (error) => error === writeFailure);
});
