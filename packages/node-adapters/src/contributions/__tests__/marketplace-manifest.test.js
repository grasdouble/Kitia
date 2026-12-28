import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { createContributionAdapter } from '../index.js';

const manifestPath = '.claude-plugin/marketplace.json';
const laidOut = `{
    "name": "team",  "owner": { "name": "Team" },
    "plugins": [
        { "name": "old", "source": "./plugins/old", "tags": ["a", "b"] },
        {
            "name": "review",
            "version": "1.0.0", "source": "./plugins/review"
        }
    ]
}`;

// The manifest that a proposal of the plugin `name` would publish.
async function proposed(t, { text, mode, name, plugin }) {
  const directory = await mkdtemp(join(tmpdir(), 'kitia-manifest-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(join(directory, '.claude-plugin'));
  await writeFile(join(directory, '.claude-plugin/plugin.json'), JSON.stringify(plugin));
  const packagePath = `plugins/${name}`;
  const { inspect } = createContributionAdapter({
    runGithubCommand: async () => ({ stdout: '' }),
    resolveRequest: async () => ({
      directory,
      repository: 'https://github.com/acme/tools.git',
      baseBranch: 'main',
      base: 'a'.repeat(40),
      repositoryPath: packagePath,
      client: 'claude',
      marketplaceManifest: { path: manifestPath, value: JSON.parse(text), text },
    }),
  });
  const { files } = await inspect({ kind: 'plugin', mode, packagePath, pluginName: name });
  return files.find(({ path }) => path === manifestPath)?.text;
}

test('an update only changes the version in the text of the marketplace manifest', async (t) => {
  const update = (plugin) => proposed(t, { text: laidOut, mode: 'update', name: 'review', plugin });
  assert.equal(await update({ name: 'review', version: '1.1.0' }), laidOut.replace('"1.0.0"', '"1.1.0"'));
  assert.equal(await update({ name: 'review', version: '1.0.0' }), undefined);
  await assert.rejects(update({ name: 'review' }), {
    message: 'The marketplace entry declares a version. The edited package must declare a supported version too.',
  });
  const unversioned = laidOut.replace('"version": "1.0.0", ', '');
  const plugin = { name: 'review', version: '1.1.0' };
  assert.equal(await proposed(t, { text: unversioned, mode: 'update', name: 'review', plugin }), undefined);
});

test('a new plugin is added after the last one, with its version and the layout of the file', async (t) => {
  const add = (text, plugin = { name: 'fresh', version: '2.0.0' }) =>
    proposed(t, { text, mode: 'add', name: 'fresh', plugin });
  const entry = '{"name":"fresh","source":"./plugins/fresh","version":"2.0.0"}';
  assert.equal(await add(laidOut), laidOut.replace('        }\n    ]', `        },\n        ${entry}\n    ]`));
  const windows = laidOut.replaceAll('\n', '\r\n');
  assert.equal(await add(windows), windows.replace('        }\r\n    ]', `        },\r\n        ${entry}\r\n    ]`));
  const inline = '{"plugins":[{"name":"old","source":"./plugins/old"}]}';
  assert.equal(await add(inline), inline.replace(']', `, ${entry}]`));
  assert.equal(await add('{"plugins": [ ]}'), `{"plugins": [${entry} ]}`);
  const unversioned = '{"name":"fresh","source":"./plugins/fresh"}';
  assert.equal(await add('{"plugins":[]}', { name: 'fresh' }), `{"plugins":[${unversioned}]}`);
});

test('a manifest that cannot be edited safely is refused', async (t) => {
  const add = (text, version = '1.0.0') =>
    proposed(t, { text, mode: 'add', name: 'fresh', plugin: { name: 'fresh', version } });
  await assert.rejects(add('{"plugins":[],"plugins":[]}'), {
    message: `Invalid or ambiguous JSON fields at ${manifestPath}.`,
  });
  for (const version of [2, '1..0', 'a b'])
    await assert.rejects(add('{"plugins":[]}', version), {
      message: 'Invalid plugin version in .claude-plugin/plugin.json.',
    });
});
