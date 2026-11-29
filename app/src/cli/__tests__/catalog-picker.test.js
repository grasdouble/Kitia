'use strict';

const assert = require('node:assert/strict');
const { PassThrough } = require('node:stream');
const { test } = require('node:test');
const { selectCatalogResource } = require('../catalog-picker.ts');

test('the catalog picker renders an aligned table and selects a resource with Enter', async (t) => {
  const resource = {
    catalog: 'platform-team',
    kind: 'skill',
    id: 'assistant-helper',
    status: 'stable',
    description: 'A complete description retained for piped terminal output.',
    source_repository: 'example/platform-team',
  };
  const resources = [resource, { ...resource, catalog: 'personal-tools', source_repository: 'example/personal-tools' }];
  const input = new PassThrough();
  input.isTTY = true;
  input.setRawMode = () => {};
  input.isRaw = false;
  const output = new PassThrough();
  output.isTTY = true;
  output.columns = 120;
  output.rows = 30;
  t.after(() => {
    input.destroy();
    output.destroy();
  });
  let frame = '';
  output.on('data', (chunk) => {
    frame += chunk.toString();
  });

  const selected = selectCatalogResource(resources, input, output);
  input.emit('keypress', '\r', { name: 'return' });
  assert.equal(await selected, resource);

  const plain = frame.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '');
  const [header, row] = plain
    .split(/\r?\n/)
    .filter((line) => line.includes('CATALOG') || line.includes(resource.catalog));
  assert.ok(header && row);
  assert.equal(header.indexOf('CATALOG'), row.indexOf(resource.catalog));
  assert.equal(header.indexOf('KIND'), row.indexOf(resource.kind));
  assert.equal(header.indexOf('ID'), row.indexOf(resource.id));
  assert.equal(header.indexOf('STATUS'), row.indexOf(resource.status));
  assert.equal(header.indexOf('DESCRIPTION'), row.indexOf(resource.description.slice(0, 12)));
});
