import assert from 'node:assert/strict';
import test from 'node:test';

import {
  installCatalogOffer,
  mutateNativePlugin,
  readNativeMarketplaceListing,
  reviewMarketplaceRegistration,
  reviewNativeMarketplace,
  reviewCatalogOffer,
  reviewNativePlugin,
} from '../index.js';

const origin = 'https://github.com/acme/tools';
const installed = { id: 'review@team', marketplace: 'team', installed: true, operations: ['update', 'uninstall'] };

function client(
  name,
  { markets = [{ name: 'team', source: 'acme/tools' }], plugins = [], offers = [], refuse = () => false } = {},
) {
  const changes = [];
  const adapter = {
    listMarketplaces: async () => markets.map((market) => ({ registrationId: market.name, ...market })),
    async requireSupport(operation, scope) {
      if (refuse(operation, scope)) throw new Error(`${name} does not support ${operation}`);
    },
    listPlugins: async () => plugins.map((plugin) => ({ client: name, ...plugin })),
    listProjectPluginDeclarations: async () => [],
    browseOffers: async (market) =>
      offers.map((plugin) => ({ market: { client: name, name: market }, plugin: { client: name, ...plugin } })),
    reviewProjectPlugin: async () => ({
      repository: 'acme/tools',
      projectSettings: '/work/.github/copilot/settings.json',
      addedMarketplace: 'team',
    }),
    async register(source) {
      changes.push(['register', source]);
      markets.push({ name: 'team', source });
    },
    async installPlugin(id, scope) {
      changes.push(['install', id, scope]);
      return { ok: true, message: 'done' };
    },
  };
  return { changes, marketplaceClients: { [name]: adapter } };
}

test('an uninstall is reviewed with its origin and what Claude deletes', async () => {
  const native = client('claude', {
    plugins: [
      { ...installed, scope: 'user', components: ['MCP servers'] },
      { ...installed, scope: 'project' },
    ],
  });
  const request = { operation: 'uninstall', client: 'claude', id: 'review@team', scope: 'user' };
  assert.deepEqual(await reviewNativePlugin(request, native), {
    ...request,
    provenance: 'acme/tools',
    components: ['MCP servers'],
    notice: 'Native uninstall can delete saved plugin data.',
  });
  await assert.rejects(
    async () => reviewNativePlugin({ ...request, scope: 'local' }, native),
    /Choose exactly one installed plugin/,
  );
  await assert.rejects(
    async () => reviewNativePlugin({ ...request, operation: 'disable' }, native),
    /does not support the requested operation/,
  );
});

test('an update comes from the registered marketplace, whatever the copy came from', async () => {
  const native = client('copilot', { plugins: [{ ...installed, scope: 'user', provenance: 'elsewhere' }] });
  const review = (operation) => reviewNativePlugin({ operation, client: 'copilot', id: 'review@team' }, native);
  assert.equal((await review('update')).provenance, 'acme/tools');
  assert.equal((await review('uninstall')).provenance, 'elsewhere');
});

test('an install is reviewed from the offer, and a project declaration from the settings it changes', async () => {
  const native = client('copilot', { offers: [{ id: 'review@team', provenance: './plugins/review' }] });
  const request = { operation: 'install', client: 'copilot', id: 'review@team', sourceRepository: 'acme/tools' };
  const user = await reviewNativePlugin({ ...request, scope: 'user' }, native);
  assert.equal(user.provenance, './plugins/review');
  const project = await reviewNativePlugin({ ...request, scope: 'project' }, native);
  assert.equal(project.provenance, origin);
  assert.equal(project.projectSettings, '/work/.github/copilot/settings.json');
  assert.match(project.notice, /^Add marketplace team to the repository settings\. Copilot will resolve/);
  await assert.rejects(
    async () => reviewNativePlugin({ ...request, id: 'gone@team', scope: 'user' }, native),
    /not offered by the selected marketplace/,
  );
});

const offer = {
  kind: 'plugin',
  id: 'review@team',
  client: 'claude',
  catalog: 'Tools',
  repository: origin,
  ref: 'a'.repeat(40),
};

test('a catalog offer is reviewed with the registration it needs, and changes nothing before it is installed', async () => {
  const native = client('claude', { markets: [] });
  const reviews = await reviewCatalogOffer(offer, 'project', native);
  assert.deepEqual(
    reviews.map(({ operation, id, scope, provenance }) => [operation, id, scope, provenance]),
    [
      ['marketplace-add', origin, 'user', origin],
      ['install', 'review@team', 'project', origin],
    ],
  );
  assert.match(reviews[0].notice, /^Register team for review@team from Tools\. Installation requires a separate/);
  assert.deepEqual(native.changes, []);
  const confirm = async ({ operation }) => operation === 'marketplace-add';
  const outcome = await installCatalogOffer(offer, 'project', { ...native, confirm });
  assert.equal(outcome.ok, true);
  assert.equal(outcome.registeredMarketplace, 'team');
  assert.deepEqual(native.changes, [
    ['register', origin],
    ['install', 'review@team', 'project'],
  ]);
});

test('a catalog offer whose marketplace has another origin is refused at its review', async () => {
  const native = client('claude', { markets: [{ name: 'team', source: 'evil/tools' }] });
  await assert.rejects(reviewCatalogOffer(offer, 'user', native), { code: 'MARKETPLACE_CONFLICT', source: origin });
});

test('an approval is asked with the message of the client and the command it reported', async () => {
  const approval = { digest: 'b'.repeat(64), command: 'npx setup' };
  const calls = [];
  const claude = {
    async updatePlugin(...args) {
      calls.push(args);
      return args.length === 4 ? { ok: true } : { ok: false, message: 'Runs a command.', approval };
    },
  };
  const prompts = [];
  const confirm = async (prompt) => prompts.push(prompt);
  const request = { operation: 'update', client: 'claude', id: 'review@team', scope: 'user' };
  await mutateNativePlugin(request, { marketplaceClients: { claude }, confirm });
  assert.deepEqual([prompts[1].message, prompts[1].approval], ['Runs a command.', approval]);
  assert.equal(calls[1][3], approval.digest);
});

test('the listing reads the inventory once, with its offers and the plugins that are only installed', async () => {
  const native = client('claude', {
    plugins: [
      { ...installed, scope: 'user' },
      { ...installed, id: 'old@team', scope: 'user' },
    ],
    offers: [{ id: 'review@team', installed: false }],
  });
  let reads = 0;
  const { listPlugins } = native.marketplaceClients.claude;
  native.marketplaceClients.claude.listPlugins = () => {
    reads += 1;
    return listPlugins();
  };
  const { inventory, offers, unavailable } = await readNativeMarketplaceListing(native);
  assert.equal(reads, 1);
  assert.equal(inventory.plugins.length, 2);
  assert.deepEqual(
    offers.map(({ plugin }) => plugin.id),
    ['review@team', 'old@team'],
  );
  assert.deepEqual(unavailable, []);
});

test('a marketplace change is reviewed with what its client does with the plugins', async () => {
  const markets = [
    { name: 'team', source: 'acme/tools' },
    { name: 'core', source: 'github/core', builtIn: true },
  ];
  const removal = { operation: 'marketplace-remove', registrationId: 'team' };
  const expected = {
    claude: ['user', /If it is the last declaration, Claude can uninstall plugins and delete their saved data\.$/],
    copilot: [undefined, /^Copilot can refuse removal while plugins from this marketplace are installed\./],
    omp: [undefined, /^Installed plugins are retained\.$/],
  };
  for (const [name, [scope, notice]] of Object.entries(expected)) {
    const native = client(name, { markets });
    const review = await reviewNativeMarketplace({ ...removal, client: name }, native);
    assert.deepEqual([review.id, review.provenance, review.scope], ['team', 'acme/tools', scope]);
    assert.match(review.notice, notice);
    assert.deepEqual(native.changes, []);
  }
  const native = client('copilot', { markets });
  const core = { client: 'copilot', registrationId: 'core' };
  const refresh = await reviewNativeMarketplace({ ...core, operation: 'marketplace-update' }, native);
  assert.deepEqual([refresh.id, refresh.notice], ['core', undefined]);
  await assert.rejects(async () => reviewNativeMarketplace({ ...core, ...removal, registrationId: 'core' }, native), {
    message: 'This built-in marketplace cannot be removed.',
  });
  await assert.rejects(
    async () => reviewNativeMarketplace({ ...core, ...removal, registrationId: 'gone' }, native),
    /not registered in the selected client/,
  );
});

test('a registration is reviewed for every client, and one that cannot register does not stop the others', async () => {
  const claude = client('claude');
  const omp = client('omp', { refuse: (operation) => operation === 'marketplace-add' });
  const marketplaceClients = { ...claude.marketplaceClients, ...omp.marketplaceClients };
  const reviews = await reviewMarketplaceRegistration('acme/tools', ['claude', 'omp'], { marketplaceClients });
  assert.deepEqual(
    reviews.map(({ client: name, ready, scope, message }) => [name, Boolean(ready), scope, message]),
    [
      ['claude', true, 'user', undefined],
      ['omp', false, undefined, 'omp does not support marketplace-add'],
    ],
  );
  assert.deepEqual([...claude.changes, ...omp.changes], []);
  await assert.rejects(
    async () => reviewMarketplaceRegistration('--force', ['claude'], { marketplaceClients }),
    /Enter a valid marketplace source\./,
  );
});

test('a change that the client does not support is refused before it is confirmed', async () => {
  const native = client('claude', {
    markets: [],
    plugins: [{ ...installed, scope: 'user' }],
    refuse: (operation) => operation !== 'marketplace-add',
  });
  const request = { operation: 'update', client: 'claude', id: 'review@team', scope: 'user' };
  await assert.rejects(async () => reviewNativePlugin(request, native), /claude does not support update/);
  await assert.rejects(async () => reviewCatalogOffer(offer, 'user', native), /claude does not support install/);
  assert.deepEqual(native.changes, []);
});
