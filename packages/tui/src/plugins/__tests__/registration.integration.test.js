import assert from 'node:assert/strict';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';

import { render } from 'ink';
import { createElement as h } from 'react';

import { waitForOutput } from '../../__tests__/wait-for-output.js';
import { Frame } from '../../dashboard/primitives.js';
import { CatalogPluginInstall } from '../install.js';

const escapes = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;
const origin = 'https://github.com/acme/plugins';

// Opens the install targets of a catalog plugin, already chosen for Claude and Oh My Pi at user scope.
function mount(t, registered, { approval } = {}) {
  const stdin = new PassThrough();
  stdin.isTTY = true;
  stdin.setRawMode = () => {};
  const chunks = [];
  const stdout = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(chunk.toString().replace(escapes, ''));
      callback();
    },
  });
  Object.assign(stdout, { columns: 140, rows: 50, isTTY: true });
  const stderr = new Writable({ write: (_chunk, _encoding, callback) => callback() });
  const changes = [];
  const closed = [];
  const clients = ['claude', 'omp'];
  const marketplaceClients = Object.fromEntries(
    clients.map((client) => {
      const markets = registered[client] ? [{ name: 'acme', source: registered[client] }] : [];
      const adapter = {
        listPlugins: async () => [],
        listMarketplaces: async () => markets,
        async register(source) {
          changes.push([client, 'register', source]);
          markets.push({ name: 'acme', source });
        },
        async installPlugin(id, scope, _source, digest) {
          if (approval && client === 'claude' && digest !== approval.digest) return { ok: false, approval };
          changes.push([client, 'install', id, scope]);
          return { ok: true };
        },
      };
      return [client, adapter];
    }),
  );
  const offers = clients.map((client) => ({
    kind: 'plugin',
    id: 'tool@acme',
    name: 'tool',
    client,
    catalog: 'Team',
    sourceRepository: origin,
    sourceRef: 'a'.repeat(40),
  }));
  const instance = render(
    h(
      Frame,
      {},
      h(CatalogPluginInstall, {
        group: { name: 'tool', offers },
        targets: clients.map((client) => ({ client, id: 'tool@acme', scope: 'user' })),
        marketplaceClients,
        sourceInspection: { inspect: async () => ({ audit: { complete: true, findings: [] } }) },
        onBack: () => closed.push('back'),
      }),
    ),
    { stdin, stdout, stderr, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );
  t.after(() => instance.unmount());
  const frame = () => (chunks.findLast((chunk) => chunk.includes('\n')) ?? '').replace(/\s+/g, ' ');
  const see = (pattern) => waitForOutput({ output: frame }, pattern);
  return { changes, closed, press: (key) => stdin.write(key), see };
}

async function requestInstall(screen) {
  const [, number] = /(\d)\. Install selected targets/.exec(await screen.see(/Install selected targets/));
  screen.press(number);
  await screen.see(/install tool claude:user, omp:user/);
  screen.press('y');
}

test('Add shows the marketplace an install registers, before any change, and a readable result per client', async (t) => {
  const screen = mount(t, { omp: 'evil/plugins' });
  await requestInstall(screen);
  const consent = await screen.see(/marketplace-add acme from https:\/\/github\.com\/acme\/plugins/);
  assert.match(consent, /Registers marketplace acme in Claude Code, to install tool@acme from it\./);
  assert.deepEqual(screen.changes, []);
  screen.press('y');
  const result = await screen.see(/Claude Code · user: Complete · marketplace acme registered/);
  assert.match(result, /Oh My Pi · user: Oh My Pi already has marketplace acme \(evil\/plugins\), which is not acme/);
  assert.deepEqual(screen.changes, [
    ['claude', 'register', origin],
    ['claude', 'install', 'tool@acme', 'user'],
  ]);
});

test('declining a registration in Add leaves that client untouched', async (t) => {
  const screen = mount(t, { omp: 'acme/plugins' });
  await requestInstall(screen);
  await screen.see(/marketplace-add acme from/);
  screen.press('n');
  const result = await screen.see(/Claude Code · user: Cancelled/);
  assert.match(result, /Oh My Pi · user: Complete/);
  assert.deepEqual(screen.changes, [['omp', 'install', 'tool@acme', 'user']]);
});

test('Escape in Add cancels only the open registration or digest prompt, then goes back like Back', async (t) => {
  const approval = { digest: 'f'.repeat(64), command: 'claude plugin install tool@acme' };
  const registering = mount(t, { omp: 'acme/plugins' });
  await requestInstall(registering);
  await registering.see(/marketplace-add acme from/);
  registering.press('\x1b');
  await registering.see(/Claude Code · user: Cancelled Oh My Pi · user: Complete/);
  assert.deepEqual(registering.closed, []);
  registering.press('\x1b');
  await waitForOutput({ output: () => registering.closed.join() }, /^back$/);

  const approving = mount(t, { claude: 'acme/plugins', omp: 'acme/plugins' }, { approval });
  await requestInstall(approving);
  await approving.see(/Type this exact SHA-256 digest/);
  approving.press('fff');
  await approving.see(/fff │/);
  approving.press('\x1b');
  await approving.see(/Claude Code · user: Cancelled Oh My Pi · user: Complete/);
  assert.deepEqual(approving.closed, []);
  assert.deepEqual(approving.changes, [['omp', 'install', 'tool@acme', 'user']]);
  approving.press('\x1b');
  await waitForOutput({ output: () => approving.closed.join() }, /^back$/);
});
