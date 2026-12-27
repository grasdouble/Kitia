import assert from 'node:assert/strict';
import test from 'node:test';

import {
  escape,
  lastFrame,
  openAdd,
  openDashboard,
  press,
  send,
  tab,
  waitFor,
} from '../../__tests__/dashboard-harness.js';
import { fakeClients } from '../../__tests__/fake-clients.js';

const consent = /Confirm native plugin action/;
const plugin = { client: 'claude', id: 'tool@acme', marketplace: 'acme', sourcePath: 'plugins/tool' };

// Opens the install list of a plugin from Add, with Claude selected.
async function fromAdd(t) {
  const PATH = await fakeClients(t, { claude: { markets: ['acme'] } });
  const io = await openAdd(t, 140, 50, { env: { PATH }, resources: [], plugins: [plugin] });
  await send(io, '\r');
  await waitFor(io, /tool · package targets/);
  await send(io, '1');
  await waitFor(io, /4\. Install selected targets/);
  return io;
}

// Opens the install options of an offer from Marketplace.
async function fromOffers(t) {
  const PATH = await fakeClients(t, {
    claude: { markets: ['acme'], offers: ['tool@acme'] },
    approval: { command: 'node configure.js', sha256: 'b'.repeat(64) },
  });
  const io = await openDashboard(t, 140, 50, { env: { PATH } });
  await send(io, 'm');
  await waitFor(io, /No installed native/);
  await send(io, 'a');
  await waitFor(io, /Offer tool@acme/);
  await send(io, 'n');
  await waitFor(io, /3\. Inspect plugin/);
  return io;
}

for (const [origin, open, { list, install, page }] of [
  ['Add', fromAdd, { list: /tool · package targets/, install: '4', page: /ADD FROM CATALOG/ }],
  ['Marketplace offers', fromOffers, { list: /INSTALL OPTIONS/, install: '2', page: /MARKETPLACE OFFERS/ }],
]) {
  test(`Escape closes the plugin install list opened from ${origin}, and only cancels its open consent`, async (t) => {
    const io = await open(t);
    await send(io, install);
    await waitFor(io, consent);
    await send(io, escape);
    assert.doesNotMatch(lastFrame(io), consent);
    assert.match(lastFrame(io), list);

    // Also from a control of the list that has focus.
    await press(io, tab);
    await send(io, escape);
    assert.doesNotMatch(lastFrame(io), list);
    // The page behind it stays open.
    assert.match(lastFrame(io), page);
  });
}

test('Escape in the digest entry of an offer cancels the command and keeps the install list open', async (t) => {
  const io = await fromOffers(t);
  await send(io, '2');
  await waitFor(io, consent);
  await send(io, 'y');
  await waitFor(io, /Type this exact SHA-256 digest/);
  await send(io, 'bbb');
  await send(io, escape);
  assert.doesNotMatch(lastFrame(io), /SHA-256/);
  assert.match(lastFrame(io), /INSTALL OPTIONS/);
  await waitFor(io, /install tool@acme: Cancelled/);
  await send(io, escape);
  assert.doesNotMatch(lastFrame(io), /INSTALL OPTIONS/);
});
