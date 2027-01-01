import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { stripVTControlCharacters } from 'node:util';

import {
  installCatalogOffer,
  readNativePluginInventory,
  reviewCatalogOffer,
} from '@grasdouble/kitia-application/plugins';
import { installationDestinations } from '@grasdouble/kitia-domain/installations';
import { createDashboardMarketplace, createDashboardWorkspace } from '@grasdouble/kitia-node-adapters/dashboard';
import { drawDashboard } from '@grasdouble/kitia-tui/dashboard-session';

import { createDemoHost } from './demoHost.ts';

async function demo() {
  const { actions, marketplace, contributions } = await createDemoHost('1.0.0');
  const installed = async (scope) => (await actions.inventory({ scope })).resources;
  const change = async (request) => {
    const review = await actions.review(request);
    await actions.apply({ token: review.token, confirmed: true });
    return review;
  };
  const find = async (scope, id) => (await installed(scope)).find((resource) => resource.id === id);
  const offered = async (id) => (await actions.browse()).resources.find((resource) => resource.id === id);
  return { actions, marketplace, contributions, installed, change, find, offered };
}

test('every sample resource can be installed everywhere Kitia allows, read there, and uninstalled', async () => {
  const { actions, change, find } = await demo();
  const { resources } = await actions.browse();
  for (const { key, id, kind } of resources) {
    for (const scope of kind === 'instruction' ? ['project'] : ['project', 'user']) {
      if (await find(scope, id)) {
        // An edited copy is only replaced by force, and only removed once it is not edited any more.
        await change({ operation: 'update', id: key, installedId: key, scope, force: true });
        await change({ operation: 'uninstall', id: key, scope });
      }
      const places = installationDestinations({ kind, id }, scope);
      await change({ operation: 'install', id: key, scope, destinations: places.map((place) => place.id) });
      const { status, paths, updateAvailable } = await find(scope, id);
      assert.equal(status, updateAvailable ? 'attention' : 'current', `${scope} ${id}`);
      for (const { path } of places) assert.ok(paths.includes(path), path);
      const { files } = await actions.localInspection({ id: key, scope });
      assert.ok(files.every(({ contents }) => contents.startsWith('---') || contents.startsWith('# ')));
      await change({ operation: 'uninstall', id: key, scope });
      assert.equal(await find(scope, id), undefined);
    }
  }
  const { key } = resources.find(({ kind }) => kind === 'instruction');
  await assert.rejects(
    actions.review({ operation: 'install', id: key, scope: 'user', destinations: ['copilot'] }),
    /Project-only/,
  );
});

test('refreshing a catalog offers the update of what was installed from it', async () => {
  const { actions, change, find } = await demo();
  assert.equal((await find('user', 'planner')).updateAvailable, false);
  await actions.catalogRefresh({ id: 'TEAM' });
  const { key, sourceKey, updateAvailable } = await find('user', 'planner');
  assert.equal(updateAvailable, true);
  const { audit } = await change({ operation: 'update', id: sourceKey, installedId: key, scope: 'user' });
  assert.equal((await find('user', 'planner')).status, 'current');
  assert.equal(audit.analyzed, 0, 'no audit is claimed');
});

test('a repository that the demo does not have says that it was not read', async () => {
  const { actions, offered } = await demo();
  await actions.catalogAdd({
    name: 'Mine',
    url: 'https://github.com/someone/their-tools',
    setup: 'basic',
    entries: [],
  });
  assert.match((await offered('sample-skill')).description, /the demo did not read someone\/their-tools/);
  await assert.rejects(actions.catalogAdd({ name: 'Other', url: 'https://example.com/a/b' }), /HTTPS GitHub URL/);
});

test('a custom catalog only has the paths that it maps', async () => {
  const { actions } = await demo();
  await actions.catalogEdit({ id: 'TOOLKIT', changes: { setup: 'custom', mappings: { skill: ['skills/testing'] } } });
  const { resources, catalogs } = await actions.browse();
  assert.deepEqual(
    resources.filter(({ catalog }) => catalog === 'Toolkit').map(({ id }) => id),
    ['testing'],
  );
  assert.deepEqual(
    catalogs.map(({ name }) => name),
    ['Toolkit'],
  );
});

test('a catalog plugin can be installed in every sample client, also where its marketplace is not registered', async () => {
  const { actions, marketplace } = await demo();
  const { marketplaceClients } = marketplace;
  const { pluginGroups } = await actions.browse();
  for (const offer of pluginGroups[0].offers) {
    const reviews = await reviewCatalogOffer(offer, 'user', { marketplaceClients });
    assert.equal(reviews.length, offer.client === 'omp' ? 2 : 1);
    const { ok, result } = await installCatalogOffer(offer, 'user', { marketplaceClients, confirm: () => true });
    assert.equal(ok, true);
    assert.match(result.message, /^Demo only: .+ was not started/);
  }
  const { plugins, clients } = await readNativePluginInventory(marketplaceClients);
  assert.equal(plugins.filter(({ id }) => id === pluginGroups[0].id).length, 3);
  assert.deepEqual(
    clients.flatMap(({ issues }) => issues),
    [],
  );
});

test('a plugin can be proposed without a directory to read or anything to send', async () => {
  const { contributions } = await demo();
  const request = { kind: 'plugin', client: 'claude', marketplace: 'demo-team', sourceDirectory: '~/my-kit' };
  for (const target of [
    { mode: 'add', destination: 'plugins/my-kit' },
    { mode: 'update', pluginName: 'docs-kit' },
  ]) {
    const proposal = await contributions.review({ ...request, ...target });
    assert.equal(proposal.review.repositoryName, 'grasdouble/demo-team');
    assert.match(proposal.review.files[0].text, /the demo cannot read ~\/my-kit/);
    const { patches } = await contributions.describe(proposal);
    assert.match(patches.get('.claude-plugin/marketplace.json'), /^\+ .*"version": "1\.0\.0"/m);
    const { submitted, pullRequest } = await contributions.submit(proposal, true);
    assert.equal(submitted, true);
    assert.match(pullRequest.url, /^Demo only: no pull request was created/);
  }
});

test('a marketplace that GitHub does not host is registered under its own name, and refused where Kitia refuses it', async () => {
  const { marketplace, contributions } = await demo();
  const { copilot } = marketplace.marketplaceClients;
  for (const source of ['./team-kit', '/tmp/other-kit', 'https://gitlab.com/someone/tools.git']) {
    const { ok } = await copilot.register(source);
    assert.equal(ok, true);
    const market = (await copilot.listMarketplaces()).find((entry) => entry.source === source);
    const [{ plugin }] = await copilot.browseOffers(market.name);
    assert.ok(plugin.description.includes(`the demo did not read ${source}`), plugin.description);
    await assert.rejects(copilot.reviewProjectPlugin(plugin.id, source), /requires a GitHub catalog repository/);
    const request = { kind: 'plugin', client: 'copilot', marketplace: market.name, sourceDirectory: '~/my-kit' };
    await assert.rejects(
      contributions.review({ ...request, mode: 'add', destination: 'plugins/my-kit' }),
      /Select one configured GitHub repository marketplace/,
    );
  }
  await assert.rejects(copilot.register('./elsewhere/team-kit'), /already registered from \.\/team-kit/);
});

test('the demo does not say that it verifies the source of a plugin', async (t) => {
  const host = await createDemoHost('1.0.0');
  // The wait lasts, so that its text can be read.
  host.marketplace.sourceInspection.inspectMarketplaceOffers = () => new Promise(() => {});
  const stdin = Object.assign(new PassThrough(), { isTTY: true, setRawMode() {} });
  let drawn = '';
  const stdout = new Writable({
    write(chunk, _encoding, done) {
      drawn += stripVTControlCharacters(chunk.toString());
      done();
    },
  });
  Object.assign(stdout, { isTTY: true, columns: 140, rows: 50 });
  const controller = new AbortController();
  const ended = drawDashboard({ stdin, stdout, stderr: stdout, signal: controller.signal }, host);
  t.after(async () => {
    controller.abort();
    await ended;
  });
  for (const [key, expected] of [
    [undefined, 'INSTALLED RESOURCES'],
    ['m', 'docs-kit@demo-team'],
    ['a', 'MARKETPLACE OFFERS'],
    ['p', 'plugin sources…'],
  ]) {
    if (key) {
      // What the previous page still draws is not the answer to this key.
      await delay(200);
      drawn = '';
      stdin.write(key);
    }
    const deadline = performance.now() + 5_000;
    while (!drawn.includes(expected) && performance.now() < deadline) await delay(20);
    assert.ok(drawn.includes(expected), `${expected} is not on screen:\n${drawn}`);
  }
  assert.match(drawn, /Loading sample plugin sources…/);
  assert.doesNotMatch(drawn, /Verifying/);
});

test('each session starts from its own samples', async () => {
  const [first, second] = [await demo(), await demo()];
  const { key, scope = 'user' } = await first.find('user', 'local-notes');
  const { token } = await first.actions.confirmRemoval(await first.actions.reviewRemoval({ id: key, scope }));
  await first.actions.apply({ token });
  await first.actions.catalogRemove({ id: 'TEAM' });
  assert.equal(await first.find('user', 'local-notes'), undefined);
  assert.ok(await second.find('user', 'local-notes'));
  assert.equal((await second.actions.catalogs()).catalogs.length, 2);
});

// Without this, an action that the dashboard gains would only fail when a visitor asks for it.
test('the demo answers everything that the host for Node does', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-demo-host-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const env = { KITIA_CONFIG_DIR: join(root, 'config') };
  const workspace = createDashboardWorkspace({ project: root, user: root, env, version: '1.0.0' });
  t.after(() => workspace.close());
  const native = createDashboardMarketplace(workspace.context);
  const { actions, marketplace } = await demo();
  const names = (value) => Object.keys(value).sort();
  assert.deepEqual(names(actions), names(workspace.actions));
  assert.deepEqual(names(marketplace), names(native));
  assert.deepEqual(names(marketplace.sourceInspection), names(native.sourceInspection));
  assert.deepEqual(names(marketplace.marketplaceClients), names(native.marketplaceClients));
  for (const [client, ports] of Object.entries(native.marketplaceClients))
    assert.deepEqual(names(marketplace.marketplaceClients[client]), names(ports), client);
});
