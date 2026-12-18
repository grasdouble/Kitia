#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const client = path.basename(process.argv[1]);
const [command, subcommand, target, ...options] = process.argv.slice(2);
const temporary = process.env.KITIA_PLUGIN_FIXTURE_DIR;
const includeExtensions = process.env.KITIA_PLUGIN_FIXTURE_EXTENSIONS === '1';
const log = (args) => fs.appendFileSync(path.join(temporary, 'operations'), `${JSON.stringify([client, ...args])}\n`);
const print = (value) => console.log(JSON.stringify(value));
if (!temporary || command !== 'plugin') process.exit(1);
if (process.argv.includes('--help')) {
  console.log('--json  --scope user|project|local  --accept-command');
} else if (subcommand === 'list') {
  if (client === 'claude') {
    const installed = [
      { id: 'existing@fixture', version: '1.0', enabled: false, scope: 'project', errors: ['Native load warning'] },
    ];
    if (includeExtensions) installed.push({ id: 'bundled-tool@builtin', scope: 'user', enabled: true });
    const available = [
      {
        pluginId: 'review@fixture',
        name: 'review',
        marketplaceName: 'fixture',
        source: process.env.KITIA_PLUGIN_FIXTURE_REPOSITORY_PACKAGE
          ? './plugins/review'
          : { source: 'url', url: 'https://example.invalid/review.git' },
        version: '2.0',
      },
    ];
    print(target === '--available' ? { installed, available } : installed);
  } else if (client === 'omp') {
    print({
      npm: includeExtensions ? [{ name: 'openwiki', enabled: true }] : [],
      marketplace: [{ id: 'existing@fixture', scope: 'project', entries: [{ enabled: false, version: '1.1' }] }],
    });
  } else {
    const installed = [
      { name: 'existing', marketplace: 'fixture', enabled: true, source: 'marketplace', version: '3.0' },
    ];
    if (includeExtensions) installed.push({ name: 'computer-use', source: 'builtin', enabled: false });
    print(installed);
  }
} else if (subcommand === 'marketplace' && target === 'list') {
  const repository = process.env.KITIA_PLUGIN_FIXTURE_GITHUB;
  if (client === 'claude' && fs.existsSync(path.join(temporary, 'unregistered-claude'))) print([]);
  else if (repository) {
    if (client === 'omp') console.log(`Configured Marketplaces:\n\n  fixture  https://github.com/${repository}.git`);
    else
      print([{ name: 'fixture', source: client === 'claude' ? 'github' : `GitHub: ${repository}`, repo: repository }]);
  } else if (client === 'omp') console.log('Configured Marketplaces:\n\n  fixture  /fixtures/.agents');
  else
    print([
      {
        name: 'fixture',
        source: client === 'claude' ? 'directory' : 'Local: /fixtures/.agents',
        path: '/fixtures/.agents',
      },
    ]);
} else if (subcommand === 'discover') {
  console.log('Available Plugins (fixture):\n\n  review@2.0\n    Example plugin');
} else if (subcommand === 'marketplace' && target === 'browse') {
  print([{ name: 'review', description: 'Example plugin', marketplace: 'fixture' }]);
} else {
  log([subcommand, target, ...options]);
  if (client === 'claude') {
    const digest = 'a'.repeat(64);
    if (subcommand === 'install' && !options.includes('--accept-command')) {
      print({
        outcome: 'failed',
        message: 'Approval required by Claude',
        shownCommand: { command: 'native fixture command', sha256: digest },
      });
      process.exitCode = 1;
    } else if (subcommand === 'install' && options[options.indexOf('--accept-command') + 1] !== digest) {
      print({ outcome: 'failed', message: 'Native approval mismatch' });
      process.exitCode = 1;
    } else {
      if (subcommand === 'marketplace' && target === 'add' && options.includes('--scope'))
        fs.rmSync(path.join(temporary, 'unregistered-claude'), { force: true });
      print({ outcome: 'ok', message: 'Fixture applied the action' });
    }
  } else if (client === 'copilot' && subcommand === 'marketplace' && target === 'remove') {
    console.error('Policy refuses to remove marketplace');
    process.exitCode = 1;
  } else if (client === 'omp' && subcommand === 'marketplace' && target === 'add' && options[0] === 'acme/rejected') {
    console.error('Fixture marketplace unavailable');
    process.exitCode = 1;
  } else console.log('Fixture applied the action');
}
