import { spawn } from 'node:child_process';
import { once } from 'node:events';

import { createInventoryMigrationAdapter, createSelfUpdateAdapter } from '../maintenance/index.js';

export async function restartDashboardCommand(entry, args) {
  const child = spawn(process.execPath, [entry, ...args], { stdio: 'inherit', windowsHide: true });
  // Ending first would leave the restarted dashboard alone in the terminal.
  const forward = (signal) => child.kill(signal);
  process.on('SIGINT', forward);
  process.on('SIGTERM', forward);
  try {
    const [code] = await once(child, 'close');
    return code ?? 1;
  } finally {
    process.off('SIGINT', forward);
    process.off('SIGTERM', forward);
  }
}

const registry = 'https://registry.npmjs.org/@grasdouble%2Fkitia/latest';
const manualUpdate =
  'Update with your original installer. For one-off runs, use npx --yes @grasdouble/kitia@latest or pnpm dlx @grasdouble/kitia@latest.';

function stableVersion(version) {
  return typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version) ? version.split('.').map(Number) : null;
}

function newerVersion(current, latest) {
  const left = stableVersion(current);
  const right = stableVersion(latest);
  if (!left || !right) return false;
  const index = right.findIndex((component, position) => component !== left[position]);
  return index !== -1 && right[index] > left[index];
}

async function resolveVersion(version, fetch) {
  try {
    const response = await fetch(registry, { signal: AbortSignal.timeout(2500), redirect: 'error' });
    if (!response.ok) return { status: 'unavailable' };
    const { version: latest } = await response.json();
    return newerVersion(version, latest) ? { status: 'update', latest } : { status: 'current' };
  } catch {
    return { status: 'unavailable' };
  }
}

async function withUpdate(available, updater, entry) {
  const { status, latest } = await available;
  if (status !== 'update') return { status };
  try {
    return { status, latest, update: await updater.prepare(entry) };
  } catch {
    return { status: 'unavailable' };
  }
}

export function createDashboardMaintenance({ project, user, version, env, entry, fetch = globalThis.fetch }) {
  // Run from home: a project can select another version or setup of the package manager.
  const updater = createSelfUpdateAdapter({ home: user, env });
  const migration = createInventoryMigrationAdapter();
  let available;
  let check;
  let pending;
  const availableVersion = () => (available ??= resolveVersion(version, fetch));
  const versionStatus = () => (check ??= withUpdate(availableVersion(), updater, entry));
  return {
    // Known before the installation is checked.
    availableVersion,
    async checkVersion() {
      const { update, ...status } = await versionStatus();
      return { ...status, manager: update?.manager, manualUpdate };
    },
    async migrations() {
      return migration.inspectTargets(project, user);
    },
    async requestUpdate() {
      const { update } = await versionStatus();
      if (!update) throw new Error(manualUpdate);
      pending = update.apply;
    },
    takeUpdate() {
      const apply = pending;
      pending = undefined;
      return apply;
    },
  };
}
