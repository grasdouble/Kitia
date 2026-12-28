import assert from 'node:assert/strict';
import test from 'node:test';

import {
  installCatalogPlugin,
  installCatalogPlugins,
  prepareCatalogPluginSelections,
  removeNativeMarketplace,
} from '../index.js';

const ref = 'a'.repeat(40);
const origin = 'https://github.com/acme/plugins';
const supportedScopes = {
  claude: ['user', 'project', 'local'],
  copilot: ['user', 'project'],
  omp: ['user', 'project'],
};

// Clients that keep their registrations and log what changes them. `registered` maps a client to its marketplaces.
function nativeClients(registered = {}, { fail = {}, approval } = {}) {
  const changes = [];
  const marketplaceClients = Object.fromEntries(
    Object.keys(supportedScopes).map((client) => {
      const markets = registered[client] ?? [];
      return [
        client,
        {
          async listMarketplaces() {
            if (fail.list === client) throw new Error('offline\nretry later');
            return markets.map((market) => ({ registrationId: market.name, ...market }));
          },
          async register(source) {
            changes.push([client, 'register', source]);
            if (fail.register === client) throw new Error('denied');
            markets.push({ name: fail.rename === client ? 'other' : 'acme', source });
          },
          async installPlugin(id, scope, source, digest) {
            changes.push([client, 'install', id, scope]);
            if (approval && digest !== approval.digest) return { ok: false, approval };
            return { ok: true };
          },
          async remove(name) {
            changes.push([client, 'remove', name]);
          },
        },
      ];
    }),
  );
  return { changes, marketplaceClients };
}

const offers = Object.keys(supportedScopes).map((client) => ({
  kind: 'plugin',
  id: 'tool@acme',
  name: 'tool',
  client,
  catalog: 'Team',
  sourceRepository: origin,
  sourceRef: ref,
}));

// Installs the plugin for `[client, scope]` targets; `answer` replies to each prompt.
async function install(targets, native, answer = () => true) {
  const prompts = [];
  const selections = await prepareCatalogPluginSelections(
    { name: 'tool', offers },
    targets.map(([client, scope]) => ({ client, id: 'tool@acme', scope })),
    { sourceInspection: { inspect: async () => ({ audit: { complete: true, findings: [] } }) } },
  );
  const outcomes = await installCatalogPlugins(selections, {
    marketplaceClients: native.marketplaceClients,
    consent: true,
    async confirm(prompt) {
      prompts.push(prompt);
      return answer(prompt);
    },
  });
  return { outcomes, prompts };
}

const summary = (outcomes) =>
  outcomes.map(({ client, scope, ok, cancelled }) => [client, scope, cancelled ? 'cancelled' : ok]);

for (const [client, scopes] of Object.entries(supportedScopes)) {
  const nativeScopes = client === 'copilot' ? ['user'] : scopes;

  test(`${client} installs at every scope from a marketplace registered from the catalog repository`, async () => {
    for (const source of [
      'acme/plugins',
      'github/acme/plugins',
      'https://github.com/ACME/plugins.git',
      'git@github.com:acme/plugins.git',
    ]) {
      const native = nativeClients({ [client]: [{ name: 'acme', source }] });
      const { outcomes, prompts } = await install(
        scopes.map((scope) => [client, scope]),
        native,
      );
      assert.deepEqual(
        summary(outcomes),
        scopes.map((scope) => [client, scope, true]),
      );
      assert.deepEqual(prompts, []);
      assert.deepEqual(
        native.changes,
        scopes.map((scope) => [client, 'install', 'tool@acme', scope]),
      );
    }
  });

  test(`${client} registers a missing marketplace once, after its own consent, before installing at every scope`, async () => {
    const native = nativeClients();
    const { outcomes, prompts } = await install(
      nativeScopes.map((scope) => [client, scope]),
      native,
      (prompt) => {
        assert.deepEqual(native.changes, []);
        return prompt.operation === 'marketplace-add';
      },
    );
    assert.equal(prompts.length, 1);
    assert.equal(prompts[0].client, client);
    assert.equal(prompts[0].id, `acme from ${origin}`);
    assert.match(prompts[0].notice, /Registers marketplace acme in .+, to install tool@acme from it\./);
    assert.ok(outcomes.every(({ ok, registeredMarketplace }) => ok && registeredMarketplace === 'acme'));
    assert.deepEqual(native.changes, [
      [client, 'register', origin],
      ...nativeScopes.map((scope) => [client, 'install', 'tool@acme', scope]),
    ]);
  });

  test(`${client} is left untouched when the registration is declined, conflicts or cannot be read`, async () => {
    const declined = nativeClients();
    const targets = nativeScopes.map((scope) => [client, scope]);
    const { outcomes } = await install(targets, declined, () => false);
    assert.deepEqual(
      summary(outcomes),
      targets.map((target) => [...target, 'cancelled']),
    );
    assert.deepEqual(declined.changes, []);

    const everyTarget = scopes.map((scope) => [client, scope]);
    for (const market of [
      { name: 'acme', source: 'evil/plugins' },
      { name: 'ACME', source: 'acme/plugins' },
      { name: 'acme', source: 'acme/plugins # v1' },
      { name: 'acme', source: '/work/plugins' },
    ]) {
      const conflicting = nativeClients({ [client]: [market] });
      const refused = await install(everyTarget, conflicting);
      assert.ok(refused.outcomes.every(({ ok }) => ok === false));
      assert.ok(
        refused.outcomes[0].error.message.includes(
          `already has marketplace ${market.name} (${market.source}), which is not acme (${origin}).`,
        ),
        refused.outcomes[0].error.message,
      );
      assert.deepEqual(refused.prompts, []);
      assert.deepEqual(conflicting.changes, []);
    }

    const unreadable = nativeClients({}, { fail: { list: client } });
    const failed = await install(everyTarget, unreadable);
    assert.ok(failed.outcomes.every(({ ok }) => ok === false));
    assert.match(failed.outcomes[0].error.message, /could not be read: offline retry later/);
    assert.deepEqual(failed.prompts, []);
    assert.deepEqual(unreadable.changes, []);
  });
}

test('Copilot Project activation needs no native registration, and refuses a conflicting one', async () => {
  const native = nativeClients();
  const { outcomes, prompts } = await install(
    [
      ['copilot', 'user'],
      ['copilot', 'project'],
    ],
    native,
    () => false,
  );
  assert.equal(prompts.length, 1);
  assert.deepEqual(summary(outcomes), [
    ['copilot', 'user', 'cancelled'],
    ['copilot', 'project', true],
  ]);
  assert.deepEqual(native.changes, [['copilot', 'install', 'tool@acme', 'project']]);
});

test('every registration consent comes before the first change, and each client keeps its own outcome', async () => {
  const native = nativeClients({ omp: [{ name: 'acme', source: 'evil/plugins' }] });
  const { outcomes, prompts } = await install(
    [
      ['claude', 'user'],
      ['claude', 'local'],
      ['copilot', 'user'],
      ['omp', 'user'],
    ],
    native,
    ({ client }) => {
      assert.deepEqual(native.changes, []);
      return client === 'claude';
    },
  );
  assert.deepEqual(
    prompts.map(({ client }) => client),
    ['claude', 'copilot'],
  );
  assert.deepEqual(summary(outcomes), [
    ['claude', 'user', true],
    ['claude', 'local', true],
    ['copilot', 'user', 'cancelled'],
    ['omp', 'user', false],
  ]);
  assert.deepEqual(native.changes, [
    ['claude', 'register', origin],
    ['claude', 'install', 'tool@acme', 'user'],
    ['claude', 'install', 'tool@acme', 'local'],
  ]);
});

test('a failed or renamed registration installs nothing and is not repeated for the next scope', async () => {
  for (const [fail, message] of [
    [{ register: 'claude' }, /Marketplace acme could not be registered in Claude Code: denied/],
    [{ rename: 'claude' }, /registered https:\/\/github\.com\/acme\/plugins, but not as marketplace acme/],
  ]) {
    const native = nativeClients({}, { fail });
    const { outcomes } = await install(
      [
        ['claude', 'user'],
        ['claude', 'project'],
      ],
      native,
    );
    for (const { ok, error } of outcomes) {
      assert.equal(ok, false);
      assert.match(error.message, message);
    }
    assert.deepEqual(native.changes, [['claude', 'register', origin]]);
  }
});

test('a marketplace re-pointed while a consent is open is refused, also before an approved command', async () => {
  const markets = [{ name: 'acme', source: 'acme/plugins' }];
  const approval = { digest: 'f'.repeat(64), command: 'claude plugin install tool@acme' };
  const native = nativeClients({ claude: markets }, { approval });
  const { outcomes, prompts } = await install([['claude', 'user']], native, () => {
    markets[0].source = 'evil/plugins';
    return true;
  });
  assert.equal(prompts[0].approval, approval);
  assert.match(outcomes[0].error.message, /already has marketplace acme \(evil\/plugins\)/);
  assert.deepEqual(native.changes, [['claude', 'install', 'tool@acme', 'user']]);
});

test('declining the native command reports the marketplace that was registered for it', async () => {
  const approval = { digest: 'f'.repeat(64), command: 'claude plugin install tool@acme' };
  const native = nativeClients({}, { approval });
  const { outcomes } = await install([['claude', 'user']], native, ({ approval }) => !approval);
  assert.deepEqual(outcomes, [
    { client: 'claude', scope: 'user', effectiveScope: 'user', registeredMarketplace: 'acme', cancelled: true },
  ]);
});

test('an installation that cannot ask for consent does not register a marketplace', async () => {
  const native = nativeClients();
  const resource = offers[0];
  const outcomes = await installCatalogPlugin(resource, { resource, ref }, [{ client: 'claude', scope: 'user' }], {
    marketplaceClients: native.marketplaceClients,
    consent: true,
  });
  assert.match(outcomes[0].error.message, /Marketplace acme is not registered in Claude Code; register it first\./);
  assert.deepEqual(native.changes, []);
});

test('a built-in marketplace is never removed, and an unreadable list removes nothing', async () => {
  const market = { name: 'core', source: 'github/core' };
  const native = nativeClients(
    { copilot: [{ ...market, builtIn: true }], claude: [market] },
    { fail: { list: 'omp' } },
  );
  await assert.rejects(
    removeNativeMarketplace('copilot', 'core', native),
    /The built-in marketplace core cannot be removed\./,
  );
  await assert.rejects(removeNativeMarketplace('omp', 'core', native), /offline/);
  await removeNativeMarketplace('claude', 'core', native);
  assert.deepEqual(native.changes, [['claude', 'remove', 'core']]);
});

test('Copilot reports a GitHub source with a label, which is the catalog repository all the same', async () => {
  const { resource, review, target } = {
    resource: {
      kind: 'plugin',
      id: 'tool@acme',
      client: 'copilot',
      catalog: 'Team',
      sourceRepository: 'https://github.com/acme/plugins',
      sourceRef: 'a'.repeat(40),
    },
    target: { client: 'copilot', scope: 'user' },
  };
  const installs = [];
  const copilot = {
    listMarketplaces: async () => [{ name: 'acme', source: 'GitHub: acme/plugins' }],
    installPlugin: async (id) => installs.push(id),
  };
  const [outcome] = await installCatalogPlugin(resource, review ?? { resource, ref: resource.sourceRef }, [target], {
    marketplaceClients: { copilot },
    consent: true,
    confirm: async () => true,
  });
  assert.equal(outcome.error, undefined);
  assert.deepEqual(installs, ['tool@acme']);
});
