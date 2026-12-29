import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';

import { createStandaloneInstallations } from '@grasdouble/kitia-node-adapters/installations';
import { render } from 'ink';

import { waitForOutput } from '../../__tests__/wait-for-output.js';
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
  stdout.columns = 140;
  stdout.rows = 50;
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
    id: 'beta',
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
      installationLifecycle: createStandaloneInstallations({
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
    }),
    { ...io, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );

  try {
    await instance.waitUntilRenderFlush();
    io.stdin.write('i');
    const review = await waitForOutput(io, /\[Install\]/);
    assert.match(review, /Review Install agent: beta/);
    assert.match(review, /example\/team@pinned/);
    io.stdin.write('\r');
    await waitForOutput(io, /Operation completed\./);
    assert.equal(await readFile(join(root, '.agents/agents/beta/reviewer.md'), 'utf8'), 'installed from catalog');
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
    assert.ok(frame.indexOf('skill:alpha') < frame.indexOf('agent:beta'));
    assert.ok(frame.indexOf('agent:beta') < frame.indexOf('instruction:gamma'));
    assert.ok(frame.indexOf('instruction:gamma') < frame.indexOf('Delta'));
    assert.ok(frame.indexOf('RESOURCE') < frame.indexOf('KIND'));
    assert.ok(frame.indexOf('KIND') < frame.indexOf('CATALOG'));
    assert.ok(frame.indexOf('CATALOG') < frame.indexOf('INSTALLED'));
    assert.match(frame, /Search +Kind +Catalog +License +Tag +Status +Sort by/);
    io.stdin.write('f');
    await new Promise((resolve) => setImmediate(resolve));
    io.stdin.write('bet');
    await new Promise((resolve) => setImmediate(resolve));
    io.stdin.write('\r');
    await new Promise((resolve) => setImmediate(resolve));
    assert.ok(calls.some(([type, value]) => type === 'filter' && value === 'bet'));
    io.stdin.write('i');
    await instance.waitUntilRenderFlush();
    assert.ok(calls.some(([type, value]) => type === 'select' && value === 'agent:beta'));
    assert.ok(calls.some(([type, value]) => type === 'install' && value === 'agent:beta'));
    io.stdin.write('c');
    await instance.waitUntilRenderFlush();
    assert.ok(calls.some(([type, value]) => type === 'catalog' && value === 'community'));
    assert.ok(io.output().includes('community'));
    io.stdin.write('k');
    await instance.waitUntilRenderFlush();
    assert.ok(calls.some(([type, value]) => type === 'kind' && value === 'agent'));
    assert.ok(io.output().includes('agent'));
    io.stdin.write('l');
    await instance.waitUntilRenderFlush();
    assert.deepEqual(calls.at(-1), ['license', 'Apache-2.0']);
    assert.ok(io.output().includes('Apache-2.0'));
    io.stdin.write('t');
    await instance.waitUntilRenderFlush();
    assert.deepEqual(calls.at(-1), ['tag', 'release']);
    assert.ok(io.output().includes('release'));
    io.stdin.write('s');
    await instance.waitUntilRenderFlush();
    assert.deepEqual(calls.at(-1), ['status', 'deprecated']);
    assert.ok(io.output().includes('deprecated'));
  } finally {
    instance.unmount();
  }
});

test('TUI catalog browser moves the selected resource with arrows and Enter', async () => {
  const calls = [];
  const io = terminal();
  const instance = render(
    renderCatalogList({
      ...props,
      resources: props.resources.slice(0, 2),
      pluginGroups: [],
      selected: props.resources[0],
      inventory: { scope: 'user', current: [{ managed: true, catalog: 'community', kind: 'agent', id: 'agent:beta' }] },
      onSelect: (id) => calls.push(id),
    }),
    { ...io, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );

  try {
    await instance.waitUntilRenderFlush();
    const frame = io.output().replace(/\u001b\[[0-9;]*m/g, '');
    assert.match(frame, /RESOURCE/);
    assert.match(frame, /KIND/);
    assert.match(frame, /CATALOG/);
    assert.match(frame, /INSTALLED/);
    assert.match(frame, /›/);
    assert.match(frame, /agent:beta .* user /);
    io.stdin.write('\x1B[B');
    await instance.waitUntilRenderFlush();
    io.stdin.write('\r');
    await instance.waitUntilRenderFlush();
    assert.deepEqual(calls, ['agent:beta', 'agent:beta']);
  } finally {
    instance.unmount();
  }
});
