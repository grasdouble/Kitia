import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';

import { render } from 'ink';

import { renderCatalogList } from '../index.js';

const props = {
  title: 'Catalogs',
  filter: '',
  onFilterChange() {},
  resources: [
    {
      id: 'skill:alpha',
      name: 'Alpha',
      kind: 'skill',
      catalog: 'core',
      licenseSpdx: 'MIT',
      tags: ['release'],
      status: 'stable',
    },
    {
      id: 'agent:beta',
      name: 'Beta',
      kind: 'agent',
      catalog: 'community',
      licenseSpdx: 'Apache-2.0',
      tags: ['review'],
      status: 'experimental',
    },
    {
      id: 'instruction:gamma',
      name: 'Gamma',
      kind: 'instruction',
      catalog: 'local',
      tags: ['release'],
      status: 'deprecated',
    },
  ],
  pluginGroups: [{ id: 'plugin:delta', name: 'Delta', offers: [{ client: 'Claude' }, { client: 'Codex' }] }],
  onSelect() {},
};

function terminal() {
  const stdin = new PassThrough();
  stdin.isTTY = true;
  stdin.setRawMode = () => {};
  let rendered = '';
  const stdout = new Writable({
    write(chunk, _encoding, callback) {
      rendered += chunk.toString();
      callback();
    },
  });
  stdout.columns = 100;
  stdout.rows = 30;
  stdout.isTTY = true;
  const stderr = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  return { stdin, stdout, stderr, output: () => rendered };
}

test('catalog Install key opens the review flow and Enter applies the selected resource', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-tui-catalog-install-'));
  const resource = {
    id: 'agent:beta',
    name: 'Beta',
    kind: 'agent',
    catalog: 'community',
    sourceRepository: 'example/team',
    sourceRef: 'pinned',
    path: 'agents/reviewer',
    entry: 'reviewer.md',
  };
  const io = terminal();
  const instance = render(
    renderCatalogList({
      title: 'Catalogs',
      filter: '',
      onFilterChange() {},
      resources: [resource],
      pluginGroups: [],
      onSelect() {},
      installationScope: 'project',
      installationRoot: root,
      source: {
        async inspect(selected, ref) {
          return {
            ref,
            files: [{ path: `${selected.path}/${selected.entry}`, contents: 'installed from catalog' }],
            audit: { complete: true, findings: [] },
          };
        },
      },
    }),
    { ...io, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );

  try {
    await instance.waitUntilRenderFlush();
    io.stdin.write('1');
    await instance.waitUntilRenderFlush();
    io.stdin.write('i');
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await instance.waitUntilRenderFlush();
      if (io.output().includes('[Install]')) break;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.ok(io.output().includes('Review Install agent: agent:beta'));
    assert.ok(io.output().includes('example/team@pinned'));
    assert.ok(io.output().includes('[Install]'));
    io.stdin.write('\r');
    await new Promise((resolve) => setImmediate(resolve));
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await instance.waitUntilRenderFlush();
      if (io.output().includes('Operation completed.')) break;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.ok(io.output().includes('Operation completed.'), io.output());
    assert.equal(await readFile(join(root, '.agents/agents/agent:beta/reviewer.md'), 'utf8'), 'installed from catalog');
  } finally {
    instance.unmount();
    await rm(root, { recursive: true, force: true });
  }
});

test('TUI catalog adapter renders ordered shared labels and supports filter and selection keys', async () => {
  const calls = [];
  const io = terminal();
  const instance = render(
    renderCatalogList({
      ...props,
      onFilterChange: (value) => calls.push(['filter', value]),
      onCatalogFilterChange: (value) => calls.push(['catalog', value]),
      onKindFilterChange: (value) => calls.push(['kind', value]),
      onLicenseFilterChange: (value) => calls.push(['license', value]),
      onTagFilterChange: (value) => calls.push(['tag', value]),
      onStatusFilterChange: (value) => calls.push(['status', value]),
      onSelect: (id) => calls.push(['select', id]),
      onInstall: (resource) => calls.push(['install', resource.id]),
    }),
    { ...io, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );

  try {
    await instance.waitUntilRenderFlush();
    const frame = io.output().replace(/\u001b\[[0-9;]*m/g, '');
    assert.ok(frame.indexOf('Alpha · skill · core') < frame.indexOf('Beta · agent · community'));
    assert.ok(frame.indexOf('Beta · agent · community') < frame.indexOf('Gamma · instruction · local'));
    assert.ok(frame.indexOf('Gamma · instruction · local') < frame.indexOf('Delta · plugin · Claude, Codex'));
    assert.ok(frame.indexOf('Catalog: All') < frame.indexOf('Kind: All'));
    assert.ok(frame.indexOf('Kind: All') < frame.indexOf('License: All'));
    assert.ok(frame.indexOf('License: All') < frame.indexOf('Tag: All'));
    assert.ok(frame.indexOf('Tag: All') < frame.indexOf('Status: All'));
    io.stdin.write('f');
    await new Promise((resolve) => setImmediate(resolve));
    io.stdin.write('bet');
    await new Promise((resolve) => setImmediate(resolve));
    io.stdin.write('\r');
    await new Promise((resolve) => setImmediate(resolve));
    io.stdin.write('1');
    await instance.waitUntilRenderFlush();
    assert.ok(calls.some(([type, value]) => type === 'filter' && value === 'bet'));
    assert.ok(calls.some(([type, value]) => type === 'select' && value === 'agent:beta'));
    io.stdin.write('i');
    await instance.waitUntilRenderFlush();
    assert.ok(calls.some(([type, value]) => type === 'install' && value === 'agent:beta'));
    io.stdin.write('c');
    await instance.waitUntilRenderFlush();
    assert.ok(calls.some(([type, value]) => type === 'catalog' && value === 'community'));
    assert.ok(io.output().includes('Catalog: community'));
    io.stdin.write('k');
    await instance.waitUntilRenderFlush();
    assert.ok(calls.some(([type, value]) => type === 'kind' && value === 'agent'));
    assert.ok(io.output().includes('Kind: agent'));
    io.stdin.write('l');
    await instance.waitUntilRenderFlush();
    assert.deepEqual(calls.at(-1), ['license', 'Apache-2.0']);
    assert.ok(io.output().includes('License: Apache-2.0'));
    io.stdin.write('t');
    await instance.waitUntilRenderFlush();
    assert.deepEqual(calls.at(-1), ['tag', 'release']);
    assert.ok(io.output().includes('Tag: release'));
    io.stdin.write('s');
    await instance.waitUntilRenderFlush();
    assert.deepEqual(calls.at(-1), ['status', 'deprecated']);
    assert.ok(io.output().includes('Status: deprecated'));
  } finally {
    instance.unmount();
  }
});
