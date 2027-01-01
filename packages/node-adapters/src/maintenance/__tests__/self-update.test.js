import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import { createSelfUpdateAdapter } from '../index.js';

const packageName = '@grasdouble/kitia';
const entryPath = join('dist', 'kitia.js');

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'kitia-self-update-adapter-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  return root;
}

async function installedEntry(root, manager = 'npm') {
  const modules = join(root, manager, 'node_modules');
  const packageRoot = join(modules, packageName);
  const entry = join(packageRoot, entryPath);
  await mkdir(dirname(entry), { recursive: true });
  await writeFile(entry, 'fixture entry');
  return { modules, packageRoot, entry };
}

function childProcess() {
  const child = new EventEmitter();
  queueMicrotask(() => child.emit('close', 0, null));
  return child;
}

test('npm self-update verifies the matching global entry and invokes only fixed update arguments', async (t) => {
  const root = await fixture(t);
  const global = await installedEntry(root);
  const calls = [];
  const adapter = createSelfUpdateAdapter({
    platform: 'linux',
    home: root,
    cwd: root,
    execFile: async (file, args) => {
      calls.push([file, args]);
      if (file === 'npm' && args.join(' ') === 'root --global') return { stdout: `${global.modules}\n` };
      if (file === 'pnpm') throw new Error('pnpm is not installed in the fixture');
      throw new Error(`unexpected manager call: ${file} ${args.join(' ')}`);
    },
    spawn(file, args) {
      calls.push([file, args]);
      return childProcess();
    },
  });

  const update = await adapter.prepare(global.entry);
  assert.equal(update.manager, 'npm');
  await update.apply();
  assert.deepEqual(calls.at(-1), ['npm', ['install', '--global', `${packageName}@latest`]]);
});

test('Windows self-update invokes the package manager shim with fixed arguments', async (t) => {
  const root = await fixture(t);
  const global = await installedEntry(root);
  const updates = [];
  const adapter = createSelfUpdateAdapter({
    platform: 'win32',
    env: { ComSpec: 'fixture-cmd.exe' },
    home: root,
    execFile: async (file, args) => {
      if (file === 'fixture-cmd.exe' && args.join(' ') === '/d /s /c npm root --global') {
        return { stdout: `${global.modules}\r\n` };
      }
      throw new Error('No matching global installation');
    },
    spawn(file, args) {
      updates.push([file, args]);
      return childProcess();
    },
  });
  const update = await adapter.prepare(global.entry);
  assert.equal(update?.manager, 'npm');
  await update.apply();
  assert.deepEqual(updates, [['fixture-cmd.exe', ['/d', '/s', '/c', `npm install --global ${packageName}@latest`]]]);
});

test('self-update excludes local and one-off entries even when npm has a matching global package', async (t) => {
  const root = await fixture(t);
  const global = await installedEntry(root);
  const local = await installedEntry(join(root, 'project'));
  const oneOff = await installedEntry(join(root, 'dlx-cache'));
  let mutations = 0;
  const adapter = createSelfUpdateAdapter({
    platform: 'linux',
    home: root,
    cwd: root,
    execFile: async (file, args) => {
      if (file === 'npm' && args.join(' ') === 'root --global') return { stdout: `${global.modules}\n` };
      if (file === 'pnpm') return { stdout: '[]' };
      throw new Error(`unexpected manager call: ${file} ${args.join(' ')}`);
    },
    spawn() {
      mutations += 1;
      return childProcess();
    },
  });

  assert.equal(await adapter.prepare(local.entry), null);
  assert.equal(await adapter.prepare(oneOff.entry), null);
  assert.equal(mutations, 0);
});

test('npm self-update excludes a globally linked checkout', { skip: process.platform === 'win32' }, async (t) => {
  const root = await fixture(t);
  const global = await installedEntry(root);
  const checkout = await installedEntry(join(root, 'checkout'));
  await rm(join(global.modules, packageName), { recursive: true, force: true });
  await mkdir(dirname(join(global.modules, packageName)), { recursive: true });
  await symlink(checkout.packageRoot, join(global.modules, packageName), 'junction');
  let mutations = 0;
  const adapter = createSelfUpdateAdapter({
    platform: 'linux',
    home: root,
    cwd: root,
    execFile: async (file, args) => {
      if (file === 'npm') return { stdout: `${global.modules}\n` };
      if (file === 'pnpm') return { stdout: '[]' };
      throw new Error(`unexpected manager call: ${file} ${args.join(' ')}`);
    },
    spawn() {
      mutations += 1;
      return childProcess();
    },
  });

  assert.equal(await adapter.prepare(checkout.entry), null);
  assert.equal(mutations, 0);
});

test('pnpm self-update requires its global listing and launcher node_modules to identify the same package', async (t) => {
  const root = await fixture(t);
  const global = await installedEntry(root, 'pnpm-global');
  const globalProject = dirname(global.modules);
  const argsSeen = [];
  const adapter = createSelfUpdateAdapter({
    platform: 'linux',
    home: root,
    cwd: root,
    execFile: async (file, args) => {
      if (file === 'npm') throw new Error('npm is not installed in the fixture');
      if (file === 'pnpm' && args.join(' ') === 'list --global --depth=0 --json') {
        return {
          stdout: JSON.stringify([
            {
              path: globalProject,
              dependencies: {
                [packageName]: {
                  from: packageName,
                  path: global.packageRoot,
                  version: '4.2.0',
                  resolved: 'https://registry.npmjs.org/@grasdouble/kitia',
                },
              },
            },
          ]),
        };
      }
      throw new Error(`unexpected manager call: ${file} ${args.join(' ')}`);
    },
    spawn(file, args) {
      argsSeen.push([file, args]);
      return childProcess();
    },
  });

  const update = await adapter.prepare(global.entry);
  assert.equal(update.manager, 'pnpm');
  await update.apply();
  assert.deepEqual(argsSeen, [['pnpm', ['update', '--global', '--latest', packageName]]]);
});

test('self-update rechecks ownership immediately before invoking the manager', async (t) => {
  const root = await fixture(t);
  const global = await installedEntry(root);
  let probes = 0;
  let mutations = 0;
  const adapter = createSelfUpdateAdapter({
    platform: 'linux',
    home: root,
    cwd: root,
    execFile: async (file, args) => {
      if (file === 'npm') {
        probes += 1;
        return { stdout: probes === 1 ? `${global.modules}\n` : `${join(root, 'changed-global')}\n` };
      }
      if (file === 'pnpm') return { stdout: '[]' };
      throw new Error(`unexpected manager call: ${file} ${args.join(' ')}`);
    },
    spawn() {
      mutations += 1;
      return childProcess();
    },
  });

  const update = await adapter.prepare(global.entry);
  await assert.rejects(update.apply(), /could not be verified immediately before update/);
  assert.equal(mutations, 0);
});
test('self-update rejects ambiguous ownership when npm and pnpm both claim the running package', async (t) => {
  const root = await fixture(t);
  const global = await installedEntry(root);
  let mutations = 0;
  const adapter = createSelfUpdateAdapter({
    platform: 'linux',
    home: root,
    cwd: root,
    execFile: async (file, args) => {
      if (file === 'npm') return { stdout: `${global.modules}\n` };
      if (file === 'pnpm') {
        return {
          stdout: JSON.stringify([
            {
              path: dirname(global.modules),
              dependencies: {
                [packageName]: {
                  from: packageName,
                  path: global.packageRoot,
                  version: '4.2.0',
                  resolved: 'https://registry.npmjs.org/@grasdouble/kitia',
                },
              },
            },
          ]),
        };
      }
      throw new Error(`unexpected manager call: ${file} ${args.join(' ')}`);
    },
    spawn() {
      mutations += 1;
      return childProcess();
    },
  });

  assert.equal(await adapter.prepare(global.entry), null);
  assert.equal(mutations, 0);
});
