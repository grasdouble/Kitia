'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { formatCatalogTable, renderInstalledResources } = require('../resource-tables.ts');

test('resource tables adapt to terminal width without truncating piped output', () => {
  const description = 'A complete description retained for piped terminal output.';
  const resources = [
    {
      catalog: 'platform-team',
      kind: 'skill',
      id: 'assistant-helper',
      status: 'stable',
      scope: 'project',
      description,
      source_repository: 'example/platform-team',
    },
    {
      catalog: 'personal-tools',
      kind: 'skill',
      id: 'assistant-helper',
      status: 'stable',
      scope: 'project',
      description,
      source_repository: 'example/personal-tools',
    },
  ];
  for (const columns of [80, 120]) {
    const terminal = { isTTY: true, columns };
    const catalogLines = formatCatalogTable(resources, terminal)
      .split('\n')
      .map((line) => line.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, ''));
    const catalogHeader = catalogLines[0];
    const catalogRow = catalogLines[1];
    assert.equal(catalogRow.slice(0, catalogHeader.indexOf('KIND')).trim(), resources[0].catalog);
    assert.equal(catalogHeader.indexOf('CATALOG'), catalogRow.indexOf(resources[0].catalog));
    assert.equal(catalogHeader.indexOf('KIND'), catalogRow.indexOf(resources[0].kind));
    assert.equal(catalogHeader.indexOf('ID'), catalogRow.indexOf(resources[0].id));
    assert.equal(catalogHeader.indexOf('STATUS'), catalogRow.indexOf(resources[0].status));
    assert.ok(catalogRow.length <= columns);
    assert.equal(catalogHeader.indexOf('DESCRIPTION'), catalogRow.indexOf(description.slice(0, 12)));

    const installed = renderInstalledResources(resources, terminal)
      .split('\n')
      .map((line) => line.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, ''));
    assert.equal(
      installed[1].slice(installed[0].indexOf('CATALOG'), installed[0].indexOf('KIND') - 1).trim(),
      resources[0].catalog,
    );
    assert.equal(installed[0].indexOf('CATALOG'), installed[1].indexOf(resources[0].catalog));
    assert.equal(installed[0].indexOf('ID'), installed[1].indexOf(resources[0].id));
    assert.equal(installed[0].indexOf('SCOPE'), installed[1].indexOf(resources[0].scope));
    assert.equal(installed[0].indexOf('KIND'), installed[1].indexOf(resources[0].kind));
    assert.equal(installed[0].indexOf('STATUS'), installed[1].indexOf(resources[0].status));
    assert.equal(installed[0].indexOf('DESCRIPTION'), installed[1].indexOf(description.slice(0, 12)));
    assert.ok(installed[1].length <= columns);
  }

  const nonInteractive = { isTTY: false };
  assert.ok(formatCatalogTable(resources.slice(0, 1), nonInteractive).includes(description));
  assert.ok(renderInstalledResources(resources.slice(0, 1), nonInteractive).includes(description));
});
