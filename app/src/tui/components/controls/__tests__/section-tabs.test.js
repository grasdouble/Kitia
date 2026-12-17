'use strict';

const assert = require('node:assert/strict');
const React = require('react');
const { test } = require('node:test');
const { renderTerminal } = require('../../../__tests__/render-terminal.js');

test('SectionTabs renders planned section labels and reports tab hit regions', async () => {
  const { SectionTabs } = await import('../section-tabs.mjs');
  const { dashboardControlsLayout } = await import('../control-layout-plan.mjs');
  const plan = dashboardControlsLayout({
    columns: 60,
    part: 'tabs',
    section: 'catalog',
    sectionCounts: { inventory: 4, catalog: 7 },
    focus: 'tabs',
    query: '',
    searchActive: false,
  });
  const regions = [];
  const tabs = plan.lines.map((line) =>
    SectionTabs({
      line,
      width: plan.width,
      section: 'catalog',
      focus: 'tabs',
      onRegion: (item, x, top, bottom) => regions.push({ id: item.id, x, top, bottom }),
    }),
  );
  const frame = await renderTerminal(React.createElement(React.Fragment, null, ...tabs), {
    columns: 60,
    rows: 8,
  });
  assert.ok(frame.includes('Inventory 4'));
  assert.ok(frame.includes('Catalog 7'));
  assert.ok(frame.includes('Marketplace'));
  assert.deepEqual(
    regions.map(({ id }) => id),
    ['inventory', 'catalog', 'marketplace'],
  );
  assert.ok(regions.every(({ top, bottom }) => bottom === top + 1));
});
