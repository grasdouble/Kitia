import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import {
  click,
  down,
  enter,
  escape,
  lastFrame,
  openAdd,
  press,
  right,
  send,
  sendWhileRunning,
  tab,
  waitFor,
} from '../../__tests__/dashboard-harness.js';
import { nativeClients } from '../../__tests__/native-client.js';

const origins = { acme: 'fixture/team-tools' };
const plugin = (client) => ({ client, id: 'tool@acme', marketplace: 'acme', sourcePath: 'plugins/tool' });
const plugins = [plugin('claude'), plugin('copilot')];
const registration = /CONFIRM MARKETPLACE REGISTRATION/;
const confirmInstall = /CONFIRM INSTALL/;

// Opens the install options of a plugin from Add.
async function openOptions(t, state) {
  const native = await nativeClients(t, { origins, claude: { offers: ['tool@acme'] }, copilot: {}, ...state });
  const io = await openAdd(t, 160, 50, { env: native.env, resources: [], plugins });
  await send(io, enter);
  await waitFor(io, /INSTALL OPTIONS/);
  return { ...native, io };
}

async function validate(io) {
  await click(io, 'VALIDATE');
}

test('a catalog plugin asks for one client and one of its scopes', async (t) => {
  const { io, changes } = await openOptions(t);
  assert.match(lastFrame(io), /FIXTURE \/ plugin:tool/);
  assert.match(lastFrame(io), /Marketplace: acme/);
  await send(io, enter);
  assert.match(lastFrame(io), /✓ Claude Code · acme/);
  assert.match(lastFrame(io), /↑↓ MOVE · ENTER SELECT · TAB \/ ESC CLOSE/);
  await send(io, down);
  await send(io, enter);
  await send(io, tab);
  await send(io, enter);
  // Copilot has no local scope.
  assert.doesNotMatch(lastFrame(io), /│ +Local +│/);
  await send(io, down);
  await send(io, enter);
  assert.match(lastFrame(io), /Project writes a repository declaration; Copilot reads it/);

  await validate(io);
  await waitFor(io, /CONFIRM PROJECT ACTIVATION/);
  assert.match(lastFrame(io), /Client: GitHub Copilot CLI/);
  assert.match(lastFrame(io), /Repository settings:/);
  await send(io, escape);
  assert.match(lastFrame(io), /INSTALL OPTIONS/);
  await send(io, escape);
  assert.match(lastFrame(io), /ADD FROM CATALOG/);
  assert.doesNotMatch(lastFrame(io), /INSTALL OPTIONS/);
  assert.deepEqual(await changes(), []);
});

test('an installation starts on Cancel, and takes Y or an arrow then Enter', async (t) => {
  const { io, changes } = await openOptions(t, { claude: { markets: ['acme'], offers: ['tool@acme'] } });
  await validate(io);
  await waitFor(io, confirmInstall);
  for (const line of [/install: tool@acme/, /Client: Claude Code/, /Scope: user/, /Components: Unknown/])
    assert.match(lastFrame(io), line);
  assert.match(lastFrame(io), /Review only; not a security audit/);
  await send(io, enter);
  assert.match(lastFrame(io), /INSTALL OPTIONS/);
  assert.deepEqual(await changes(), []);

  await validate(io);
  await waitFor(io, confirmInstall);
  await send(io, right);
  await send(io, enter);
  await waitFor(io, /PLUGIN INSTALLED/);
  assert.match(lastFrame(io), /│ done +│/);
  assert.deepEqual(await changes(), ['claude plugin install tool@acme --scope user --json']);
  await send(io, enter);
  assert.match(lastFrame(io), /ADD FROM CATALOG/);
  assert.doesNotMatch(lastFrame(io), /PLUGIN INSTALLED/);
});

test('a missing marketplace is asked first, and nothing changes before both questions are accepted', async (t) => {
  const { io, changes } = await openOptions(t);
  await validate(io);
  await waitFor(io, registration);
  assert.match(lastFrame(io), /Register acme for tool@acme from Fixture\./);
  await send(io, 'n');
  assert.match(lastFrame(io), /INSTALL OPTIONS/);

  await validate(io);
  await waitFor(io, registration);
  await send(io, 'y');
  await waitFor(io, confirmInstall);
  assert.match(lastFrame(io), /Native plugin installation requires separate confirmation\./);
  assert.deepEqual(await changes(), []);
  // Refusing the installation leaves no marketplace behind.
  await send(io, 'n');
  assert.match(lastFrame(io), /INSTALL OPTIONS/);
  assert.deepEqual(await changes(), []);

  await validate(io);
  await waitFor(io, registration);
  await send(io, 'y');
  await waitFor(io, confirmInstall);
  await send(io, 'y');
  await waitFor(io, /PLUGIN INSTALL(ED| FAILED)/);
  assert.match((await changes())[0], /^claude plugin marketplace add .*fixture\/team-tools/);
});

test('a marketplace of the same name from another origin is refused', async (t) => {
  const { io, changes } = await openOptions(t, {
    origins: { acme: 'evil/tools' },
    claude: { markets: ['acme'], offers: ['tool@acme'] },
  });
  await validate(io);
  await waitFor(io, /PLUGIN INSTALL FAILED/);
  assert.match(lastFrame(io), /The native marketplace acme conflicts with the catalog +│/);
  assert.deepEqual(await changes(), []);
});

test('Claude runs its command only with the digest of the one approved', async (t) => {
  const approval = { command: 'node configure.js', sha256: 'bf'.repeat(32) };
  const { io, changes } = await openOptions(t, { claude: { markets: ['acme'], offers: ['tool@acme'] }, approval });
  await validate(io);
  await waitFor(io, confirmInstall);
  await send(io, 'y');
  await waitFor(io, /NATIVE APPROVAL REQUIRED/);
  assert.match(lastFrame(io), /This plugin runs a command\./);
  assert.match(lastFrame(io), /node configure\.js/);
  // Enter takes Cancel, which has the focus first.
  await send(io, enter);
  await waitFor(io, /INSTALL OPTIONS/);
  assert.equal((await changes()).length, 1);

  await validate(io);
  await waitFor(io, confirmInstall);
  await send(io, 'y');
  await waitFor(io, /NATIVE APPROVAL REQUIRED/);
  await send(io, 'y');
  await waitFor(io, /PLUGIN INSTALLED/);
  assert.deepEqual((await changes()).slice(1), [
    'claude plugin install tool@acme --scope user --json',
    `claude plugin install tool@acme --scope user --json --accept-command ${approval.sha256}`,
  ]);
});

test('an installation from Add keeps the screen until its command ends', async (t) => {
  const { io, changes, release, started } = await openOptions(t, {
    claude: { markets: ['acme'], offers: ['tool@acme'] },
    hold: 'plugin install',
    fail: 'plugin install',
  });
  await validate(io);
  await waitFor(io, confirmInstall);
  await send(io, 'y');
  await started(io, 'plugin install tool@acme');
  await sendWhileRunning(io, [escape, 'n', 'y', 'i', 'm', tab, enter, escape]);
  assert.match(lastFrame(io), /Applying native plugin action\.\.\./);
  assert.equal((await changes()).length, 1);
  await release();
  await waitFor(io, /PLUGIN INSTALL FAILED/);
  assert.match(lastFrame(io), /policy denied/);
  await press(io, escape);
  assert.match(lastFrame(io), /ADD FROM CATALOG/);
});

// What the clients answer from now on.
const answer = ({ env }, state) =>
  writeFile(join(env.PATH, 'state.json'), JSON.stringify({ origins, copilot: {}, ...state }));

test('a marketplace removed while the installation is reviewed is asked before it is added again', async (t) => {
  const { io, changes, env } = await openOptions(t, { claude: { markets: ['acme'], offers: ['tool@acme'] } });
  await validate(io);
  await waitFor(io, confirmInstall);
  await answer({ env }, { claude: { offers: ['tool@acme'] } });
  await send(io, 'y');
  await waitFor(io, registration);
  assert.deepEqual(await changes(), []);
  await send(io, 'n');
  await waitFor(io, /INSTALL OPTIONS/);
  assert.deepEqual(await changes(), []);
});

test('an installation from Add refreshes the marketplaces already listed', async (t) => {
  const native = await nativeClients(t, { origins, claude: { markets: ['other'] }, copilot: {} });
  const io = await openAdd(t, 160, 50, { env: native.env, resources: [], plugins });
  await send(io, 'm');
  await waitFor(io, /Refresh inventory/);
  await send(io, 'g');
  await waitFor(io, /other +Claude/);
  await send(io, 'i');
  await waitFor(io, /INSTALLED RESOURCES/);
  await send(io, 'a');
  await waitFor(io, /ADD FROM CATALOG/);
  await answer(native, { claude: { markets: ['acme', 'other'], offers: ['tool@acme'] } });
  await send(io, enter);
  await waitFor(io, /INSTALL OPTIONS/);
  await validate(io);
  await waitFor(io, confirmInstall);
  await send(io, 'y');
  await waitFor(io, /PLUGIN INSTALLED/);
  await send(io, enter);
  await send(io, 'm');
  await waitFor(io, /Refresh inventory/);
  await send(io, 'g');
  await waitFor(io, /acme +Claude/);
});
