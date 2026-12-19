#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const repository = 'example/kitia-marketplace-fixture';
const packageRepository = 'example/kitia-package-fixture';
const marketplace = 'fixture';
const manifest =
  '{\r\n\t"name": "fixture",\r\n\t"owner": { "name": "Fixture" },\r\n\t"plugins": [\r\n\t\t{ "name": "review", "version": "1.0.0", "description": "Keep this", "source": "./plugins/review" },\r\n\t\t{ "name": "other", "source": { "source": "github", "repo": "example/other" }, "unrelated": 9007199254740993 }\r\n\t]\r\n}\r\n';

function write(root, file, content, mode) {
  const target = path.join(root, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, { mode });
}

function git(cwd, ...args) {
  return execFileSync(process.env.KITIA_FIXTURE_GIT || 'git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))),
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: path.join(cwd, 'absent-fixture-config'),
    },
  }).trim();
}

function setupMarketplace(dir, options = {}) {
  const upstream = path.join(dir, 'upstream');
  const manifestPath = options.manifestPath ?? '.claude-plugin/marketplace.json';
  const pluginManifest = options.pluginManifest ?? '.claude-plugin/plugin.json';
  fs.mkdirSync(upstream);
  git(upstream, 'init', '-q', '-b', 'main');
  write(upstream, manifestPath, options.manifest ?? manifest);
  write(upstream, `plugins/review/${pluginManifest}`, '{"name":"review","version":"1.0.0"}\n');
  write(upstream, 'plugins/review/removed.txt', 'Obsolete content\n');
  write(upstream, 'plugins/review/script.sh', '#!/bin/sh\nexit 4\n', 0o755);
  write(upstream, 'outside.txt', 'Keep outside the package.\n');
  for (const [file, contents] of Object.entries(options.extraFiles ?? {})) write(upstream, file, contents);
  git(upstream, 'add', '-f', '.');
  git(upstream, 'update-index', '--chmod=+x', 'plugins/review/script.sh');
  git(
    upstream,
    '-c',
    'user.name=Kitia Fixture',
    '-c',
    'user.email=kitia@example.invalid',
    'commit',
    '-qm',
    'Fixture marketplace',
  );
  const base = git(upstream, 'rev-parse', 'HEAD');
  write(dir, 'base', base);
  write(dir, `edit/${pluginManifest}`, '{"name":"review","version":"2.0.0"}\n');
  write(dir, 'edit/script.sh', '#!/bin/sh\nexit 5\n', 0o755);
  write(dir, 'edit/skills/review/SKILL.md', 'Intact package component\n');
  write(dir, 'edit/media.bin', Buffer.from([0, 0xf0, 0xf1]));
  write(dir, `new/${pluginManifest}`, '{"name":"fresh","version":"1.0.0"}\n');
  write(dir, 'new/.gitignore', '*.tmp\n');
  write(dir, 'new/README.md', 'New plugin package\n');
  return { upstream, base, manifestPath, repository, marketplace };
}

function fixtureTools(dir) {
  const tools = path.join(dir, 'tools');
  fs.mkdirSync(tools);
  for (const id of ['git', 'gh', 'claude', 'copilot', 'omp']) {
    const source = id === 'git' || id === 'gh' ? __filename : path.join(__dirname, 'native-plugin-client.cjs');
    fs.copyFileSync(source, path.join(tools, id));
    fs.chmodSync(path.join(tools, id), 0o755);
  }
  return {
    ...process.env,
    HOME: dir,
    USERPROFILE: dir,
    KITIA_CONFIG_DIR: path.join(dir, 'config'),
    KITIA_PLUGIN_FIXTURE_DIR: dir,
    KITIA_FIXTURE_GIT: execFileSync('which', ['git'], { encoding: 'utf8' }).trim(),
    KITIA_PLUGIN_FIXTURE_GITHUB: repository,
    PATH: [tools, path.dirname(process.execPath), process.env.PATH].join(path.delimiter),
  };
}

module.exports = { manifest, repository, packageRepository, marketplace, write, git, setupMarketplace, fixtureTools };

if (require.main === module) {
  const child = require('node:child_process');
  const dir = process.env.KITIA_PLUGIN_FIXTURE_DIR;
  const args = process.argv.slice(2);
  if (!dir || !process.env.KITIA_FIXTURE_GIT) process.exit(1);
  if (path.basename(process.argv[1]) === 'git') {
    const clone = args.indexOf('clone');
    if (clone !== -1) {
      if (args.at(-2) !== `https://github.com/${repository}.git`) process.exit(1);
      args.splice(0, args.length, 'clone', '-q', '--', path.join(dir, 'upstream'), args.at(-1));
    }
    const fetch = args.indexOf('fetch');
    const env = { ...process.env };
    if (fetch !== -1) {
      const url = args.at(-2);
      if (url === `https://github.com/${repository}.git`) args[args.length - 2] = path.join(dir, 'upstream');
      else if (url === `https://github.com/${packageRepository}.git`) {
        fs.appendFileSync(path.join(dir, 'package-fetches'), `${args.at(-1)}\n`);
        args[args.length - 2] = path.join(dir, 'external-package');
        if (env.KITIA_PLUGIN_FIXTURE_WRONG_PACKAGE_SHA) args[args.length - 1] = 'HEAD';
      } else process.exit(1);
      // The app sees HTTPS; the fixture redirects these exact URLs to local repositories.
      if (env.GIT_ALLOW_PROTOCOL === 'https') env.GIT_ALLOW_PROTOCOL = 'file';
    }
    const result = child.spawnSync(process.env.KITIA_FIXTURE_GIT, args, { stdio: 'inherit', env });
    process.exit(result.status ?? 1);
  }
  const method = args[args.indexOf('--method') + 1];
  const endpoint = args[args.indexOf('--method') + 2];
  if (method !== 'GET') {
    fs.appendFileSync(path.join(dir, 'publication-attempts'), `${method} ${endpoint}\n`);
    process.exit(1);
  }
  const data =
    endpoint === `repos/${repository}`
      ? { full_name: repository, visibility: 'public', default_branch: 'main', permissions: { push: true } }
      : endpoint === `repos/${repository}/branches/main`
        ? { commit: { sha: fs.readFileSync(path.join(dir, 'base'), 'utf8') } }
        : endpoint === 'user'
          ? { login: 'contributor' }
          : undefined;
  if (!data) {
    console.error('HTTP 404');
    process.exit(1);
  }
  console.log(JSON.stringify(data));
}
