import assert from 'node:assert/strict';
import test from 'node:test';

import { createNativeMarketplaceClients } from '../../plugins/index.js';

function runnerFor(responses) {
  const calls = [];
  return {
    calls,
    async run(command, args, options) {
      calls.push({ command, args, options });
      const response = responses.shift();
      if (response instanceof Error) throw response;
      return response;
    },
  };
}

test('Claude lists registrations from JSON and mutates only the exact user registration', async () => {
  const listing = '[{"name":"team-tools","repo":"org/team-tools","ref":"main","id":"registration-id"}]';
  const runner = runnerFor([
    { stdout: listing },
    { stdout: '' },
    { stdout: listing },
    { stdout: '' },
    { stdout: listing },
    { stdout: '' },
  ]);
  const client = createNativeMarketplaceClients({ cwd: '/repo', run: runner.run }).claude;
  assert.deepEqual(await client.listMarketplaces(), [
    { registrationId: 'team-tools', name: 'team-tools', source: 'org/team-tools # main' },
  ]);
  await client.register({ url: 'org/team-tools' });
  await client.refresh('team-tools');
  await client.remove('team-tools');
  assert.deepEqual(
    runner.calls.filter(({ args }) => args[2] !== 'list').map(({ command, args }) => [command, args]),
    [
      ['claude', ['plugin', 'marketplace', 'add', 'org/team-tools', '--scope', 'user']],
      ['claude', ['plugin', 'marketplace', 'update', 'team-tools']],
      ['claude', ['plugin', 'marketplace', 'remove', 'team-tools', '--scope', 'user']],
    ],
  );
});

test('Copilot parses JSON, reports empty explicitly, and targets exact registrations', async () => {
  const listing = '[{"name":"awesome","source":"github/awesome-copilot","isDefault":false}]';
  const runner = runnerFor([
    { stdout: listing },
    { stdout: '[]' },
    { stdout: '' },
    { stdout: listing },
    { stdout: '' },
    { stdout: listing },
    { stdout: '' },
  ]);
  const client = createNativeMarketplaceClients({ cwd: '/repo', run: runner.run }).copilot;
  assert.deepEqual(await client.listMarketplaces(), [
    { registrationId: 'awesome', name: 'awesome', source: 'github/awesome-copilot', builtIn: false },
  ]);
  assert.deepEqual(await client.listMarketplaces(), []);
  await client.register('github/team-tools');
  await client.refresh('awesome');
  await client.remove('awesome');
  assert.deepEqual(
    runner.calls.filter(({ args }) => args[2] !== 'list').map(({ command, args }) => [command, args]),
    [
      ['copilot', ['plugin', 'marketplace', 'add', 'github/team-tools']],
      ['copilot', ['plugin', 'marketplace', 'update', 'awesome']],
      ['copilot', ['plugin', 'marketplace', 'remove', 'awesome']],
    ],
  );
});

test('Oh My Pi parses text registrations and exact mutation identity', async () => {
  const listing = 'Configured Marketplaces:\n  team-tools  https://github.com/org/team-tools\n';
  const runner = runnerFor([
    { stdout: listing },
    { stdout: 'No marketplaces configured.' },
    { stdout: '' },
    { stdout: listing },
    { stdout: '' },
    { stdout: listing },
    { stdout: '' },
  ]);
  const client = createNativeMarketplaceClients({ cwd: '/repo', run: runner.run }).omp;
  assert.deepEqual(await client.listMarketplaces(), [
    { registrationId: 'team-tools', name: 'team-tools', source: 'https://github.com/org/team-tools' },
  ]);
  assert.deepEqual(await client.listMarketplaces(), []);
  await client.register('./marketplace');
  await client.refresh('team-tools');
  await client.remove('team-tools');
  assert.deepEqual(
    runner.calls.filter(({ args }) => args[2] !== 'list').map(({ command, args }) => [command, args]),
    [
      ['omp', ['plugin', 'marketplace', 'add', './marketplace']],
      ['omp', ['plugin', 'marketplace', 'update', 'team-tools']],
      ['omp', ['plugin', 'marketplace', 'remove', 'team-tools']],
    ],
  );
});

test('native marketplace browsing preserves client-specific individual offers', async () => {
  const claudeRunner = runnerFor([
    {
      stdout: '[{"name":"claude-market","repo":"org/team","id":"claude-market"}]',
    },
    {
      stdout: JSON.stringify({
        available: [
          { pluginId: 'review@claude-market', marketplaceName: 'claude-market', version: '1.2.0' },
          { pluginId: 'other@external', marketplaceName: 'external' },
        ],
      }),
    },
  ]);
  const copilotRunner = runnerFor([
    { stdout: '[{"name":"copilot-market","source":"github/org/team"}]' },
    { stdout: '[{"name":"Review","version":"2.0.0","source":"github/org/review"}]' },
  ]);
  const ompRunner = runnerFor([
    { stdout: 'Configured Marketplaces:\n  omp-market  https://github.com/org/team\n' },
    { stdout: 'Available Plugins (omp-market):\n  Review@3.0.0\n' },
  ]);
  const clients = createNativeMarketplaceClients({
    cwd: '/repo',
    run: async (command, args, options) => {
      if (command === 'claude') return claudeRunner.run(command, args, options);
      if (command === 'copilot') return copilotRunner.run(command, args, options);
      return ompRunner.run(command, args, options);
    },
  });

  assert.deepEqual(await clients.claude.browseOffers('claude-market'), [
    {
      market: { client: 'claude', registrationId: 'claude-market', name: 'claude-market', source: 'org/team' },
      plugin: {
        client: 'claude',
        id: 'review@claude-market',
        marketplace: 'claude-market',
        provenance: 'org/team',
        version: '1.2.0',
        installed: false,
        operations: ['install'],
      },
    },
  ]);
  assert.equal((await clients.copilot.browseOffers('copilot-market'))[0].plugin.id, 'Review@copilot-market');
  assert.equal((await clients.omp.browseOffers('omp-market'))[0].plugin.id, 'Review@omp-market');
});
test('native marketplace browsing rejects unknown or ambiguous registrations', async () => {
  const runner = runnerFor([{ stdout: '[{"name":"market","source":"github/org/repo"}]' }]);
  const clients = createNativeMarketplaceClients({ cwd: '/repo', run: runner.run });
  await assert.rejects(() => clients.copilot.browseOffers('missing'), /unique registered marketplace/);
});
test('native list failures and malformed output propagate; identity must resolve uniquely', async () => {
  const runner = runnerFor([
    { stdout: '{bad json' },
    new Error('native unavailable'),
    { stdout: '[{"name":"same","source":"one"},{"name":"same","source":"two"}]' },
  ]);
  const client = createNativeMarketplaceClients({ run: runner.run }).claude;
  await assert.rejects(client.listMarketplaces(), SyntaxError);
  await assert.rejects(client.listMarketplaces(), /native unavailable/);
  await assert.rejects(client.refresh('same'), /Ambiguous/);
});
