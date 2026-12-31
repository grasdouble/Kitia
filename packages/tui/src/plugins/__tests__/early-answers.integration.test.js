import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as turn } from 'node:timers/promises';

import {
  click,
  down,
  enter,
  lastFrame,
  locate,
  openAdd,
  openDashboard,
  press,
  right,
  send,
  sendUntil,
  tab,
  type,
  waitFor,
} from '../../__tests__/dashboard-harness.js';
import { nativeClients } from '../../__tests__/native-client.js';

const remove = '\x1b[3~';
const origins = { acme: 'fixture/team-tools' };
const approval = { command: 'node configure.js', sha256: 'bf'.repeat(32) };
const installed = { claude: { markets: ['acme'], plugins: ['tool@acme'] } };
const offered = { claude: { markets: ['acme'], offers: ['tool@acme'] } };
const clicked = (io, text) => {
  const { x, y } = locate(io, text);
  io.stdin.write(`\x1b[<0;${x};${y}M\x1b[<0;${x};${y}m`);
};

async function marketplace(t, state, first) {
  const native = await nativeClients(t, { git: {}, ...state });
  const io = await openDashboard(t, 160, 50, { env: native.env });
  await send(io, 'm');
  await waitFor(io, first ?? /Refresh inventory/);
  return { ...native, io };
}

// The review of the action that many places after Update.
async function managed(t, state, action) {
  const opened = await marketplace(t, { ...installed, ...state }, /› +tool@acme \[claude\]/);
  const { io } = opened;
  await send(io, enter);
  await waitFor(io, /MANAGE PLUGIN/);
  await send(io, enter);
  await press(io, down, action);
  await send(io, enter);
  return { ...opened, ask: () => clicked(io, 'REVIEW') };
}

async function registrations(t, state) {
  const opened = await marketplace(t, state);
  await send(opened.io, 'g');
  await waitFor(opened.io, state.claude.markets ? /› acme/ : /MANAGE MARKETPLACES/);
  return opened;
}

async function offers(t, state) {
  const opened = await marketplace(t, { ...offered, ...state });
  const { io } = opened;
  await send(io, 'a');
  await waitFor(io, /› tool +Claude/);
  await send(io, enter);
  await waitFor(io, /Choose install scope:/);
  return { ...opened, ask: () => io.stdin.write(enter) };
}

async function catalog(t, state) {
  const native = await nativeClients(t, { origins, copilot: {}, ...offered, ...state });
  const plugins = ['claude', 'copilot'].map((client) => ({
    client,
    id: 'tool@acme',
    marketplace: 'acme',
    sourcePath: 'plugins/tool',
  }));
  const io = await openAdd(t, 160, 50, { env: native.env, resources: [], plugins });
  await send(io, enter);
  await waitFor(io, /INSTALL OPTIONS/);
  return { ...native, io, ask: () => clicked(io, 'VALIDATE') };
}

// Accepts the question before the one that is tested.
async function after(opened, question) {
  opened.ask();
  await waitFor(opened.io, question);
  return { ...opened, ask: () => opened.io.stdin.write('y') };
}

const questions = {
  'an uninstallation': {
    open: (t) => managed(t, {}, 3),
    question: /CONFIRM UNINSTALL/,
    runs: /plugin uninstall tool@acme/,
  },
  'a command of Claude, from an update': {
    open: async (t) => after(await managed(t, { approval }, 0), /CONFIRM UPDATE/),
    question: /NATIVE APPROVAL REQUIRED/,
    runs: /--accept-command/,
  },
  'a command of Claude, from the offers': {
    open: async (t) => after(await offers(t, { approval }), /CONFIRM INSTALL/),
    question: /APPROVE NATIVE COMMAND/,
    runs: /--accept-command/,
  },
  'the removal of a marketplace': {
    async open(t) {
      const opened = await registrations(t, { claude: { markets: ['acme'] } });
      return { ...opened, ask: () => opened.io.stdin.write(remove) };
    },
    question: /CONFIRM REMOVE/,
    runs: /marketplace remove acme/,
  },
  'the refresh of a marketplace': {
    async open(t) {
      const opened = await registrations(t, { claude: { markets: ['acme'] } });
      return { ...opened, ask: () => opened.io.stdin.write('r') };
    },
    question: /CONFIRM REFRESH/,
    runs: /marketplace update acme/,
  },
  'the registration of a marketplace': {
    async open(t) {
      const opened = await registrations(t, { claude: {} });
      const { io } = opened;
      await send(io, 'a');
      await waitFor(io, /Marketplace URL, repository or directory/);
      await type(io, 'new/kit');
      await send(io, enter);
      await waitFor(io, /› \[ \] Claude Code/);
      await send(io, ' ');
      await press(io, down, 3);
      await waitFor(io, /› Continue to review/);
      return { ...opened, ask: () => io.stdin.write(enter) };
    },
    question: /CONFIRM REGISTRATION/,
    runs: /marketplace add new\/kit/,
  },
  'an installation from the offers': {
    open: (t) => offers(t),
    question: /CONFIRM INSTALL/,
    runs: /plugin install tool@acme/,
  },
  'an installation from Add': {
    open: (t) => catalog(t),
    question: /CONFIRM INSTALL/,
    runs: /plugin install tool@acme/,
  },
  'a registration from Add': {
    open: (t) => catalog(t, { claude: { offers: ['tool@acme'] } }),
    question: /CONFIRM MARKETPLACE REGISTRATION/,
    next: /CONFIRM INSTALL/,
    runs: /marketplace add/,
  },
  'the installation asked after a registration': {
    open: async (t) =>
      after(await catalog(t, { claude: { offers: ['tool@acme'] } }), /CONFIRM MARKETPLACE REGISTRATION/),
    question: /CONFIRM INSTALL/,
    runs: /marketplace add/,
  },
  'the activation of a plugin for a project': {
    async open(t) {
      const opened = await catalog(t);
      const { io } = opened;
      for (const key of [enter, down, enter, tab, enter, down, enter]) await send(io, key);
      await waitFor(io, /Project writes a repository declaration/);
      return opened;
    },
    question: /CONFIRM PROJECT ACTIVATION/,
    done: /PROJECT ACTIVATION DECLARED/,
  },
};

for (const [name, { open, question, runs, next, done }] of Object.entries(questions))
  for (const [keys, input] of [
    ['Y', 'y'],
    ['an arrow and Enter', `${right}${enter}`],
  ])
    test(`${keys}, held before it is drawn, does not accept ${name}`, async (t) => {
      const { io, changes, ask } = await open(t);
      ask();
      await sendUntil(io, input, question, { pause: turn });
      assert.match(lastFrame(io), question);
      if (runs) assert.doesNotMatch((await changes()).join('\n'), runs);
      // Nothing is marked either: Enter still takes Cancel, and only an answer that follows accepts.
      await send(io, 'y');
      if (next) return waitFor(io, next);
      await waitFor(io, done ?? /COMPLETE|INSTALLED|RESULTS|FAILED/);
      if (runs) assert.match((await changes()).join('\n'), runs);
    });

test('a click made before it is drawn does not accept an uninstallation', async (t) => {
  const { io, changes, ask } = await managed(t, {}, 3);
  ask();
  await waitFor(io, /CONFIRM UNINSTALL/);
  const { x, y } = locate(io, '│ UNINSTALL │');
  await send(io, 'n');
  await click(io, 'REVIEW');
  await waitFor(io, /CONFIRM UNINSTALL/);
  await send(io, 'n');
  clicked(io, 'REVIEW');
  await sendUntil(io, `\x1b[<0;${x + 2};${y}M\x1b[<0;${x + 2};${y}m`, /CONFIRM UNINSTALL/, { pause: turn });
  assert.match(lastFrame(io), /CONFIRM UNINSTALL/);
  assert.deepEqual(await changes(), []);
});
