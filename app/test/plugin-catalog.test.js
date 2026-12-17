'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { fixtureTools, git, manifest, repository, setupMarketplace } = require('./fixtures/plugin-marketplace.cjs');

const entry = path.resolve(__dirname, '../dist/kitia.js');

test(
  'adds a plugin-only catalog, searches by client and checks native inventory without changing it',
  {
    skip: process.platform === 'win32' && 'Native command fixtures use POSIX shebangs.',
  },
  (t) => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kitia-unified-plugin-cli-')));
    t.after(() => fs.rmSync(root, { force: true, recursive: true }));
    const claudeMarket = JSON.parse(manifest);
    claudeMarket.plugins.push({ name: 'variant', source: './plugins/claude-variant' });
    const copilotMarket = {
      ...claudeMarket,
      plugins: claudeMarket.plugins.map((entry) =>
        entry.name === 'variant' ? { ...entry, source: './plugins/copilot-variant' } : entry,
      ),
    };
    const { upstream, base: first } = setupMarketplace(root, {
      manifest: JSON.stringify(claudeMarket),
      extraFiles: {
        'marketplace.json': JSON.stringify(copilotMarket),
        'plugins/claude-variant/README.md': 'Only in Claude package\n',
        'plugins/copilot-variant/README.md': 'Only in Copilot package\n',
        'plugins/review/.claude-plugin/plugin.json': '{"name":"review","version":"0.9.0"}\n',
        'plugins/review/.mcp.json': '{"mcpServers":{}}\n',
        'plugins/review/package.json': '{"name":"review","dependencies":{"example":"1.0.0"}}\n',
        'plugins/review/binary.bin': Buffer.from([0, 0xff]),
      },
    });
    const commit = (subject) => {
      git(upstream, 'add', '.');
      git(
        upstream,
        '-c',
        'user.name=Kitia Fixture',
        '-c',
        'user.email=kitia@example.invalid',
        'commit',
        '-qm',
        subject,
      );
      return git(upstream, 'rev-parse', 'HEAD');
    };
    fs.writeFileSync(path.join(upstream, 'outside.txt'), 'Unrelated history\n');
    const unrelated = commit('Change unrelated file');
    const versionManifest = path.join(upstream, 'plugins/review/.claude-plugin/plugin.json');
    fs.writeFileSync(versionManifest, '{"name":"review","version":"2.0.0"}\n');
    fs.writeFileSync(path.join(upstream, 'plugins/review/script.sh'), '#!/bin/sh\nexit 7\n');
    const second = commit('Declare version 2.0.0');
    fs.writeFileSync(path.join(upstream, 'plugins/review/script.sh'), '#!/bin/sh\nexit 8\n');
    const indexed = commit('Change the package without changing its version');
    const env = fixtureTools(root);
    const call = (args, expected = 0) => {
      const result = spawnSync(process.execPath, [entry, ...args], { cwd: root, env, encoding: 'utf8' });
      assert.equal(result.status, expected, result.stderr || result.stdout);
      return result;
    };
    call(['catalog', 'add', 'sandbox', `https://github.com/${repository}.git`]);
    const rows = JSON.parse(call(['list', '--catalog', 'sandbox', '--json']).stdout);
    assert.deepEqual(
      rows
        .filter(({ id }) => id === 'review@fixture')
        .map(({ client, kind, sourcePath }) => [client, kind, sourcePath]),
      [
        ['claude', 'plugin', 'plugins/review'],
        ['copilot', 'plugin', 'plugins/review'],
        ['omp', 'plugin', 'plugins/review'],
      ],
    );
    assert.ok(rows.every(({ kind }) => kind === 'plugin'));
    assert.match(call(['catalog', 'refresh', 'sandbox']).stdout, /Refreshed catalog sandbox · 6 resources indexed\./);
    const search = JSON.parse(call(['search', 'GitHub Copilot review', '--kind', 'plugin', '--json']).stdout);
    assert.deepEqual(
      search.map(({ id, client }) => [id, client]),
      [['review@fixture', 'copilot']],
    );
    const check = JSON.parse(call(['check', '--kind', 'plugin', '--client', 'claude', '--json']).stdout);
    assert.deepEqual(
      check.plugins.map(({ id, scope }) => [id, scope]),
      [['existing@fixture', 'project']],
    );
    assert.match(
      call(['install', 'plugin', 'review', '--catalog', 'sandbox', '--client', 'claude', '--scope', 'project'], 1)
        .stderr,
      /require a terminal/,
    );
    fs.writeFileSync(path.join(upstream, 'plugins/review/script.sh'), '#!/bin/sh\nexit 10\n');
    const unindexed = commit('Unindexed update');
    const previewArgs = ['preview', 'plugin', 'review', '--catalog', 'sandbox'];
    const preview = call(previewArgs);
    assert.match(preview.stdout, /script\.sh/);
    assert.match(preview.stdout, /exit 8/);
    assert.doesNotMatch(preview.stdout, /exit 10/);
    assert.doesNotMatch(preview.stdout, /outside\.txt/);
    assert.doesNotMatch(preview.stdout, /plugin-code/);

    const audited = call([...previewArgs, '--audit']);
    assert.match(audited.stdout, /script\.sh/);
    assert.match(audited.stdout, /Contains executable code or a script/);
    assert.match(audited.stdout, /Contains a server or adapter configuration/);
    assert.match(audited.stdout, /Declares package dependencies/);
    assert.match(audited.stdout, /Skipped binary\.bin.*not valid UTF-8/);
    assert.match(audited.stdout, /coverage incomplete/);
    const history = JSON.parse(call(['versions', 'plugin', 'review', '--catalog', 'sandbox', '--json']).stdout);
    assert.deepEqual(
      history.map(({ sha, versions }) => [sha, versions]),
      [
        [indexed, ['1.0.0', '2.0.0']],
        [second, ['1.0.0', '2.0.0']],
        [first, ['0.9.0', '1.0.0']],
      ],
    );
    assert.ok(!history.some(({ sha }) => sha === unrelated || sha === unindexed));
    const byVersion = call([...previewArgs, '--version', '0.9.0']).stdout;
    assert.ok(byVersion.includes(first));
    assert.match(byVersion, /exit 4/);
    assert.doesNotMatch(byVersion, /exit 7|exit 8|exit 10/);
    const ambiguous = call([...previewArgs, '--version', '2.0.0'], 1);
    assert.match(ambiguous.stderr, /matches different package contents/);
    assert.ok(ambiguous.stderr.includes(indexed.slice(0, 7)) && ambiguous.stderr.includes(second.slice(0, 7)));
    const byRevision = call([...previewArgs, '--ref', second.slice(0, 7), '--audit']).stdout;
    assert.ok(byRevision.includes(second));
    assert.match(byRevision, /exit 7/);
    assert.doesNotMatch(byRevision, /exit 8|exit 10/);
    assert.match(call([...previewArgs, '--ref', unindexed], 1).stderr, /not found in source history/);
    assert.match(call([...previewArgs, '--version', '9.0.0'], 1).stderr, /was not found/);
    assert.match(call([...previewArgs, '--ref', second, '--version', '2.0.0'], 1).stderr, /either one commit SHA/);
    const variant = ['preview', 'plugin', 'variant', '--catalog', 'sandbox'];
    assert.match(call(variant, 1).stderr, /Multiple plugin packages match/);
    const variantPreview = call([...variant, '--path', 'plugins/copilot-variant']).stdout;
    assert.match(variantPreview, /Only in Copilot package/);
    assert.doesNotMatch(variantPreview, /Only in Claude package/);
    assert.match(call([...variant, '--client', 'claude']).stdout, /Only in Claude package/);
    const unsupported = call(['preview', 'plugin', 'other', '--catalog', 'sandbox'], 1);
    assert.match(unsupported.stderr, /verified package path/);
    assert.equal(fs.existsSync(path.join(root, 'operations')), false);
  },
);
