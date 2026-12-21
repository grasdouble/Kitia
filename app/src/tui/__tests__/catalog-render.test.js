'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const React = require('react');
const { test } = require('node:test');

function childText(node) {
  if (Array.isArray(node)) return node.map(childText).join('');
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (React.isValidElement(node)) return childText(node.props.children);
  return '';
}

function visibleInkText(node, InkText, output = []) {
  if (Array.isArray(node)) {
    for (const child of node) visibleInkText(child, InkText, output);
  } else if (React.isValidElement(node)) {
    if (node.type === InkText) {
      output.push(childText(node.props.children));
      return output;
    }
    visibleInkText(node.props.children, InkText, output);
  }
  return output;
}
function waitForOutput(output, read, predicate, description, timeoutMs = 5_000) {
  return new Promise((resolve, reject) => {
    let timeout;
    const cleanup = () => {
      clearTimeout(timeout);
      output.off('data', onData);
      output.off('end', onEnd);
      output.off('close', onClose);
      output.off('error', onError);
    };
    const check = () => {
      const value = read();
      if (!predicate(value)) return;
      cleanup();
      resolve(value);
    };
    const onData = () => {
      check();
    };
    const onEnd = () => {
      cleanup();
      reject(new Error(`Output ended before ${description}`));
    };
    const onClose = () => {
      cleanup();
      reject(new Error(`Output closed before ${description}`));
    };
    const onError = (error) => {
      cleanup();
      reject(error);
    };
    output.on('data', onData);
    output.once('end', onEnd);
    output.once('close', onClose);
    output.once('error', onError);
    timeout = setTimeout(() => {
      cleanup();
      reject(new Error(`Timed out waiting for ${description}`));
    }, timeoutMs);
    check();
  });
}

async function captureDashboardFrame(
  resources,
  actions = {},
  keys = [],
  dimensions = { columns: 120, rows: 56 },
  errors = [],
) {
  const { PassThrough } = require('node:stream');
  const { runDashboard } = await import('../dashboard.mts');
  const input = new PassThrough();
  input.isTTY = true;
  input.setRawMode = () => {};
  input.ref = () => {};
  input.unref = () => {};
  const output = new PassThrough();
  output.isTTY = true;
  output.columns = dimensions.columns;
  output.rows = dimensions.rows;
  let rendered = '';
  output.on('data', (chunk) => {
    rendered += chunk.toString();
  });
  const done = runDashboard(resources, input, output, errors, actions);
  const waitForDashboardExit = async () => {
    let timeout;
    try {
      return await Promise.race([
        done,
        new Promise((_, reject) => {
          timeout = setTimeout(() => reject(new Error('Dashboard did not exit after stdin closed')), 5_000);
        }),
      ]);
    } finally {
      clearTimeout(timeout);
    }
  };
  const latestFrame = () => {
    const start = rendered.lastIndexOf('\u001b[?2026h');
    const end = rendered.indexOf('\u001b[?2026l', start);
    return start >= 0 && end > start
      ? rendered
          .slice(start, end)
          .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
          .replace(/\u001b\]8;;[^\u001b]*(?:\u0007|\u001b\\)/g, '')
      : '';
  };
  const waitForFrame = (predicate, description) =>
    new Promise((resolve, reject) => {
      let timeout;
      const cleanup = () => {
        clearTimeout(timeout);
        output.off('data', onData);
        output.off('end', onEnd);
        output.off('close', onClose);
        output.off('error', onError);
      };
      const check = () => {
        const frame = latestFrame();
        if (!predicate(frame)) return false;
        cleanup();
        resolve(frame);
        return true;
      };
      const onData = () => {
        check();
      };
      const onEnd = () => {
        cleanup();
        reject(new Error(`Dashboard output ended before rendering ${description}`));
      };
      const onClose = () => {
        cleanup();
        reject(new Error(`Dashboard output closed before rendering ${description}`));
      };
      const onError = (error) => {
        cleanup();
        reject(error);
      };
      if (check()) return;
      output.on('data', onData);
      output.once('end', onEnd);
      output.once('close', onClose);
      output.once('error', onError);
      timeout = setTimeout(() => {
        cleanup();
        reject(new Error(`Dashboard did not render ${description}`));
      }, 10_000);
    });
  try {
    await waitForFrame((frame) => Boolean(frame), 'initial dashboard');
    const projectOnly =
      Array.isArray(resources) &&
      resources.some(({ scope }) => scope === 'project') &&
      !resources.some(({ scope }) => scope === 'user');
    for (const key of projectOnly ? ['2', ...keys] : keys) {
      const previousFrame = latestFrame();
      input.write(key);
      const expectedScreen =
        key === '\x1b'
          ? 'INSTALLED RESOURCES'
          : key === 'v'
            ? 'RESOURCE REVISIONS'
            : key === 'a'
              ? 'ADD FROM CATALOG'
              : key === 'g'
                ? 'CONNECTED CATALOGS'
                : key === 'm'
                  ? 'MARKETPLACE OFFERS'
                  : null;
      await waitForFrame(
        (frame) => frame !== previousFrame && (!expectedScreen || frame.includes(expectedScreen)),
        `the frame after ${JSON.stringify(key)}`,
      );
    }
    return latestFrame();
  } finally {
    input.destroy();
    try {
      await waitForDashboardExit();
    } finally {
      output.destroy();
    }
  }
}

function latestDashboardRawFrame(rendered) {
  const end = rendered.lastIndexOf('\u001b[?2026l');
  const start = rendered.lastIndexOf('\u001b[?2026h', end);
  return start >= 0 && end > start ? rendered.slice(start, end) : '';
}

function latestDashboardFrame(rendered) {
  return latestDashboardRawFrame(rendered)
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\u001b\]8;;[^\u001b]*(?:\u0007|\u001b\\)/g, '');
}

function selectedDetailsFrame(frame) {
  const start = frame.indexOf('DETAILS');
  return start < 0 ? '' : frame.slice(start);
}

function detailBodyText(frame) {
  const rows = frame.split(/\r?\n/);
  const headerRow = rows.findIndex((row) => row.includes('DETAILS'));
  if (headerRow < 0) return '';
  const header = rows[headerRow];
  const detailStart = header.lastIndexOf('│', header.indexOf('DETAILS')) + 1;
  const contentRows = [];
  for (const row of rows.slice(headerRow + 1)) {
    if (row.includes('└')) break;
    const leftBorder = row.indexOf('│', detailStart - 1);
    const contentStart = leftBorder >= 0 ? leftBorder + 1 : detailStart;
    const rightBorder = row.indexOf('│', contentStart);
    contentRows.push(row.slice(contentStart, rightBorder < 0 ? undefined : rightBorder));
  }
  return contentRows.join('').replace(/[\s┌┐└┘─│]/g, '');
}

function appendDetailPage(previous, frame) {
  const next = detailBodyText(frame);
  let overlap = Math.min(previous.length, next.length);
  while (overlap > 0 && previous.slice(-overlap) !== next.slice(0, overlap)) overlap -= 1;
  return previous + next.slice(overlap);
}

async function startInteractiveDashboard(resources, actions = {}, dimensions = { columns: 120, rows: 56 }) {
  const { PassThrough } = require('node:stream');
  const { render } = await import('ink');
  const { createDashboardInputTransport } = await import('../input-transport.mts');
  const { Dashboard } = await import('../dashboard.mts');
  const input = new PassThrough();
  Object.assign(input, { isTTY: true, setRawMode() {}, ref() {}, unref() {} });
  const output = new PassThrough();
  Object.assign(output, { isTTY: true, columns: dimensions.columns, rows: dimensions.rows });
  const transport = createDashboardInputTransport(input, output);
  let rendered = '';
  output.on('data', (chunk) => {
    rendered += chunk.toString();
  });
  let resolveDone;
  let rejectDone;
  let app;
  let finished = false;
  const done = new Promise((resolve, reject) => {
    resolveDone = resolve;
    rejectDone = reject;
  });
  const onFinish = (success) => {
    if (finished) return;
    finished = true;
    try {
      app?.unmount();
    } finally {
      transport.dispose();
      resolveDone(success);
    }
  };
  app = render(React.createElement(Dashboard, { resources, actions, onFinish, mouse: transport.mouse }), {
    stdin: transport.stdin,
    stdout: output,
    exitOnCtrlC: false,
    alternateScreen: true,
    interactive: true,
  });
  transport.enableMouse();
  app.waitUntilExit().catch((error) => {
    if (finished) return;
    finished = true;
    transport.dispose();
    rejectDone(error);
  });
  const frame = () => latestDashboardFrame(rendered);
  const rawFrame = () => latestDashboardRawFrame(rendered);
  const waitRaw = (predicate, description) => waitForOutput(output, rawFrame, predicate, description);
  const wait = (predicate, description) => waitForOutput(output, frame, predicate, description);
  const stop = async () => {
    input.write('\u001b');
    input.write('q');
    let timeout;
    try {
      await Promise.race([
        done,
        new Promise((resolve) => {
          timeout = setTimeout(resolve, 1_000);
        }),
      ]);
    } finally {
      clearTimeout(timeout);
      input.destroy();
      output.destroy();
    }
  };
  input.once('close', () => onFinish(false));
  const initialFrame = await wait((value) => Boolean(value), 'initial interactive frame');
  if (resources.some(({ scope }) => scope === 'project') && !resources.some(({ scope }) => scope === 'user')) {
    input.write('2');
    await wait((value) => value !== initialFrame, 'Project inventory for project-only fixtures');
  }
  return {
    input,
    output,
    done,
    frame,
    rawFrame,
    wait,
    waitRaw,
    stop,
    mouse: transport.mouse,
    flush: app.waitUntilRenderFlush,
  };
}

function clickMouseTarget(dashboard, matchesTarget) {
  const region = dashboard.mouse.getRegions().find(({ target }) => matchesTarget(target));
  assert.ok(region, 'the rendered control has a mouse hit region');
  const x = Math.floor((region.left + region.right) / 2);
  const y = Math.floor((region.top + region.bottom) / 2);
  clickAt(dashboard.input, { x, y });
  return { x, y, region };
}
function clickAt(input, { x, y }) {
  input.write(`\u001b[<0;${x};${y}M\u001b[<0;${x};${y}m`);
}
function renderedTextCell(frame, text) {
  const lines = frame.split(/\r?\n/);
  const row = lines.findIndex((line) => line.includes(text));
  assert.notEqual(row, -1, `visible clickable text ${JSON.stringify(text)}`);
  const start = lines[row].indexOf(text);
  const column = start + Math.floor(text.length / 2);
  return { row, start, column, x: column + 1, y: row + 1 };
}
function clickRenderedText(input, frame, text) {
  const { x, y } = renderedTextCell(frame, text);
  clickAt(input, { x, y });
  return { x, y };
}
function clickRenderedTarget(dashboard, matchesTarget, text, exact = false) {
  const frame = dashboard.frame();
  const cell = renderedTextCell(frame, text);
  const overlappingRegions = dashboard.mouse
    .getRegions()
    .filter(({ left, right, top, bottom }) => cell.x >= left && cell.x <= right && cell.y >= top && cell.y <= bottom);
  const regions = overlappingRegions.filter(({ target }) => matchesTarget(target));
  const region = regions[0];
  assert.ok(
    region,
    `visible ${JSON.stringify(text)} cell ${cell.x},${cell.y} has a matching hit region: ${JSON.stringify(regions)}`,
  );
  if (exact) {
    assert.deepEqual(
      [region.left, region.right, region.top, region.bottom],
      [cell.start + 1, cell.start + text.length, cell.y, cell.y],
      `${JSON.stringify(text)} hit region ${JSON.stringify(region)} must match rendered cell ${cell.x},${cell.y}`,
    );
  }
  clickAt(dashboard.input, { x: cell.x, y: cell.y });
  return { x: cell.x, y: cell.y, region, overlappingRegions };
}
function clickRenderedButtonRow(dashboard, matchesTarget, text, rowOffset) {
  const cell = renderedTextCell(dashboard.frame(), text);
  const x = cell.x;
  const y = cell.y + rowOffset;
  const overlappingRegions = dashboard.mouse
    .getRegions()
    .filter(({ left, right, top, bottom }) => x >= left && x <= right && y >= top && y <= bottom);
  const region = overlappingRegions.find(({ target }) => matchesTarget(target));
  assert.ok(
    region,
    `rendered ${JSON.stringify(text)} cell at ${x},${y} is covered by its measured button region ${JSON.stringify(region)}`,
  );
  clickAt(dashboard.input, { x, y });
  return { x, y, region, overlappingRegions };
}
function assertFocusedInput(dashboard, label) {
  const plainLines = dashboard.frame().split(/\r?\n/);
  assert.ok(
    plainLines.some((line) => line.includes(`› ${label}`)),
    `${label} focus is distinct in monochrome terminals as well as color terminals`,
  );
}
function separatedPanelFrame(frame, title, hasMetadata = false, compact = false) {
  const lines = frame.split(/\r?\n/);
  const titleIndex = lines.findIndex((line) => line.includes(`│ ${title}`));
  assert.ok(titleIndex > 0, `${title} has a visible title row`);
  const left = lines[titleIndex].indexOf(title) - 2;
  const right = lines[titleIndex].indexOf('│', left + 1);
  const panelRow = (index) => lines[index].slice(left, right + 1);
  assert.match(panelRow(titleIndex - 1), /^┌─+┐$/, `${title} has an unlabeled top border`);
  assert.equal(panelRow(titleIndex), `│ ${title}${' '.repeat(right - left - title.length - 2)}│`);
  const bottomIndex = lines.findIndex((line, index) => index > titleIndex && line[left] === '└' && line[right] === '┘');
  assert.ok(bottomIndex > titleIndex + 2, `${title} has a visible body and bottom border`);
  const dividerIndices = lines.flatMap((line, index) =>
    index > titleIndex && index < bottomIndex && /^│ ─+ │$/.test(panelRow(index)) ? [index] : [],
  );
  assert.equal(dividerIndices.length, Number(!compact), `${title} uses the expected header divider`);
  const dividerIndex = dividerIndices[0] ?? titleIndex;
  const header = lines.slice(titleIndex + 1, dividerIndex).map((line) => line.slice(left + 2, right - 1));
  assert.equal(header.length > 0, hasMetadata, `${title} keeps only its existing metadata above the divider`);
  assert.ok(dividerIndex + 1 < bottomIndex, `${title} has a visible body below its divider`);
  return {
    topIndex: titleIndex - 1,
    titleIndex,
    bottomIndex,
    dividerIndex,
    left,
    right,
    header,
    body: lines.slice(dividerIndex + 1, bottomIndex).map((line) => line.slice(left + 2, right - 1)),
  };
}

function catalogProps(resource) {
  return {
    candidates: [resource],
    resources: [],
    catalogs: [],
    query: '',
    filterMode: false,
    catalogFilter: 'all',
    kindFilter: 'all',
    licenseFilter: 'all',
    selectedIndex: 0,
    versionLabel: 'test',
    showDetails: true,
    columns: 300,
    rows: 40,
    controls: {
      columns: 300,
      section: 'catalog',
      focus: 'list',
      query: '',
      searchActive: false,
      filters: [],
      actions: [],
    },
  };
}

test('dashboard exits and unmounts when its input stream closes', async () => {
  const { PassThrough } = require('node:stream');
  const { runDashboard } = await import('../dashboard.mts');
  const input = new PassThrough();
  input.isTTY = true;
  input.setRawMode = () => {};
  input.ref = () => {};
  input.unref = () => {};
  const output = new PassThrough();
  output.isTTY = true;
  output.columns = 80;
  output.rows = 24;
  const done = runDashboard([], input, output);

  input.destroy();
  assert.equal(await done, false);
  output.destroy();
});

test('dashboard colors rows by kind and selection in ANSI', async () => {
  const { execFileSync } = require('node:child_process');
  const { pathToFileURL } = require('node:url');
  const screens = pathToFileURL(path.resolve(__dirname, '../screens.mts')).href;
  const env = { ...process.env, FORCE_COLOR: '1', TERM: 'xterm' };
  delete env.NO_COLOR;
  const script = `
    import React from "react";
    import { render } from "ink";
    import { PassThrough } from "node:stream";
    const { CatalogManagementScreen, CatalogScreen, InventoryScreen } = await import(process.argv[1]);
    const { DASHBOARD_THEME } = await import(new URL("./colors.js", process.argv[1]));
    const resources = [
      { kind: "skill", status: "unmanaged" },
      { kind: "agent", status: "attention", license_status: "Proprietary" },
      { kind: "instruction", status: "unmanaged", managed: false },
      { kind: "other", status: "current", license_status: "Proprietary" },
    ].map((resource) => ({
      catalog: "sample", scope: "project", id: resource.kind + "-one", ...resource,
    }));
    const common = {
      query: "", filterMode: false, catalogFilter: "all", kindFilter: "all",
      versionLabel: "test", showDetails: false, columns: 120, rows: 40,
    };
    const frames = [];
    for (const [component, props] of [
      [CatalogScreen, { candidates: resources, visible: resources, resources: [], catalogs: [],
        licenseFilter: "all", controls: { columns: 120, section: "inventory", showInventorySummary: false, focus: "list", query: "", searchActive: false, filters: [], actions: [] } }],
      [InventoryScreen, { resources, visible: resources, inventoryLabels: new Map(), errors: [], actionMessage: "", catalogAvailable: true, canExecute: true, showUnmanaged: true,
        controls: { columns: 120, section: "inventory", focus: "list", query: "", searchActive: false, filters: [], actions: [] } }],
    ]) {
      for (let selectedIndex = 0; selectedIndex < resources.length; selectedIndex++) {
        const output = new PassThrough();
        output.isTTY = true;
        output.columns = 120;
        output.rows = 40;
        let frame = "";
        let resolveFrame;
        const frameReady = new Promise((resolve) => { resolveFrame = resolve; });
        const write = output.write.bind(output);
        output.write = (chunk, ...args) => {
          frame += chunk.toString();
          const result = write(chunk, ...args);
          return result;
        };
        const instance = render(React.createElement(component, { ...common, ...props, selectedIndex }), {
          stdout: output, stdin: new PassThrough(), stderr: output, exitOnCtrlC: false,
          onRender: resolveFrame,
        });
        await frameReady;
        instance.unmount();
        frames.push(frame);
      }
    }
    const catalogManagementFrames = [];
    const catalogs = [
      { name: "catalog-one", repository: "example/one" },
      { name: "catalog-two", repository: "example/two" },
    ];
    for (let selectedIndex = 0; selectedIndex < catalogs.length; selectedIndex++) {
      const output = new PassThrough();
      output.isTTY = true;
      output.columns = 120;
      output.rows = 40;
      let frame = "";
      let resolveFrame;
      const frameReady = new Promise((resolve) => { resolveFrame = resolve; });
      const write = output.write.bind(output);
      output.write = (chunk, ...args) => {
        frame += chunk.toString();
        const result = write(chunk, ...args);
        return result;
      };
      const input = new PassThrough();
      const instance = render(React.createElement(CatalogManagementScreen, {
        catalogs, catalogResources: [], catalogPluginGroups: [], installedResources: [], selectedIndex, freshness: {},
        canAdd: true, canRemove: true, canEdit: true, canRefresh: true, canTransfer: true,
        versionLabel: "test", showDetails: false, columns: 120, rows: 40,
        controls: {
          columns: 120, section: "catalog", focus: "list", query: "", searchActive: false,
          showSearch: false, filters: [], actions: [],
        },
      }), {
        stdout: output, stdin: input, stderr: output, exitOnCtrlC: false, onRender: resolveFrame,
      });
      await frameReady;
      instance.unmount();
      input.destroy();
      output.destroy();
      catalogManagementFrames.push(frame);
    }
    process.stdout.write(JSON.stringify({
      frames,
      catalogManagementFrames,
      selectedAnsi: DASHBOARD_THEME.terminalAnsi[DASHBOARD_THEME.semantic.selected],
      selectedForeground: DASHBOARD_THEME.semantic.selectedForeground,
      primaryAnsi: DASHBOARD_THEME.terminalAnsi[DASHBOARD_THEME.semantic.accents.primary],
      mutedAnsi: DASHBOARD_THEME.terminalAnsi[DASHBOARD_THEME.semantic.accents.muted],
    }));
  `;
  const { frames, catalogManagementFrames, selectedAnsi, selectedForeground, primaryAnsi, mutedAnsi } = JSON.parse(
    execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script, screens], {
      env,
      encoding: 'utf8',
      timeout: 10000,
    }),
  );
  const selectedBackgroundAnsi = String(Number(selectedAnsi) + 10);
  const selectedBackground = new RegExp(`\\x1b\\[${selectedBackgroundAnsi}m`);
  const ansi = /\x1b\[[0-?]*[ -/]*[@-~]/g;
  for (let screen = 0; screen < 2; screen++) {
    const initialFrame = frames[screen * 4];
    const plainFrame = initialFrame.replace(ansi, '');
    assert.match(plainFrame, /Catalog.*Marketplace/);
    assert.ok(plainFrame.includes('=o.o='), 'the original cat face renders beside the dashboard title');
    assert.ok(plainFrame.includes('\\__|_|__/_/'), 'the complete five-line mascot renders');
    const lines = initialFrame.split(/\r?\n/);
    const plainLines = plainFrame.split(/\r?\n/);
    const tabRow = lines.findIndex(
      (line) => line.includes('Catalog') && line.includes('Marketplace') && !line.includes('Navigation'),
    );
    assert.ok(tabRow >= 5, 'the redesigned tabs follow the full-height dashboard header');
    const activeTab = lines[tabRow];
    assert.ok(activeTab);
    assert.doesNotMatch(activeTab, selectedBackground, 'active tabs do not use a solid selected background');
    const escape = String.fromCharCode(27);
    const selectedLabel = 'Catalog';
    const selectedLabelStart = plainLines[tabRow].indexOf(selectedLabel);
    const count = plainLines[tabRow].slice(selectedLabelStart + selectedLabel.length + 1).match(/^[0-9]+/)?.[0];
    const selectedText = count ? `${selectedLabel} ${count}` : selectedLabel;
    const inactiveText = 'Marketplace';
    assert.ok(
      activeTab.includes(`${escape}[${primaryAnsi}m${selectedText}`),
      'the selected label and count use the primary accent',
    );
    assert.ok(
      activeTab.includes(`${escape}[${mutedAnsi}m${inactiveText}`),
      'unselected labels and counts use the muted accent',
    );
    const topRule = plainLines[tabRow - 1];
    const bottomRule = plainLines[tabRow + 1];
    assert.match(topRule, /┌─+┐/, 'a full-width top rule starts the section strip');
    assert.match(bottomRule, /└─+┘/, 'the strip ends with a continuous bottom rule');
    assert.equal(
      topRule.lastIndexOf('┐') - topRule.indexOf('┌'),
      117,
      'the tab strip spans the dashboard content width',
    );
    assert.equal(bottomRule[selectedLabelStart - 1], '─', 'the active underline extends into its left tab padding');
    assert.equal(
      bottomRule[selectedLabelStart + selectedText.length],
      '─',
      'the active underline extends into its right tab padding',
    );
    assert.ok(
      lines[tabRow + 1].includes(`${escape}[${primaryAnsi}m${'─'.repeat(selectedText.length + 2)}`),
      'the active underline uses the primary accent across the padded tab width',
    );
  }
  for (let screen = 0; screen < 2; screen++) {
    for (let selectedIndex = 0; selectedIndex < 4; selectedIndex++) {
      const frame = frames[screen * 4 + selectedIndex];
      const lines = frame.split('\n');
      const rows = ['skill', 'agent', 'instruction', 'other'].map((kind) => {
        const row = lines.find((line) => line.includes(`${kind}-one`));
        assert.ok(row, `missing ${kind} row on screen ${screen}`);
        return row;
      });
      const selectedRow = rows[selectedIndex];
      assert.match(selectedRow, selectedBackground);
      const unselectedKindColors = [
        [33, 'skill'],
        [36, 'agent'],
        [32, screen ? 'instr' : 'instruction'],
      ];
      for (const [index, [code, label]] of unselectedKindColors.entries()) {
        if (index === selectedIndex) {
          assert.doesNotMatch(rows[index], new RegExp(`\\x1b\\[${code}m`));
          continue;
        }
        assert.match(rows[index], new RegExp(`\\x1b\\[${code}m`));
        assert.match(rows[index], new RegExp(`\\x1b\\[${code}m[\\s\\S]*${label}`));
      }
      if (selectedIndex !== 3) assert.doesNotMatch(rows[3], selectedBackground);
      if (screen) {
        if (selectedIndex !== 1) assert.doesNotMatch(rows[1], /\x1b\[33m/);
        if (selectedIndex !== 2) assert.doesNotMatch(rows[2], /\x1b\[90m/);
        if (selectedIndex !== 3) assert.match(rows[3], /\x1b\[32m/);
        else assert.match(rows[3], selectedBackground);
      } else if (selectedIndex !== 3) {
        assert.match(rows[3], /\x1b\[33m/);
      } else {
        assert.match(rows[3], selectedBackground);
      }
      const plain = rows.map((row) => row.replace(ansi, ''));
      for (const [index, row] of plain.entries()) {
        assert.equal((row.match(/›/g) || []).length, index === selectedIndex ? 1 : 0);
      }
      const screenPlain = frame.replace(ansi, '');
      const screenHeader = screenPlain
        .split(/\r?\n/)
        .find((line) =>
          screen ? /RESOURCE\s+KIND\s+STATUS/.test(line) : /RESOURCE\s+KIND\s+CATALOG\s+INSTALLED/.test(line),
        );
      assert.ok(screenHeader);
      assert.ok(screenHeader.indexOf('RESOURCE') < screenHeader.indexOf('KIND'));
      for (const [index, kind] of ['skill', 'agent', 'instruction', 'other'].entries()) {
        assert.equal(plain[index].indexOf(`${kind}-one`), screenHeader.indexOf('RESOURCE'));
        assert.equal(
          plain[index].indexOf(kind, plain[index].indexOf(`${kind}-one`) + kind.length),
          screenHeader.indexOf('KIND'),
        );
      }
    }
  }
  const inventoryPlain = frames[4].replace(ansi, '');
  assert.match(inventoryPlain, /PROJECT/);
  assert.match(inventoryPlain, /USER/);
  assert.match(inventoryPlain, /UPDATES/);
  const selectedSurfaceForeground = /\x1b\[[0-9;]*97[0-9;]*m/;
  assert.equal(selectedForeground, 'whiteBright');
  const managementPlain = catalogManagementFrames[0].replace(ansi, '');
  const managementHeader = managementPlain
    .split(/\r?\n/)
    .find((line) => /CATALOG/.test(line) && /RESOURCES/.test(line) && /INSTALLED/.test(line));
  assert.ok(managementHeader);
  assert.doesNotMatch(managementHeader, /REPOSITORY/);
  const catalogNames = ['catalog-one', 'catalog-two'];
  for (let selectedIndex = 0; selectedIndex < catalogManagementFrames.length; selectedIndex += 1) {
    const lines = catalogManagementFrames[selectedIndex].split('\n');
    const selectedRow = lines.find((line) => line.includes(catalogNames[selectedIndex]));
    const unselectedRow = lines.find((line) => line.includes(catalogNames[1 - selectedIndex]));
    assert.ok(selectedRow, 'the selected catalog row is visible in the Ink-rendered frame');
    assert.ok(unselectedRow, 'the unselected catalog row is visible in the Ink-rendered frame');
    assert.match(selectedRow, selectedBackground, 'the selected catalog row uses the selection background');
    assert.match(selectedRow, selectedSurfaceForeground, 'the selected catalog row uses the selection foreground');
    assert.doesNotMatch(unselectedRow, selectedBackground, 'the unselected catalog row keeps its normal surface');
  }
});

test('dashboard mouse transport strips fragmented reports without corrupting search input', async () => {
  const { PassThrough } = require('node:stream');
  const { createDashboardInputTransport } = await import('../input-transport.mts');
  const input = new PassThrough();
  Object.assign(input, { isTTY: true, setRawMode() {}, ref() {}, unref() {} });
  const output = new PassThrough();
  output.isTTY = true;
  let terminalModes = '';
  output.on('data', (chunk) => {
    terminalModes += chunk.toString();
  });
  let text = '';
  let mouseClicks = 0;
  const transport = createDashboardInputTransport(input, output);
  transport.stdin.on('data', (chunk) => {
    text += chunk.toString();
  });
  transport.mouse.setHandler(() => {
    mouseClicks += 1;
  });
  transport.mouse.replace('test', [
    {
      left: 2,
      right: 2,
      top: 6,
      bottom: 6,
      target: { type: 'focus', focus: 'search' },
    },
  ]);
  transport.enableMouse();
  input.write('type[');
  input.write('\u001b');
  input.write('[<0;2;6');
  input.write('M');
  input.write('\u001b[<0;2;6m');
  try {
    await waitForOutput(
      transport.stdin,
      () => text,
      (value) => value === 'type[',
      'literal search text',
    );
    assert.equal(mouseClicks, 1);
    transport.dispose();
    assert.match(terminalModes, /\u001b\[\?1006l\u001b\[\?1000l/);
  } finally {
    transport.dispose();
    input.destroy();
    output.destroy();
  }
});

test('I and M switch tabs; Add and Manage Catalog return to their parent lists', { timeout: 10_000 }, async () => {
  const { setImmediate } = require('node:timers/promises');
  const candidate = {
    catalog: 'sample',
    kind: 'skill',
    id: 'candidate',
    description: 'A catalog candidate.',
    license_status: 'MIT',
    source_repository: 'org/repo',
    source_path: 'skills/candidate',
    source_ref: '0123456789abcdef0123456789abcdef01234567',
  };
  const actions = {
    catalogResources: [candidate],
    userCatalogs: [{ name: 'sample', repository: 'https://github.com/org/repo' }],
    checkCatalogFreshness: async () => [],
    plugins: {
      inventory: async () => ({ plugins: [], clients: [], marketplaces: [] }),
      browseRegistered: async () => ({ offers: [], issues: [] }),
    },
  };
  const installed = { ...candidate, id: 'installed', scope: 'project', status: 'current', managed: true };
  const dashboard = await startInteractiveDashboard([installed], actions);
  const inventory = 'INSTALLED RESOURCES';
  const browse = 'ADD FROM CATALOG';
  const catalogs = 'CONNECTED CATALOGS';
  const pressToSection = async (key, heading) => {
    dashboard.input.write(key);
    await dashboard.wait((frame) => frame.includes(heading), `${JSON.stringify(key)} opens ${heading}`);
  };
  const hasDetails = (frame) => /DETAILS|FRESHNESS/.test(frame);
  const assertIgnoredKeys = async (heading, keys) => {
    for (const key of keys) {
      const detailsWereVisible = hasDetails(dashboard.frame());
      dashboard.input.write(key);
      // Standalone Escape is buffered by the input transport to detect fragmented escape sequences.
      if (key === '\x1b') await new Promise((resolve) => setTimeout(resolve, 40));
      else await setImmediate();
      // D triggers a fresh frame in any section, after Ink consumes the preceding key.
      dashboard.input.write('d');
      const frame = await dashboard.wait(
        (value) => hasDetails(value) !== detailsWereVisible,
        `details toggle after ${JSON.stringify(key)}`,
      );
      assert.ok(frame.includes(heading), `${JSON.stringify(key)} must not leave ${heading}`);
    }
  };
  const assertSearchInput = async (heading) => {
    dashboard.input.write('f');
    await dashboard.wait((frame) => frame.includes(heading) && frame.includes('▏'), `${heading} search focus`);
    let query = '';
    for (const key of 'ibma123') {
      dashboard.input.write(key);
      query += key;
      await dashboard.wait(
        (frame) => frame.includes(heading) && frame.includes(`${query}▏`),
        `${heading} search: ${query}`,
      );
    }
    dashboard.input.write('\x1b');
    await dashboard.wait((frame) => frame.includes(heading) && !frame.includes('▏'), `${heading} search closes`);
  };
  try {
    await dashboard.wait((frame) => frame.includes(inventory) && hasDetails(frame), 'initial Inventory details');
    await assertIgnoredKeys(inventory, ['1', '2', '3', '\x1b']);
    await assertSearchInput(inventory);
    await pressToSection('a', browse);
    await assertIgnoredKeys(browse, ['1', '2', '3', 'g']);
    await assertSearchInput(browse);
    await pressToSection('\x1b', inventory);
    await pressToSection('g', catalogs);
    await assertIgnoredKeys(catalogs, ['1', '2', '3']);
    await pressToSection('\x1b', inventory);
    await pressToSection('m', 'PLUGINS');
    await pressToSection('a', 'MARKETPLACE OFFERS');
    await pressToSection('i', inventory);
    dashboard.input.write('q');
    assert.equal(await dashboard.done, true);
  } finally {
    await dashboard.stop();
  }
});

test('A opens Add from Catalog and catalog management without resources', async () => {
  for (const keys of [['a'], ['g', '\u001b', 'a']]) {
    const frame = await captureDashboardFrame([], {}, keys);
    assert.ok(frame.includes('ADD FROM CATALOG'));
    assert.ok(frame.includes('No matching catalog resources.'));
  }
});

test('dashboard keyboard focus follows Search, Kind, Catalog, and License controls', async () => {
  const resources = [
    {
      catalog: 'alpha',
      kind: 'skill',
      id: 'alpha-skill',
      scope: 'project',
      managed: true,
      status: 'current',
      license_status: 'MIT',
      license_spdx: 'MIT',
      source_repository: 'org/alpha',
    },
    {
      catalog: 'alpha',
      kind: 'agent',
      id: 'alpha-agent',
      scope: 'project',
      managed: true,
      status: 'current',
      license_status: 'Apache-2.0',
      license_spdx: 'Apache-2.0',
      source_repository: 'org/alpha',
    },
    {
      catalog: 'beta',
      kind: 'skill',
      id: 'beta-skill',
      scope: 'project',
      managed: true,
      status: 'current',
      license_status: 'GPL-3.0-only',
      license_spdx: 'GPL-3.0-only',
      source_repository: 'org/beta',
    },
  ];
  const dashboard = await startInteractiveDashboard(resources);
  try {
    dashboard.input.write('f');
    await dashboard.wait((frame) => frame.includes('Search') && frame.includes('▏'), 'focused search input');
    assertFocusedInput(dashboard, 'Search');
    let beforeFocus = dashboard.rawFrame();
    dashboard.input.write('\t');
    await dashboard.waitRaw((frame) => frame !== beforeFocus, 'Kind focus after Search');
    assertFocusedInput(dashboard, 'Kind');
    dashboard.input.write('\r');
    await dashboard.wait((frame) => frame.includes('✓ All kinds'), 'kind option list with the selected value marked');
    dashboard.input.write('\u001b[B');
    await dashboard.wait((frame) => /›\s+agent/.test(frame), 'kind option highlighted');
    dashboard.input.write('\r');
    await dashboard.wait((frame) => frame.includes('agent▾') && frame.includes('1 results'), 'kind filter committed');

    beforeFocus = dashboard.rawFrame();
    dashboard.input.write('\t');
    await dashboard.waitRaw((frame) => frame !== beforeFocus, 'Catalog focus after Kind');
    assertFocusedInput(dashboard, 'Catalog');
    dashboard.input.write('\r');
    await dashboard.wait(
      (frame) => frame.includes('✓ All catalogs'),
      'catalog option list with the selected value marked',
    );
    dashboard.input.write('\u001b[B');
    await dashboard.wait((frame) => /›\s+alpha(?:\s|│)/.test(frame), 'catalog option highlighted');
    dashboard.input.write('\r');
    await dashboard.wait(
      (frame) => frame.includes('alpha▾') && frame.includes('1 results'),
      'catalog filter committed',
    );

    beforeFocus = dashboard.rawFrame();
    dashboard.input.write('\t');
    await dashboard.waitRaw((frame) => frame !== beforeFocus, 'License focus after Catalog');
    assertFocusedInput(dashboard, 'License');
    dashboard.input.write('\r');
    await dashboard.wait(
      (frame) => frame.includes('✓ All licenses'),
      'license option list with the selected value marked',
    );
    dashboard.input.write('\u001b[B');
    await dashboard.wait((frame) => /›\s+Apache-2.0/.test(frame), 'license option highlighted');
    dashboard.input.write('\r');
    await dashboard.wait((frame) => frame.includes('Apache-2.0▾'), 'license filter committed');
    dashboard.input.write('f');
    await dashboard.wait((frame) => frame.includes('Search') && frame.includes('▏'), 'search input focus');
    assertFocusedInput(dashboard, 'Search');
    dashboard.input.write('alpha-agent');
    await dashboard.wait((frame) => frame.includes('alpha-agent▏'), 'typed search text');
  } finally {
    await dashboard.stop();
  }
});

test('The startup loading modal fits after Inventory filters in short terminals', async () => {
  for (const columns of [80, 47]) {
    const frame = await captureDashboardFrame(
      () => new Promise(() => {}),
      { refreshInventory: async () => ({ resources: [], errors: [] }) },
      [],
      { columns, rows: 24 },
    );
    assert.match(
      frame,
      /Search[\s\S]*Kind[\s\S]*Catalog[\s\S]*License[\s\S]*Refresh inventory[\s\S]*Hide unmanaged[\s\S]*┌─ LOADING [\s\S]*Loading inventory and catalogs[\s\S]*└─+┘/,
    );
  }
});

test('startup still reports progress when there is no space below the filters', async () => {
  const frame = await captureDashboardFrame(() => new Promise(() => {}), {}, [], { columns: 40, rows: 12 });
  assert.match(frame, /┌─ LOADING [\s\S]*Loading inventory[\s\S]*└─+┘/);
  assert.equal(frame.split(/\r?\n/).length, 12);
});

test('dashboard dialogs keep the resource workspaces and shortcut panel in place', async () => {
  for (const kind of ['skill', 'agent', 'instruction']) {
    const resource = { id: `${kind}-fixture`, kind, scope: 'project', managed: true, status: 'current' };
    const catalogResources = [{ ...resource, id: `${kind}-candidate`, catalog: 'alpha' }];
    const dashboard = await startInteractiveDashboard(
      [resource],
      { catalogResources, execute: async () => assert.fail('opening a dialog must not execute it') },
      { columns: 160, rows: 55 },
    );
    try {
      const beforeInventory = await dashboard.wait((frame) => frame.includes('SHORTCUTS'), 'Inventory shortcuts');
      dashboard.input.write('\x1b[3~');
      const uninstall = await dashboard.wait((frame) => frame.includes('CONFIRM UNINSTALL'), 'uninstall dialog');
      for (const label of ['INSTALLED RESOURCES', resource.id, 'SHORTCUTS']) {
        const { row, start } = renderedTextCell(beforeInventory, label);
        assert.equal(uninstall.split(/\r?\n/)[row].slice(start, start + label.length), label);
      }
      dashboard.input.write('\x1b');
      await dashboard.wait((frame) => !frame.includes('CONFIRM UNINSTALL'), 'uninstall dismissed');
      dashboard.input.write('a');
      const beforeBrowse = await dashboard.wait(
        (frame) => frame.includes(catalogResources[0].id) && frame.includes('ADD FROM CATALOG'),
        'Browse resources',
      );
      dashboard.input.write('\r');
      const options = await dashboard.wait((frame) => frame.includes('INSTALL OPTIONS'), 'install dialog');
      for (const label of ['ADD FROM CATALOG', catalogResources[0].id, 'SHORTCUTS']) {
        const { row, start } = renderedTextCell(beforeBrowse, label);
        assert.equal(options.split(/\r?\n/)[row].slice(start, start + label.length), label);
      }
    } finally {
      await dashboard.stop();
    }
  }
});

test('an oversized dialog scrolls by keyboard and wheel without moving the background or exposing hidden buttons', async () => {
  const paths = Array.from({ length: 19 }, (_, index) => `/fixtures/tracked-path-${index + 1}`);
  const resources = ['long-uninstall', 'other-resource'].map((id) => ({
    id,
    kind: 'skill',
    scope: 'project',
    managed: true,
    status: 'current',
    paths,
  }));
  const dashboard = await startInteractiveDashboard(
    resources,
    { execute: async () => assert.fail('cancel must not uninstall anything') },
    { columns: 120, rows: 27 },
  );
  try {
    const before = await dashboard.wait((frame) => /›\s+long-uninstall/.test(frame), 'first inventory resource');
    const otherRow = renderedTextCell(before, 'other-resource');
    dashboard.input.write('\x1b[3~');
    const opened = await dashboard.wait((frame) => frame.includes('Shift+↑/↓ scroll'), 'clipped dialog');
    assert.match(opened, /CONFIRM UNINSTALL/);
    assert.doesNotMatch(opened, /tracked-path-19|│ CANCEL │/);
    assert.equal(
      dashboard.mouse.getRegions().some(({ target }) => target.type === 'modal-choice'),
      false,
    );
    clickAt(dashboard.input, otherRow);
    dashboard.input.write(`\x1b[<65;${otherRow.x};${otherRow.y}M`);
    const caption = renderedTextCell(opened, 'Shift+↑/↓ scroll');
    dashboard.input.write('\x1b[1;2B');
    await dashboard.wait((frame) => !frame.includes('CONFIRM UNINSTALL'), 'keyboard scrolls the title out of view');
    for (let count = 0; count < paths.length + 10 && !dashboard.frame().includes('│ CANCEL │'); count += 1) {
      const previous = dashboard.frame();
      dashboard.input.write(`\x1b[<65;${caption.x};${caption.y}M`);
      await dashboard.wait((frame) => frame !== previous, 'wheel scrolls the next dialog row');
    }
    const scrolled = dashboard.frame();
    assert.match(scrolled, /tracked-path-19/);
    clickRenderedTarget(dashboard, (target) => target.type === 'modal-choice' && target.index === 0, '│ CANCEL │');
    const closed = await dashboard.wait(
      (frame) => !frame.includes('Shift+↑/↓ scroll'),
      'Cancel closes the scrolled dialog',
    );
    assert.equal(closed, before, 'background selection and layout are unchanged after modal input');
  } finally {
    await dashboard.stop();
  }
});

test('Inventory switches the list between User and Project without showing target paths', async () => {
  const resources = [
    { id: 'user-skill', kind: 'skill', scope: 'user', managed: true },
    { id: 'project-skill', kind: 'skill', scope: 'project', managed: true },
    { id: 'project-instruction', kind: 'instruction', scope: 'project', managed: true },
    { id: 'user-agent', kind: 'agent', scope: 'user', managed: true },
  ];
  const dashboard = await startInteractiveDashboard(resources, {
    targets: { project: '/test/workspace', user: '/test/home' },
  });
  try {
    const initial = dashboard.frame();
    assert.match(initial, /user-skill[\s\S]*user-agent/);
    assert.doesNotMatch(initial, /project-skill|project-instruction|\/test\/home/);
    assert.match(initial, /╭─+┬─+╮ ╭─+╮\n │› User │  Project │ │ Hide unmanaged │\n ╰─+┴─+╯ ╰─+╯/);
    assert.ok(
      initial.indexOf('Search resources') < initial.indexOf('Manage Catalog') &&
        initial.indexOf('Manage Catalog') < initial.indexOf('│› User │'),
      'filters and action buttons render before the User / Project switch',
    );
    const shortcutPanel = initial.slice(initial.indexOf('SHORTCUTS'));
    assert.match(shortcutPanel, /1 User \/ 2 Project/);
    assert.match(shortcutPanel, /←\/→ scope/);
    assert.doesNotMatch(initial.slice(0, initial.indexOf('SHORTCUTS')), /switch scope|1 User \/ 2 Project/);
    clickRenderedTarget(
      dashboard,
      (target) => target.type === 'inventory-scope' && target.scope === 'project',
      '│  Project │',
    );
    const project = await dashboard.wait(
      (frame) => frame.includes('│  User │› Project │') && frame.includes('project-instruction'),
      'Project scope and rows',
    );
    assert.match(project, /│  User │› Project │/);
    assert.match(project, /project-skill/);
    assert.doesNotMatch(project, /user-skill|user-agent|\/test\/workspace/);
    dashboard.input.write('\x1b[D');
    await dashboard.wait(
      (frame) => frame.includes('│› User │') && frame.includes('user-skill'),
      'User rows after Left',
    );
    dashboard.input.write('2');
    await dashboard.wait(
      (frame) => frame.includes('│› Project │') && frame.includes('project-skill'),
      'Project rows after direct shortcut',
    );
  } finally {
    await dashboard.stop();
  }
});

test('Inventory refresh repopulates an empty view, preserves filters, and keeps the previous list on failure', async () => {
  let snapshot = {
    resources: [
      { id: 'existing', kind: 'skill', scope: 'user', managed: true, status: 'current' },
      { id: 'local-review', kind: 'agent', scope: 'user', managed: false, status: 'unmanaged' },
    ],
    errors: [],
  };
  let fail = false;
  const loading = Promise.withResolvers();
  const dashboard = await startInteractiveDashboard([], {
    refreshInventory: async () => {
      if (fail) throw new Error('Scan unavailable.');
      await loading.promise;
      return snapshot;
    },
  });
  try {
    await dashboard.wait(
      (frame) => frame.includes('0 results') && frame.includes('Refresh inventory'),
      'refresh is available beneath the filters even without a selected resource',
    );
    clickRenderedTarget(
      dashboard,
      (target) => target.type === 'action' && target.action === 'refresh-inventory',
      'Refresh inventory',
    );
    const pending = await dashboard.wait(
      (frame) => frame.includes('Refreshing inventory...'),
      'inventory refresh reports progress',
    );
    assert.match(pending, /Search resources…/);
    assert.match(
      pending,
      /All kinds▾.*All catalogs▾.*All licenses▾[\s\S]*Refresh inventory[\s\S]*Hide unmanaged[\s\S]*┌─ LOADING [\s\S]*Refreshing inventory[\s\S]*\(___\/____\)[\s\S]*SHORTCUTS[\s\S]*R refresh inventory[\s\S]*Q quit/,
    );
    assert.equal(
      dashboard.mouse.getRegions().some(({ target }) => target.type === 'filter-open'),
      false,
    );
    loading.resolve();
    const initialRefresh = await dashboard.wait(
      (frame) =>
        frame.includes('existing') &&
        frame.includes('local-review') &&
        frame.includes('2 results') &&
        frame.includes('Refresh inventory'),
      'refresh discovers resources and shows unmanaged copies by default',
    );
    assert.doesNotMatch(initialRefresh, /Inventory refreshed/);

    fail = true;
    dashboard.input.write('r');
    await dashboard.wait(
      (frame) => frame.includes('Scan unavailable.') && frame.includes('local-review') && frame.includes('existing'),
      'a failed refresh reports the error and retains the last scan',
    );

    fail = false;
    snapshot = {
      resources: [{ id: 'local-rules', kind: 'agent', scope: 'user', managed: false, status: 'unmanaged' }],
      errors: [],
    };
    dashboard.input.write('r');
    const refreshed = await dashboard.wait(
      (frame) =>
        frame.includes('local-rules') &&
        frame.includes('1 results') &&
        frame.includes('Refresh inventory') &&
        frame.includes('Hide unmanaged'),
      'retry uses the new scan and keeps unmanaged resources visible',
    );
    assert.doesNotMatch(refreshed, /Scan unavailable|local-review|existing|Inventory refreshed/);
  } finally {
    loading.resolve();
    await dashboard.stop();
  }
});

test('Update all is independent of inventory filters and ignores non-skill updates', async () => {
  const update = (kind, id, scope, managed = true) => ({
    id,
    kind,
    scope,
    managed,
    status: managed ? 'attention' : 'unmanaged',
    issues: managed ? [{ code: 'UPDATE_AVAILABLE' }] : [],
  });
  const resources = [
    update('skill', 'project-skill', 'project'),
    update('skill', 'user-skill', 'user'),
    update('agent', 'project-agent', 'project'),
    update('instruction', 'project-instruction', 'project'),
  ];
  const received = [];
  const updatePending = Promise.withResolvers();
  const dashboard = await startInteractiveDashboard(resources, {
    updateSkills: async (scope) => {
      received.push(scope);
      await updatePending.promise;
      return {
        resources: [{ ...resources[0], status: 'current', issues: [] }, ...resources.slice(1)],
        errors: [],
        messages: ['Updated project-skill.'],
        failures: [],
      };
    },
  });
  try {
    assert.ok(dashboard.frame().includes('Update all (1)'));
    dashboard.input.write('2');
    await dashboard.wait(
      (frame) => frame.includes('│› Project │') && frame.includes('project-agent'),
      'Project inventory',
    );
    dashboard.input.write('f');
    await dashboard.wait((frame) => frame.includes('Search') && frame.includes('▏'), 'search input focus');
    dashboard.input.write('project-agent');
    const filtered = await dashboard.wait(
      (frame) => frame.includes('project-agent▏') && frame.includes('Update all (1)'),
      'filtered inventory retains the active-scope Update all action',
    );
    assert.doesNotMatch(filtered, /project-skill[^\r\n]*\n/);
    clickRenderedTarget(
      dashboard,
      (target) => target.type === 'action' && target.action === 'update-all',
      'Update all (1)',
    );
    const pending = await dashboard.wait(
      (frame) => frame.includes('Updating eligible skills...') && frame.includes('Update all (1)'),
      'bulk update keeps Inventory controls visible while loading',
    );
    assert.match(pending, /All kinds▾.*All catalogs▾/);
    assert.match(pending, /SHORTCUTS/);
    updatePending.resolve();
    await dashboard.wait(
      (frame) => frame.includes('Updated project-skill.') && frame.includes('Update all (0)'),
      'the active scope finishes and has no updates left',
    );
    assert.deepEqual(received, ['project']);
    dashboard.input.write('\r');
    await dashboard.wait((frame) => !frame.includes('project-agent▏'), 'leave search before using a scope shortcut');
    dashboard.input.write('1');
    const user = await dashboard.wait(
      (frame) => frame.includes('user-skill') && frame.includes('Update all (1)'),
      'the User update remains available',
    );
    assert.doesNotMatch(user, /Updated project-skill\./);
  } finally {
    await dashboard.stop();
  }

  let emptyCalls = 0;
  const empty = await startInteractiveDashboard(
    [
      update('agent', 'agent-update', 'user'),
      { id: 'current-skill', kind: 'skill', scope: 'project', managed: true, status: 'current' },
      update('instruction', 'instruction-update', 'project'),
      update('local-skill', 'local-skill', 'project', false),
    ],
    {
      updateSkills: async () => {
        emptyCalls += 1;
        return { resources: [], errors: [], messages: ['No skill updates available.'], failures: [] };
      },
      execute: async () => ({ code: 0 }),
    },
  );
  try {
    const zeroUpdates = await empty.wait(
      (frame) => frame.includes('Update resource'),
      'an individual agent can update',
    );
    const disabledButton = renderedTextCell(zeroUpdates, 'Update all (0)');
    assert.ok(disabledButton, 'the disabled button remains visible');
    assert.doesNotMatch(zeroUpdates, /Shift\+U update all/);
    assert.ok(
      !empty.mouse.getRegions().some(({ target }) => target.type === 'action' && target.action === 'update-all'),
    );
    clickAt(empty.input, disabledButton);
    await empty.flush();
    empty.input.write('U');
    await empty.flush();
    assert.equal(emptyCalls, 0);
    assert.doesNotMatch(empty.frame(), /CONFIRM UPDATE/);
    empty.input.write('u');
    await empty.wait((frame) => frame.includes('CONFIRM UPDATE'), 'lowercase u still opens the single update');
  } finally {
    await empty.stop();
  }
});

test('Inventory can hide and restore unmanaged copies without changing inventory totals or search', async () => {
  const kindsAndScopes = [
    ['skill', 'project'],
    ['skill', 'user'],
    ['agent', 'project'],
    ['agent', 'user'],
    ['instruction', 'project'],
  ];
  const resources = kindsAndScopes.flatMap(([kind, scope]) =>
    [true, false].map((managed) => ({
      kind,
      scope,
      managed,
      status: managed ? 'current' : 'unmanaged',
      catalog: managed ? 'toolkit' : '-',
      id: `${managed ? 'tracked' : 'local'}-${kind.slice(0, 3)}-${scope}`,
    })),
  );
  const dashboard = await startInteractiveDashboard(resources);
  const hasResults = (count) => (frame) => new RegExp(`\\b${count} results`).test(frame);
  try {
    const shown = await dashboard.wait(
      (frame) => frame.includes('Hide unmanaged') && hasResults(4)(frame),
      'User artifacts, including unmanaged copies, are shown by default',
    );
    assert.match(shown, /Catalog 10\b/);
    for (const { id, scope } of resources) assert.equal(shown.includes(id), scope === 'user', id);

    clickRenderedTarget(
      dashboard,
      (target) => target.type === 'action' && target.action === 'toggle-unmanaged',
      'Hide unmanaged',
    );
    const hidden = await dashboard.wait(
      (frame) => frame.includes('Show unmanaged') && hasResults(2)(frame),
      'the button hides unmanaged User artifacts',
    );
    for (const { id, managed, scope } of resources) assert.equal(hidden.includes(id), managed && scope === 'user', id);
    clickRenderedTarget(
      dashboard,
      (target) => target.type === 'action' && target.action === 'toggle-unmanaged',
      'Show unmanaged',
    );
    const restored = await dashboard.wait(hasResults(4), 'the button restores unmanaged User artifacts');
    for (const { id, scope } of resources) assert.equal(restored.includes(id), scope === 'user', id);
    dashboard.input.write('h');
    await dashboard.wait(
      (frame) => frame.includes('Show unmanaged') && hasResults(2)(frame),
      'H hides unmanaged User artifacts',
    );
    dashboard.input.write('h');
    await dashboard.wait(
      (frame) => frame.includes('Hide unmanaged') && hasResults(4)(frame),
      'H restores unmanaged User artifacts',
    );
    dashboard.input.write('2');
    const project = await dashboard.wait(hasResults(6), 'the unmanaged preference persists across scopes');
    for (const { id, scope } of resources) assert.equal(project.includes(id), scope === 'project', id);
    for (let index = 0; index < 3; index += 1) {
      dashboard.input.write('\t');
      await require('node:timers/promises').setImmediate();
    }
    await dashboard.wait(
      (frame) => frame.includes('› Hide unmanaged') && hasResults(6)(frame),
      'Tab focus shows a plain marker on the unmanaged button',
    );
    dashboard.input.write('\r');
    await dashboard.wait(
      (frame) => frame.includes('› Show unmanaged') && hasResults(3)(frame),
      'Enter activates the Tab-focused unmanaged button',
    );
    dashboard.input.write('\r');
    await dashboard.wait(
      (frame) => frame.includes('› Hide unmanaged') && hasResults(6)(frame),
      'Enter restores unmanaged results without highlighting the button',
    );
    dashboard.input.write('f');
    await dashboard.wait((frame) => frame.includes('TYPE to search'), 'Inventory search is active');
    dashboard.input.write('local-');
    await dashboard.wait((frame) => frame.includes('local-▏') && hasResults(3)(frame), 'search finds the local copies');
    clickRenderedTarget(
      dashboard,
      (target) => target.type === 'action' && target.action === 'toggle-unmanaged',
      'Hide unmanaged',
    );
    const hiddenSearch = await dashboard.wait(
      (frame) => frame.includes('Show unmanaged') && frame.includes('local-') && hasResults(0)(frame),
      'the button closes search editing while preserving its query',
    );
    assert.doesNotMatch(hiddenSearch, /local-▏/);
    dashboard.input.write('\r');
    await dashboard.wait(
      (frame) => frame.includes('Show unmanaged') && frame.includes('local-') && hasResults(0)(frame),
      'Enter keeps the search query without toggling the button again',
    );
    clickRenderedTarget(
      dashboard,
      (target) => target.type === 'action' && target.action === 'toggle-unmanaged',
      'Show unmanaged',
    );
    await dashboard.wait(
      (frame) => frame.includes('Hide unmanaged') && frame.includes('local-') && hasResults(3)(frame),
      'the button restores results using the retained query',
    );
  } finally {
    await dashboard.stop();
  }
});

test('dashboard requires explicit installed copy selection when another copy is unreadable or edited', async () => {
  const repository = 'example/catalog';
  const id = 'reviewer';
  const sourcePath = 'agents/reviewer.agent.md';
  const claude = '.claude/agents/reviewer.md';
  const copilot = '.github/agents/reviewer.agent.md';
  let copies = [];
  let copyWarning;
  const reviewed = [];
  const dashboard = await startInteractiveDashboard(
    [{ kind: 'agent', id, scope: 'project', catalog: 'Team', source_path: sourcePath, source_repository: repository }],
    {
      contributionOptions: async () => ({ copies, copyWarning, catalogs: [{ name: 'Team', repository }], sourcePath }),
      contributionDestinations: async () => assert.fail('an installed contribution cannot change destinations'),
      reviewContribution: async (request) => {
        reviewed.push(request.copy);
        throw new Error('Review stopped by fixture');
      },
      submitContribution: async () => assert.fail('copy selection does not authorize submission'),
    },
    { columns: 120, rows: 42 },
  );
  try {
    await dashboard.wait((frame) => frame.includes('Propose local changes'), 'managed contribution action is visible');
    clickRenderedTarget(
      dashboard,
      (target) => target.type === 'action' && target.action === 'contribute',
      'Propose local changes',
    );
    const clean = await dashboard.wait(
      (frame) => frame.includes('No eligible local changes'),
      'clean installed copies',
    );
    assert.doesNotMatch(clean, /REVIEW FILES/);
    copies = [claude, copilot];
    dashboard.input.write('r');
    const multiple = await dashboard.wait(
      (frame) => frame.includes('Select one changed copy'),
      'two edits require a choice',
    );
    assert.doesNotMatch(multiple, /REVIEW FILES/);
    copies = [claude];
    copyWarning = `Could not verify every installed copy. Select a verified changed copy explicitly. ${copilot}: unreadable`;
    dashboard.input.write('r');
    const mixed = await dashboard.wait(
      (frame) => frame.includes('Could not verify every installed copy'),
      'mixed copy warning',
    );
    assert.doesNotMatch(mixed, /REVIEW FILES/);
    clickRenderedTarget(
      dashboard,
      (target) => target.type === 'modal-select' && target.group === 'copy' && target.action === 'toggle',
      'Select one changed copy',
    );
    const menu = await dashboard.wait((frame) => frame.includes(`› ${claude}`), 'verified choice is offered');
    assert.doesNotMatch(menu, /\.github\/agents\/reviewer\.agent\.md.*▾/);
    clickRenderedTarget(dashboard, (target) => target.type === 'modal-option' && target.group === 'copy', claude);
    await dashboard.wait((frame) => frame.includes('REVIEW FILES'), 'explicit choice enables review');
    clickRenderedTarget(
      dashboard,
      (target) => target.type === 'contribution-action' && target.action === 'review',
      'REVIEW FILES',
    );
    await dashboard.wait(
      (frame) => frame.includes('Review stopped by fixture'),
      'only the explicit choice is reviewed',
    );
    assert.deepEqual(reviewed, [claude]);
  } finally {
    await dashboard.stop();
  }
});

test('dashboard previews an installed artifact deletion and publishes only after confirmation', async () => {
  const repository = 'example/catalog';
  const id = 'reviewer';
  const copy = '.claude/agents/reviewer.md';
  const sourcePath = 'private-tools/peer-review.md';
  const submissions = [];
  const dashboard = await startInteractiveDashboard(
    [{ kind: 'agent', id, scope: 'project', catalog: 'Team', source_path: sourcePath, source_repository: repository }],
    {
      contributionOptions: () => ({ copies: [copy], catalogs: [{ name: 'Team', repository }], sourcePath }),
      contributionDestinations: async () => assert.fail('installed artifacts must use the recorded path'),
      reviewContribution: async (request) => {
        assert.deepEqual(request, {
          selector: { kind: 'agent', id, scope: 'project', installed: true, catalog: 'Team' },
          copy,
          catalog: 'Team',
          destination: sourcePath,
          exclude: [],
        });
        return {
          id,
          repository,
          sourcePath,
          stamp: 'a'.repeat(64),
          baseBranch: 'main',
          baseCommit: 'b'.repeat(40),
          pushRepository: repository,
          visibility: 'private',
          createFork: false,
          excluded: [],
          blocked: [],
          title: 'fix(agent): update reviewer',
          body: 'Remove the reviewer agent.',
          files: [
            {
              source: copy,
              path: sourcePath,
              change: 'delete',
              size: 0,
              sha256: 'c'.repeat(64),
              text: '',
              patch: 'deleted file mode 100644\n-Original reviewer text',
              executable: false,
            },
          ],
        };
      },
      submitContribution: async (submission) => {
        submissions.push(submission);
        return `https://github.com/${repository}/pull/98`;
      },
    },
    { columns: 120, rows: 42 },
  );
  try {
    await dashboard.wait((frame) => frame.includes('Propose local changes'), 'managed contribution action is visible');
    clickRenderedTarget(
      dashboard,
      (target) => target.type === 'action' && target.action === 'contribute',
      'Propose local changes',
    );
    await dashboard.wait(
      (frame) => frame.includes('Recorded source path') && frame.includes(sourcePath),
      'the recorded destination is shown',
    );
    clickRenderedTarget(
      dashboard,
      (target) => target.type === 'contribution-action' && target.action === 'review',
      'REVIEW FILES',
    );
    await dashboard.wait(
      (frame) => frame.includes('DELETE') && frame.includes('Original reviewer text'),
      'the deletion is visible in review',
    );
    dashboard.input.write('s');
    await dashboard.wait(
      (frame) => frame.includes('Confirm publication') && frame.includes('1 deletion'),
      'publication separately confirms deletion',
    );
    assert.deepEqual(submissions, []);
    clickRenderedTarget(
      dashboard,
      (target) => target.type === 'contribution-action' && target.action === 'create',
      'CREATE PR',
    );
    await dashboard.wait((frame) => frame.includes('/pull/98'), 'the provider PR URL is displayed');
    assert.equal(submissions.length, 1);
  } finally {
    await dashboard.stop();
  }
});

for (const dimensions of [
  { columns: 120, rows: 56 },
  { columns: 100, rows: 32 },
  { columns: 84, rows: 24 },
]) {
  test(`dashboard contribution reviews and confirms publication at ${dimensions.columns}x${dimensions.rows}`, async () => {
    const kind = 'skill';
    const id = 'local-contribution';
    const scope = 'project';
    const first = `.agents/skills/${id}/SKILL.md`;
    const second = `.claude/skills/${id}/SKILL.md`;
    const blocked = `.agents/skills/${id}/.env`;
    const automatic = `.agents/skills/${id}/.cache`;
    const repository = 'example/catalog';
    const extraFiles = [
      ...Array.from({ length: 37 }, (_, index) => [`assets/data-${index}.txt`, `Sample ${index}`]),
      ['assets/guide.md', 'Asset guide bytes'],
      ['reference/deep/guide.md', 'Deep reference bytes'],
    ].map(([name, text]) => ({
      source: `.agents/skills/${id}/${name}`,
      path: `skills/${id}/${name}`,
      size: text.length,
      sha256: 'e'.repeat(64),
      text,
      executable: false,
    }));
    const submissions = [];
    const requests = [];
    const initialReview = Promise.withResolvers();
    const finalReview = Promise.withResolvers();
    const publication = Promise.withResolvers();
    const dashboard = await startInteractiveDashboard(
      [{ kind, id, scope, catalog: '-', managed: false, status: 'unmanaged', paths: [first, second] }],
      {
        contributionOptions: () => ({ copies: [first, second], catalogs: [{ name: 'Example', repository }] }),
        contributionDestinations: async () => ['alternate', 'skills'],
        reviewContribution: async (request) => {
          requests.push(request);
          if (requests.length === 1) await initialReview.promise;
          if (requests.length === 2) await finalReview.promise;
          const excluded = request.exclude.includes(blocked);
          return {
            stamp: (excluded ? 'b' : 'a').repeat(64),
            id,
            repository,
            pushRepository: repository,
            visibility: 'private',
            createFork: false,
            baseBranch: 'main',
            baseCommit: (requests.length === 1 ? '1' : '2').repeat(40),
            title: 'feat(skill): add local contribution',
            body: 'A local contribution.\nReviewed by the catalog team.',
            blocked: excluded ? [] : [blocked],
            excluded: [...request.exclude, automatic],
            files: [
              {
                source: first,
                path: `skills/${id}/SKILL.md`,
                size: 11,
                sha256: 'c'.repeat(64),
                text: 'Skill bytes',
                executable: false,
              },
              ...(!excluded
                ? [
                    {
                      source: blocked,
                      path: `skills/${id}/.env`,
                      size: 10,
                      sha256: 'd'.repeat(64),
                      text: null,
                      executable: false,
                    },
                  ]
                : []),
              ...extraFiles,
            ],
          };
        },
        submitContribution: async (submission) => {
          submissions.push(submission);
          await publication.promise;
          return `https://github.com/${repository}/pull/12`;
        },
      },
      dimensions,
    );
    const waitForContributionLoader = async (message, heading) => {
      const loading = await dashboard.wait(
        (frame) =>
          frame.includes('LOADING') &&
          frame.includes(message) &&
          (frame.includes('(-.-  )___') || frame.includes('(-.-)')),
        `shared contribution loader: ${message}`,
      );
      assert.ok(loading.includes(heading));
      assert.ok(loading.includes('Version '));
      assert.ok(loading.indexOf('Version ') < loading.indexOf('LOADING'));
      return loading;
    };
    try {
      await dashboard.wait(
        (frame) => frame.includes(id) && frame.includes('Contribute'),
        'contribution action is visible',
      );
      clickRenderedTarget(
        dashboard,
        (target) => target.type === 'action' && target.action === 'contribute',
        'Contribute',
      );
      const option = (group, index) => (target) =>
        target.type === 'modal-option' && target.group === group && target.index === index;
      await dashboard.wait(
        (frame) => frame.includes('Select one local copy') && frame.includes('Select a directory'),
        'multiple choices are uncommitted',
      );
      dashboard.input.write('\r');
      await dashboard.wait(
        (frame) => frame.includes(repository) && frame.includes('Example ▴'),
        'Enter opens the catalog menu',
      );
      dashboard.input.write('\u001b');
      await dashboard.wait(
        (frame) => frame.includes('Select one local copy') && frame.includes('Example ▾'),
        'Escape dismisses only the menu',
      );
      clickRenderedTarget(
        dashboard,
        (target) => target.type === 'modal-select' && target.action === 'toggle' && target.group === 'copy',
        'Select one local copy',
      );
      await dashboard.wait(
        (frame) => frame.includes(`› ${first}`) && frame.includes(second),
        'click opens the copy menu without choosing a copy',
      );
      assert.equal(requests.length, 0);
      clickRenderedTarget(dashboard, option('copy', 0), first);
      await dashboard.wait(
        (frame) => frame.includes(`${first} ▾`) && !frame.includes(`› ${first}`),
        'click commits the first copy',
      );
      dashboard.input.write('\t');
      await dashboard.flush();
      dashboard.input.write('\r');
      await dashboard.wait(
        (frame) => frame.includes('› alternate') && frame.includes('Select a directory ▴'),
        'Tab and Enter open the directory menu',
      );
      dashboard.input.write('\u001b[B');
      await dashboard.wait(
        (frame) => frame.includes('› skills') && frame.includes('Select a directory ▴'),
        'Down highlights a directory without committing it',
      );
      dashboard.input.write('\r');
      await dashboard.wait(
        (frame) => frame.includes('skills ▾') && frame.includes('REVIEW FILES') && !frame.includes('› skills'),
        'Enter commits the highlighted directory',
      );
      clickRenderedTarget(
        dashboard,
        (target) => target.type === 'contribution-action' && target.action === 'review',
        'REVIEW FILES',
      );
      await waitForContributionLoader('Reviewing local files', 'CONTRIBUTE TO A CATALOG');
      initialReview.resolve();
      await dashboard.wait(
        (frame) => frame.includes('Publication blocked:') && frame.includes('private'),
        'blocked review shows visibility',
      );
      assert.equal(requests[0].destination, 'skills');
      assert.equal(
        dashboard.mouse
          .getRegions()
          .some(({ target }) => target.type === 'contribution-action' && target.action === 'confirm'),
        false,
      );
      assert.equal(submissions.length, 0);
      clickRenderedTarget(
        dashboard,
        (target) => target.type === 'contribution-action' && target.action === 'toggle',
        'EXCLUDE FILE',
      );
      await dashboard.wait(
        (frame) =>
          frame.includes('INCLUDE FILE') && frame.includes('CONTINUE') && !frame.includes('Publication blocked:'),
        'exclusion is reviewed before sending',
      );
      const reviewScreen = dashboard.frame();
      assert.match(reviewScreen, /FILE TREE/);
      assert.match(reviewScreen, /assets\//);
      assert.doesNotMatch(reviewScreen, /INSTALLED RESOURCES/);
      if (dimensions.columns >= 96) assert.match(reviewScreen, /FILE TREE[^\n]*File preview/);
      else {
        assert.doesNotMatch(reviewScreen, /File preview/);
        dashboard.input.write('v');
        await dashboard.wait(
          (frame) => frame.includes('File preview') && frame.includes('│ FILE TREE │'),
          'the narrow screen switches to the preview',
        );
        dashboard.input.write('v');
        await dashboard.wait(
          (frame) => frame.includes('FILE TREE') && !frame.includes('File preview'),
          'the narrow screen returns to the tree',
        );
      }
      const { x, y } = renderedTextCell(dashboard.frame(), 'FILE TREE');
      dashboard.input.write(`\u001b[<65;${x};${y}M`);
      await dashboard.wait(
        (frame) =>
          !/[├└]── SKILL\.md/.test(frame) && frame.includes(`○ skills/${id}/.env`) && frame.includes('INCLUDE FILE'),
        'scrolling the tree keeps the excluded file open',
      );
      dashboard.input.write(`\u001b[<64;${x};${y}M`);
      await dashboard.wait((frame) => /[├└]── SKILL\.md/.test(frame), 'scrolling back reveals the entry file');
      const entry = (target) => target.type === 'contribution-tree-file';
      clickRenderedTarget(dashboard, entry, 'SKILL.md');
      await dashboard.wait(
        (frame) => frame.includes('1 │ Skill bytes') && frame.includes('File preview'),
        'a tree row opens the preview',
      );
      dashboard.input.write('\u001b[A');
      await dashboard.wait(
        (frame) => /› ○ [├└]── \.env/.test(frame) && frame.includes(`✓ skills/${id}/SKILL.md`),
        'moving the cursor does not open the excluded file',
      );
      dashboard.input.write('\r');
      await dashboard.wait(
        (frame) => frame.includes('INCLUDE FILE') && !frame.includes('Skill bytes'),
        'Enter opens the original file under the cursor',
      );
      clickMouseTarget(
        dashboard,
        (target) =>
          target.type === 'modal-select' && target.action === 'toggle' && target.group === 'contribution-file',
      );
      await dashboard.wait(
        (frame) => frame.includes('Find a file · 41 matches'),
        'the picker opens for a large review',
      );
      dashboard.input.write('nothing-matches');
      await dashboard.wait(
        (frame) => frame.includes('No matching files'),
        'empty results are visible without changing the selected file',
      );
      dashboard.input.write('\u001b');
      await dashboard.wait(
        (frame) => frame.includes('INCLUDE FILE') && !frame.includes('Find a file'),
        'Escape keeps the previously selected excluded file',
      );
      dashboard.input.write('/');
      await dashboard.wait(
        (frame) => frame.includes('Find a file · 41 matches'),
        'the search shortcut reopens the picker',
      );
      dashboard.input.write('GUIDE.md');
      await dashboard.wait(
        (frame) => frame.includes('2 matches') && frame.includes('reference/deep'),
        'search identifies same-named files by directory',
      );
      dashboard.input.write(' deep');
      await dashboard.wait(
        (frame) => frame.includes('Find a file · 1 match') && frame.includes('reference/deep'),
        'folder terms narrow the search',
      );
      dashboard.input.write('\r');
      await dashboard.wait(
        (frame) =>
          frame.includes('File preview') && frame.includes('Deep reference bytes') && !frame.includes('Find a file'),
        'Enter opens the exact matched file',
      );
      dashboard.input.write('/');
      await dashboard.wait((frame) => frame.includes('Find a file'), 'search can be reopened from a different file');
      dashboard.input.write('SKILL.md');
      await dashboard.wait(
        (frame) => frame.includes('Find a file · 1 match') && frame.includes('✓ SKILL.md'),
        'the entry file is searchable',
      );
      clickRenderedTarget(dashboard, option('contribution-file', 0), '✓ SKILL.md');
      await dashboard.wait(
        (frame) => frame.includes('Skill bytes') && !frame.includes('Find a file'),
        'a mouse selection opens the entry file',
      );
      clickRenderedTarget(
        dashboard,
        (target) => target.type === 'contribution-action' && target.action === 'excluded',
        'EXCLUDED',
      );
      await dashboard.wait(
        (frame) =>
          frame.includes(`› [Manual] ${blocked}`) &&
          frame.includes(`[Automatic] ${automatic}`) &&
          !frame.includes('File preview'),
        'the exclusions view displays the omitted path',
      );
      clickRenderedTarget(
        dashboard,
        (target) => target.type === 'contribution-excluded-file',
        `[Automatic] ${automatic}`,
      );
      await dashboard.wait(
        (frame) => frame.includes('Automatic exclusions cannot be restored') && !frame.includes('INCLUDE FILE'),
        'automatic exclusions cannot be restored',
      );
      dashboard.input.write('\r');
      await dashboard.flush();
      assert.deepEqual(
        requests.map(({ exclude }) => exclude),
        [[]],
      );
      dashboard.input.write('\u001b[A');
      await dashboard.wait(
        (frame) => frame.includes(`› [Manual] ${blocked}`) && frame.includes('INCLUDE FILE'),
        'the manual exclusion can be restored',
      );
      if (dimensions.rows === 24) dashboard.input.write('\r');
      else
        clickRenderedTarget(
          dashboard,
          (target) => target.type === 'contribution-action' && target.action === 'include',
          'INCLUDE FILE',
        );
      await dashboard.wait(
        (frame) =>
          frame.includes('1 excluded file') && frame.includes(automatic) && frame.includes('Publication blocked:'),
        'restoring a known blocked file immediately restores the warning',
      );
      assert.equal(requests.length, 1);
      dashboard.input.write('f');
      await dashboard.wait(
        (frame) => frame.includes('Content hidden: potential secret') && frame.includes('EXCLUDE FILE'),
        'the restored file is selected again',
      );
      clickRenderedTarget(
        dashboard,
        (target) => target.type === 'contribution-action' && target.action === 'toggle',
        'EXCLUDE FILE',
      );
      await dashboard.wait(
        (frame) =>
          frame.includes('INCLUDE FILE') && frame.includes('CONTINUE') && !frame.includes('Publication blocked:'),
        'excluding the file again allows the proposal to continue',
      );
      assert.equal(requests.length, 1);
      clickRenderedTarget(
        dashboard,
        (target) => target.type === 'contribution-action' && target.action === 'details',
        'PR DETAILS',
      );
      await dashboard.wait(
        (frame) =>
          frame.includes('Pull request title') &&
          frame.includes('feat(skill): add local contribution') &&
          frame.includes('A local contribution.') &&
          frame.includes('Reviewed by the catalog team.'),
        'PR details show the description on separate rows',
      );
      clickRenderedTarget(
        dashboard,
        (target) => target.type === 'contribution-field' && target.field === 'body',
        'Reviewed by the catalog team.',
      );
      await dashboard.wait(
        (frame) => frame.includes('Reviewed by the catalog team.▏'),
        'the body editor keeps the previous lines visible',
      );
      dashboard.input.write('\r');
      await dashboard.wait(
        (frame) => frame.includes('Reviewed by the catalog team.') && !frame.includes('Reviewed by the catalog team.▏'),
        'Enter adds a description line',
      );
      dashboard.input.write('Ready for review.');
      await dashboard.wait((frame) => frame.includes('Ready for review.▏'), 'the third line is editable');
      dashboard.input.write('\u001b');
      await dashboard.wait(
        (frame) => frame.includes('Ready for review.') && !frame.includes('Ready for review.▏'),
        'Escape leaves the edited description visible',
      );
      dashboard.input.write('s');
      const validating = await waitForContributionLoader('Validating the proposal', 'REVIEW CONTRIBUTION');
      assert.match(validating, /CONTINUE/);
      finalReview.resolve();
      await dashboard.wait(
        (frame) => frame.includes('Files or destination changed') && !frame.includes('CREATE PR'),
        'a new base requires another review before confirmation',
      );
      dashboard.input.write('s');
      await dashboard.wait(
        (frame) => frame.includes('Confirm publication') && frame.includes('CREATE PR'),
        'publication requires its own confirmation',
      );
      assert.equal(submissions.length, 0);
      assert.deepEqual(
        requests.map(({ exclude }) => exclude),
        [[], [blocked], [blocked]],
      );
      dashboard.input.write('\u001b');
      await dashboard.wait(
        (frame) => frame.includes('REVIEW CONTRIBUTION') && !frame.includes('Confirm publication'),
        'cancel returns to the review screen',
      );
      dashboard.input.write('s');
      await dashboard.wait(
        (frame) => frame.includes('Confirm publication') && frame.includes('CREATE PR'),
        'confirmation can be reopened',
      );
      clickRenderedTarget(
        dashboard,
        (target) => target.type === 'contribution-action' && target.action === 'create',
        'CREATE PR',
      );
      const submitting = await waitForContributionLoader('Submitting contribution', 'CREATE PULL REQUEST');
      assert.match(submitting, /CREATE PULL REQUEST/);
      assert.match(submitting, /CREATE PR/);
      publication.resolve();
      await dashboard.wait(
        (frame) => frame.includes('PULL REQUEST CREATED') && frame.includes('/pull/12') && frame.includes('CLOSE'),
        'created pull request and close button are visible',
      );
      assert.deepEqual(
        submissions.map(({ request, stamp }) => ({ copy: request.copy, exclude: request.exclude, stamp })),
        [{ copy: first, exclude: [blocked], stamp: 'b'.repeat(64) }],
      );
      assert.equal(submissions[0].body, 'A local contribution.\nReviewed by the catalog team.\nReady for review.');
      clickRenderedTarget(
        dashboard,
        (target) => target.type === 'contribution-action' && target.action === 'close',
        'CLOSE',
      );
      await dashboard.wait(
        (frame) => frame.includes('INSTALLED RESOURCES') && frame.includes(id) && frame.includes('Contribute'),
        'closing restores the selected inventory artifact',
      );
    } catch (error) {
      throw new Error(`${error.message}\n${dashboard.frame()}`, { cause: error });
    } finally {
      await dashboard.stop();
    }
  });
}

test('filter popovers stay anchored, preserve the committed choice, and accept pointer selection', async () => {
  const resources = [
    {
      catalog: 'toolkit',
      kind: 'skill',
      id: 'toolkit-skill',
      scope: 'project',
      managed: true,
      status: 'current',
      license_status: 'MIT',
      license_spdx: 'MIT',
      source_repository: 'org/toolkit',
    },
    {
      catalog: 'team',
      kind: 'agent',
      id: 'team-agent',
      scope: 'project',
      managed: true,
      status: 'current',
      license_status: 'Apache-2.0',
      license_spdx: 'Apache-2.0',
      source_repository: 'org/team',
    },
  ];
  const dashboard = await startInteractiveDashboard(resources, {
    userCatalogs: [
      { name: 'toolkit', repository: 'org/toolkit' },
      { name: 'team', repository: 'org/team' },
    ],
  });
  try {
    const before = dashboard.frame();
    const workspaceRow = before.split(/\r?\n/).findIndex((line) => line.includes('INSTALLED RESOURCES'));
    assert.notEqual(workspaceRow, -1, 'the workspace is visible before opening the popup');
    clickRenderedTarget(dashboard, (target) => target.type === 'filter-open' && target.filter === 'kind', 'All kinds');
    const opened = await dashboard.wait((frame) => frame.includes('✓ All kinds'), 'anchored kind menu');
    const lines = opened.split(/\r?\n/);
    const fieldRow = lines.findIndex((line) => line.includes('All kinds▾'));
    assert.notEqual(fieldRow, -1, 'the source selector remains visible');
    const closedLines = before.split(/\r?\n/);
    const closedFieldRow = closedLines.findIndex((line) => line.includes('All kinds▾'));
    const fieldStart = closedLines[closedFieldRow].indexOf('All kinds▾') - 2;
    const fieldBottomRow = closedLines.findIndex((line, index) => index > closedFieldRow && line[fieldStart] === '╰');
    assert.notEqual(fieldBottomRow, -1, 'the closed selector has a lower border');
    const popupTopRow = lines.findIndex((line, index) => index >= fieldBottomRow && line[fieldStart] === '╭');
    assert.equal(popupTopRow, fieldBottomRow, 'the popup replaces the lower-border row without a gap or overlap');
    assert.match(lines[popupTopRow + 1], /✓ All kinds/, 'the first option follows directly below the shared border');
    assert.equal(
      lines.findIndex((line) => line.includes('INSTALLED RESOURCES')),
      workspaceRow,
      'opening the popup does not push the workspace down',
    );
    assert.ok(
      lines.some((line) => line.includes('›') && line.includes('✓ All kinds')),
      'the active and committed options are visibly marked',
    );

    dashboard.input.write('\u001b[B');
    const moved = await dashboard.wait(
      (frame) => /›\s+agent/.test(frame),
      'keyboard highlight moves to another choice',
    );
    assert.ok(moved.includes('✓ All kinds'), 'moving the highlight does not change the committed filter');
    dashboard.input.write('\u001b');
    const closed = await dashboard.wait((frame) => !frame.includes('✓ All kinds'), 'Escape closes the popup');
    assert.ok(closed.includes('All kinds▾'), 'Escape leaves the filter value unchanged');

    clickRenderedTarget(
      dashboard,
      (target) => target.type === 'filter-open' && target.filter === 'catalog',
      'All catalogs',
    );
    const catalogMenu = await dashboard.wait((frame) => frame.includes('✓ All catalogs'), 'catalog popup opens');
    assert.ok(
      catalogMenu.includes('toolkit') && catalogMenu.includes('team'),
      'catalog choices remain visible by name',
    );
    const borderRegions = dashboard.mouse
      .getRegions()
      .filter(({ target }) => target.type === 'filter-dismiss' && target.filter === 'catalog');
    assert.equal(borderRegions.length, 2, 'both popup border rows capture pointer input');
    const bottomBorder = borderRegions.reduce((bottom, region) => (region.top > bottom.top ? region : bottom));
    clickAt(dashboard.input, {
      x: Math.floor((bottomBorder.left + bottomBorder.right) / 2),
      y: bottomBorder.top,
    });
    const borderClosed = await dashboard.wait(
      (frame) => !frame.includes('✓ All catalogs'),
      'popup border dismisses the menu',
    );
    assert.ok(
      borderClosed.includes('All catalogs▾') && borderClosed.includes('2 results'),
      'clicking the popup border dismisses without applying a choice',
    );
    const { DashboardMouseRegions } = await import('../input-transport.mts');
    const mouse = new DashboardMouseRegions();
    let dispatched;
    const overlap = { left: 8, right: 12, top: 20, bottom: 20 };
    mouse.replace('inventory-rows', [{ ...overlap, target: { type: 'row', screen: 'inventory', index: 1 } }]);
    mouse.replace('controls-filters', [{ ...overlap, target: { type: 'filter-dismiss', filter: 'catalog' } }]);
    mouse.setHandler((target) => {
      dispatched = target;
    });
    mouse.dispatch({
      x: 10,
      y: 20,
      button: 0,
      modifiers: { shift: false, alt: false, ctrl: false },
    });
    assert.deepEqual(
      dispatched,
      { type: 'filter-dismiss', filter: 'catalog' },
      'popup border clicks take precedence over overlapping workspace rows',
    );
    clickRenderedTarget(
      dashboard,
      (target) => target.type === 'filter-open' && target.filter === 'catalog',
      'All catalogs',
    );
    await dashboard.wait((frame) => frame.includes('✓ All catalogs'), 'catalog popup reopens after border dismissal');
    clickRenderedTarget(
      dashboard,
      (target) => target.type === 'filter-option' && target.filter === 'catalog' && target.value === 'toolkit',
      'toolkit',
    );
    const selected = await dashboard.wait(
      (frame) => frame.includes('toolkit▾') && frame.includes('1 results'),
      'pointer selection commits the catalog filter',
    );
    assert.ok(selected.includes('Catalog 2'), 'filtered results preserve the unfiltered section count');
  } finally {
    await dashboard.stop();
  }
});

test('short narrow terminals clip filter menus and scroll the active option into view', async () => {
  const names = Array.from({ length: 8 }, (_, index) => `source${index}`);
  const resources = names.map((catalog, index) => ({
    catalog,
    kind: 'skill',
    id: `resource-${index}`,
    scope: 'project',
    managed: true,
    status: 'current',
    license_status: 'MIT',
    license_spdx: 'MIT',
    source_repository: `org/${catalog}`,
  }));
  const dashboard = await startInteractiveDashboard(
    resources,
    {
      userCatalogs: names.map((name) => ({ name, repository: `org/${name}` })),
    },
    { columns: 47, rows: 20 },
  );
  try {
    clickRenderedTarget(
      dashboard,
      (target) => target.type === 'filter-open' && target.filter === 'catalog',
      'All catalogs',
    );
    await dashboard.wait((frame) => frame.includes('✓ All catalogs'), 'short-terminal catalog popup');
    for (const name of names) {
      dashboard.input.write('\u001b[B');
      await dashboard.wait((frame) => new RegExp(`›\\s+${name}`).test(frame), `${name} becomes the highlighted choice`);
    }
    const scrolled = dashboard.frame();
    const lines = scrolled.split(/\r?\n/);
    assert.ok(lines.length <= 20, "the popup remains inside the terminal's row bounds");
    assert.ok(
      lines.every((line) => Array.from(line).length <= 47),
      'popup rows remain clipped to terminal width',
    );
    const activeRow = lines.findIndex((line) => /›\s+source7/.test(line));
    assert.ok(
      activeRow >= 0 && activeRow + 1 < 20 && lines[activeRow + 1].includes('╰'),
      'the scrolled menu keeps its bottom border inside the terminal',
    );
    clickRenderedTarget(
      dashboard,
      (target) => target.type === 'filter-option' && target.filter === 'catalog' && target.value === 'source7',
      'source7',
    );
    await dashboard.wait((frame) => frame.includes('source7▾'), 'scrolled choice remains pointer-selectable');
  } finally {
    await dashboard.stop();
  }
});

test('narrow inventory preserves direct C/K/L filters and visible control focus', async () => {
  const resources = [
    {
      catalog: 'alpha',
      kind: 'agent',
      id: 'alpha-agent',
      scope: 'project',
      managed: true,
      status: 'current',
      license_status: 'Apache-2.0',
      license_spdx: 'Apache-2.0',
      source_repository: 'org/alpha',
    },
    {
      catalog: 'alpha',
      kind: 'agent',
      id: 'alpha-agent-mit',
      scope: 'project',
      managed: true,
      status: 'current',
      license_status: 'MIT',
      license_spdx: 'MIT',
      source_repository: 'org/alpha',
    },
    {
      catalog: 'alpha',
      kind: 'skill',
      id: 'alpha-skill',
      scope: 'project',
      managed: true,
      status: 'current',
      license_status: 'MIT',
      license_spdx: 'MIT',
      source_repository: 'org/alpha',
    },
    {
      catalog: 'beta',
      kind: 'skill',
      id: 'beta-skill',
      scope: 'project',
      managed: true,
      status: 'current',
      license_status: 'GPL-3.0-only',
      license_spdx: 'GPL-3.0-only',
      source_repository: 'org/beta',
    },
  ];
  const dashboard = await startInteractiveDashboard(
    resources,
    {
      userCatalogs: [
        { name: 'alpha', repository: 'org/alpha' },
        { name: 'beta', repository: 'org/beta' },
      ],
    },
    { columns: 47, rows: 60 },
  );
  try {
    dashboard.input.write('c');
    await dashboard.wait((frame) => frame.includes('alpha▾'), 'direct C catalog filter');
    assert.ok(dashboard.frame().includes('3 results'), `direct C result set:\n${dashboard.frame()}`);
    let beforeShortcut = dashboard.rawFrame();
    dashboard.input.write('k');
    await dashboard.waitRaw((frame) => frame !== beforeShortcut, 'direct K shortcut redraw');
    const kindFrame = dashboard.frame();
    assert.ok(kindFrame.includes('agent▾') && kindFrame.includes('2 results'), `direct K kind filter:\n${kindFrame}`);
    beforeShortcut = dashboard.rawFrame();
    dashboard.input.write('l');
    await dashboard.waitRaw((frame) => frame !== beforeShortcut, 'direct L shortcut redraw');
    const licenseFrame = dashboard.frame();
    assert.ok(
      licenseFrame.includes('Apache-2.0▾') && licenseFrame.includes('1 results'),
      `direct L license filter:\n${licenseFrame}`,
    );
    assert.ok(dashboard.frame().includes('Catalog 4'), 'direct filters leave the unfiltered count intact');

    dashboard.input.write('f');
    await dashboard.wait((frame) => frame.includes('▏'), 'compact search focus');
    assertFocusedInput(dashboard, 'Search');
    const beforeFocus = dashboard.rawFrame();
    dashboard.input.write('\t');
    await dashboard.waitRaw((frame) => frame !== beforeFocus, 'compact Kind focus after Search');
    assertFocusedInput(dashboard, 'Kind');
  } finally {
    await dashboard.stop();
  }
});
test('tabs, compact and boxed filters, and menus stay clickable across responsive widths', async () => {
  const resources = [
    {
      catalog: 'alpha',
      kind: 'skill',
      id: 'alpha-skill',
      scope: 'project',
      managed: true,
      status: 'current',
    },
    {
      catalog: 'beta',
      kind: 'agent',
      id: 'beta-agent',
      scope: 'project',
      managed: true,
      status: 'current',
    },
  ];
  for (const dimensions of [
    { columns: 160, rows: 40 },
    { columns: 120, rows: 56 },
    { columns: 94, rows: 56 },
    { columns: 93, rows: 56 },
    { columns: 47, rows: 60 },
    { columns: 56, rows: 40 },
  ]) {
    const dashboard = await startInteractiveDashboard(resources, {}, dimensions);
    try {
      const frame = dashboard.frame();
      const catalogTabLabel = 'Catalog 2';
      const sectionLabels = [catalogTabLabel, 'Marketplace'];
      assert.ok(
        sectionLabels.every((label) => frame.includes(label)),
        'tabs show current unfiltered section counts',
      );
      assert.equal(
        frame.split(/\r?\n/).filter((line) => sectionLabels.every((label) => line.includes(label))).length,
        1,
        `all sections remain on one tab row at ${dimensions.columns} columns`,
      );
      if (dimensions.columns === 56) {
        const beforeTabFocus = dashboard.rawFrame();
        dashboard.input.write('\t');
        await dashboard.waitRaw((next) => next !== beforeTabFocus, 'Tab moves focus to the section tabs at 56 columns');
        const focusedFrame = dashboard.frame();
        assert.ok(focusedFrame.includes('› Catalog 2'), 'the focused tab indicator remains visible');
        assert.equal(
          focusedFrame.split(/\r?\n/).filter((line) => sectionLabels.every((label) => line.includes(label))).length,
          1,
          'Tab focus does not wrap the section labels at 56 columns',
        );

        const beforeShiftTab = dashboard.rawFrame();
        dashboard.input.write('\u001b[Z');
        await dashboard.waitRaw((next) => next !== beforeShiftTab, 'Shift+Tab returns from section tabs at 56 columns');
        const shiftedFrame = dashboard.frame();
        assert.ok(!shiftedFrame.includes('› Catalog 2'), 'Shift+Tab moves focus back off the active tab');
        assert.equal(
          shiftedFrame.split(/\r?\n/).filter((line) => sectionLabels.every((label) => line.includes(label))).length,
          1,
          'Shift+Tab leaves all section labels on one row at 56 columns',
        );
      }
      assert.ok(
        ['Search resources…', 'All kinds', 'All catalogs', 'All licenses'].every((value) => frame.includes(value)),
        `input values remain visible at ${dimensions.columns} columns`,
      );
      const labels = ['Search', 'Kind', 'Catalog', 'License'].map((label) => {
        const row = frame
          .split(/\r?\n/)
          .findIndex((line, index) => index > 7 && new RegExp(`\\b${label}\\b`).test(line));
        assert.notEqual(row, -1, `${label} label remains visible`);
        return { row, column: frame.split(/\r?\n/)[row].indexOf(label) };
      });
      assert.deepEqual(
        labels,
        [...labels].sort((left, right) => left.row - right.row || left.column - right.column),
        'focus and visual order stays Search, Kind, Catalog, License',
      );

      const { row, column } = renderedTextCell(frame, 'Search resources');
      const lines = frame.split(/\r?\n/);
      const filterRows = [-1, 0, 1].filter((offset) => offset === 0 || lines[row + offset]?.[column] === '─');
      for (const rowOffset of filterRows) {
        clickRenderedButtonRow(
          dashboard,
          (target) => target.type === 'focus' && target.focus === 'search',
          'Search resources',
          rowOffset,
        );
        await dashboard.wait((next) => next.includes('▏'), `Search field row ${rowOffset} receives focus`);
        dashboard.input.write('\u001b');
        await dashboard.wait((next) => !next.includes('▏'), `Search field row ${rowOffset} releases focus`);
      }
      for (const rowOffset of filterRows) {
        clickRenderedButtonRow(
          dashboard,
          (target) => target.type === 'filter-open' && target.filter === 'catalog',
          'All catalogs',
          rowOffset,
        );
        await dashboard.wait((next) => next.includes('✓ All catalogs'), `Catalog field row ${rowOffset} opens menu`);
        dashboard.input.write('\u001b');
        await dashboard.wait((next) => !next.includes('✓ All catalogs'), `Catalog field row ${rowOffset} closes menu`);
      }
      clickRenderedTarget(
        dashboard,
        (target) => target.type === 'filter-open' && target.filter === 'catalog',
        'All catalogs',
      );
      await dashboard.wait((next) => next.includes('✓ All catalogs'), 'catalog menu after summary cards');
      clickRenderedTarget(
        dashboard,
        (target) => target.type === 'filter-option' && target.filter === 'catalog' && target.value === 'alpha',
        'alpha',
      );
      await dashboard.wait((next) => next.includes('alpha▾'), 'catalog option selected by its visible cell');
      assert.ok(dashboard.frame().includes('Catalog 2'), 'filtering never changes the unfiltered installed tab count');

      clickRenderedTarget(
        dashboard,
        (target) => target.type === 'filter-open' && target.filter === 'kind',
        'All kinds',
      );
      await dashboard.wait((next) => next.includes('✓ All kinds'), 'kind menu opens from its bordered field');
      dashboard.input.write('\u001b');
      await dashboard.wait((next) => !next.includes('✓ All kinds'), 'kind menu closes with Escape');

      const tabFrame = dashboard.frame();
      const tabLines = tabFrame.split(/\r?\n/);
      const browseRow = tabLines.findIndex((line) => line.includes(catalogTabLabel));
      assert.notEqual(browseRow, -1, 'the Browse tab remains visible');
      const browseLine = tabLines[browseRow];
      const browseLabelStart = browseLine.indexOf(catalogTabLabel);
      const hasFocusMarker = browseLine.slice(browseLabelStart - 2, browseLabelStart) === '› ';
      const browseTextStart = browseLabelStart - Number(hasFocusMarker) * 2;
      const browseText = `${hasFocusMarker ? '› ' : ''}${catalogTabLabel}`;
      const itemPadding = dimensions.columns - 2 >= 62 ? 1 : 0;
      const sectionRegions = dashboard.mouse.getRegions().filter(({ target }) => target.type === 'section');
      const browseRegion = sectionRegions.find(({ target }) => target.section === 'inventory');
      assert.ok(browseRegion, 'the Catalog tab has a mouse hit region');
      assert.equal(
        browseRegion.left,
        browseTextStart + 1 - itemPadding,
        'the hit region includes the leading tab padding',
      );
      assert.equal(
        browseRegion.right,
        browseTextStart + browseText.length + itemPadding,
        'the hit region includes the trailing tab padding',
      );
      assert.equal(browseRegion.top, browseRow + 1, 'the label row remains clickable');
      assert.equal(browseRegion.bottom, browseRow + 2, 'the underline row remains clickable');
      const orderedTabRegions = [...sectionRegions].sort((left, right) => left.left - right.left);
      for (let index = 0; index < orderedTabRegions.length - 1; index += 1) {
        const gapX = orderedTabRegions[index].right + 1;
        assert.ok(
          !orderedTabRegions.some((region) => region.left <= gapX && gapX <= region.right),
          'the inter-tab gap stays outside all tab hit regions',
        );
      }
      clickAt(dashboard.input, { x: browseRegion.right, y: browseRegion.top });
      await dashboard.wait((next) => next.includes('INSTALLED RESOURCES'), 'Catalog tab trailing padding click');
      const inventoryRegion = dashboard.mouse
        .getRegions()
        .find(({ target }) => target.type === 'section' && target.section === 'inventory');
      assert.ok(inventoryRegion, 'the Inventory tab has a mouse hit region after navigation');
      clickAt(dashboard.input, { x: inventoryRegion.left, y: inventoryRegion.bottom });
      await dashboard.wait(
        (next) => next.includes('INSTALLED RESOURCES'),
        'Catalog tab leading padding underline click',
      );

      clickRenderedButtonRow(
        dashboard,
        (target) => target.type === 'action' && target.action === 'add-resource',
        'Add',
        0,
      );
      await dashboard.wait((next) => next.includes('ADD FROM CATALOG'), 'Add button click');
      clickRenderedButtonRow(
        dashboard,
        (target) => target.type === 'section' && target.section === 'inventory',
        'Catalog 2',
        1,
      );
      await dashboard.wait((next) => next.includes('INSTALLED RESOURCES'), 'Inventory tab underline click');
      clickRenderedTarget(dashboard, (target) => target.type === 'action' && target.action === 'add-resource', 'Add');
      await dashboard.wait((next) => next.includes('ADD FROM CATALOG'), 'Add button underline click');
      clickRenderedButtonRow(
        dashboard,
        (target) => target.type === 'section' && target.section === 'inventory',
        'Catalog 2',
        0,
      );
      await dashboard.wait((next) => next.includes('INSTALLED RESOURCES'), 'Inventory tab label click');
    } finally {
      await dashboard.stop();
    }
  }
});
test('Inventory details order installed metadata and pair only contextual actions', async () => {
  const revision = 'a3d7f09b6c1d2e3f4a5b6c7d8e9f0123456789';
  const resource = {
    catalog: 'toolkit',
    kind: 'skill',
    id: 'code-review',
    scope: 'user',
    managed: true,
    status: 'attention',
    issues: [{ code: 'UPDATE_AVAILABLE' }],
    description: 'Review changes for correctness, security, and maintainability.',
    license_status: 'declared',
    license_spdx: 'MIT',
    source_ref: revision,
    source_repository: 'org/toolkit',
    source_path: 'skills/code-review',
    paths: [
      './.agents/skills/code-review/SKILL.md',
      '.github/skills/code-review/SKILL.md',
      '.claude/skills/code-review/SKILL.md',
      '.vibe/skills/code-review/SKILL.md',
    ],
  };
  const candidate = { catalog: 'toolkit', kind: 'skill', id: 'candidate' };
  const dashboard = await startInteractiveDashboard(
    [resource],
    {
      catalogResources: [candidate],
      execute: async () => ({ code: 0, resources: [] }),
      listSourceVersions: async () => [],
    },
    { columns: 160, rows: 64 },
  );
  try {
    const frame = dashboard.frame();
    const details = detailBodyText(frame);
    assert.ok(details.startsWith('skillcode-review'), 'the colored kind eyebrow precedes the prominent ID');
    assert.ok(details.includes('Reviewchangesforcorrectness,security,andmaintainability.'));
    assert.ok(!details.includes('DESCRIPTION'), 'the description has no redundant field label');
    assert.equal(
      details.includes('STATUS'),
      false,
      'status stays in the Inventory table without duplication in details',
    );
    assert.equal(
      selectedDetailsFrame(frame).includes('ACTIONS'),
      false,
      'contextual buttons directly follow details without a redundant heading',
    );
    assert.match(frame, /Navigation: I Catalog · M Marketplace/, 'dashboard sections are navigable');
    assert.equal(
      frame.includes('Install resource'),
      false,
      'Inventory selection details do not add a global install action button',
    );

    const actionRegions = dashboard.mouse
      .getRegions()
      .filter(
        ({ target }) =>
          target.type === 'action' &&
          !['sort', 'add-resource', 'manage-catalogs', 'toggle-unmanaged'].includes(target.action),
      )
      .sort((left, right) => left.top - right.top || left.left - right.left);
    assert.deepEqual(
      actionRegions.map(({ target }) => target.action),
      ['update', 'remove', 'preview', 'revision'],
      'the contextual grid retains eligible actions in keyboard order',
    );
    assert.equal(actionRegions[0].top, actionRegions[1].top, 'Update and Uninstall share the first action row');
    assert.equal(actionRegions[2].top, actionRegions[3].top, 'Preview and Revisions share the second action row');
    assert.ok(actionRegions[2].top > actionRegions[0].top);
    const metadata = [
      'CATALOGtoolkit',
      'LICENSEMIT',
      'INSTALLEDREVISIONa3d7f09',
      'INSTALLEDFORStandard·GitHubCopilot·ClaudeCode·MistralVibe',
      'INSTALLEDPATH./.agents/skills/code-review/SKILL.md',
    ];
    const positions = metadata.map((value) => details.indexOf(value));
    assert.ok(
      positions.every((position) => position >= 0),
      'all installed metadata fields are visible',
    );
    assert.deepEqual(
      positions,
      [...positions].sort((left, right) => left - right),
      'destination labels appear between the installed revision and the paths',
    );
    assert.equal(
      details.includes(revision),
      false,
      'the installed revision is displayed as its seven-character prefix',
    );
    let allDetails = details;
    let detailsFrame = frame;
    for (let page = 0; page < 8 && !allDetails.includes('ISSUES'); page += 1) {
      const previousDetails = selectedDetailsFrame(detailsFrame);
      dashboard.input.write('\u001b[6~');
      detailsFrame = await dashboard.wait(
        (next) => selectedDetailsFrame(next) !== previousDetails,
        'the next installed metadata page',
      );
      allDetails = appendDetailPage(allDetails, detailsFrame);
    }
    assert.ok(
      allDetails.indexOf('INSTALLEDPATH') < allDetails.indexOf('ISSUES'),
      `real issue details follow the core installed metadata: ${allDetails}`,
    );
    assert.ok(allDetails.includes('Updateavailable'));
    assert.equal(details.includes('STATUS'), false, 'status is not duplicated in Inventory details');

    dashboard.input.write('a');
    const browse = await dashboard.wait(
      (next) => next.includes('ADD FROM CATALOG'),
      'the direct Inventory Browse shortcut opens Browse',
    );
    assert.ok(browse.includes('Install resource'), 'Browse retains its selected-candidate install action');
  } finally {
    await dashboard.stop();
  }
});

test('Inventory lists the matching destinations for managed and unmanaged artifacts', async () => {
  for (const { id = 'example', kind, scope, paths, labels, managed = true } of [
    {
      kind: 'skill',
      scope: 'user',
      paths: [
        '.agents/skills/example/SKILL.md',
        '.copilot/skills/example/SKILL.md',
        '.claude/skills/example/SKILL.md',
        '.vibe/skills/example/SKILL.md',
      ],
      labels: 'Standard·GitHubCopilot·ClaudeCode·MistralVibe',
    },
    {
      kind: 'agent',
      scope: 'project',
      paths: ['.github/agents/example.agent.md', '.claude/agents/example.md'],
      labels: 'GitHubCopilot·ClaudeCode',
    },
    {
      kind: 'agent',
      scope: 'user',
      paths: ['.copilot/agents/example.agent.md', '.claude/agents/example.md'],
      labels: 'GitHubCopilot·ClaudeCode',
    },
    {
      kind: 'instruction',
      scope: 'project',
      paths: ['.github/instructions/example.instructions.md', '.claude/rules/example.md'],
      labels: 'GitHubCopilot·ClaudeCode',
    },
    {
      id: 'category/example',
      kind: 'agent',
      scope: 'project',
      paths: ['.github/agents/category/example.md', '.github/agents/category/example.agent.md'],
      labels: 'GitHubCopilot',
      managed: false,
    },
    {
      kind: 'instruction',
      scope: 'project',
      paths: ['.agents/instructions/example.md'],
      labels: '',
      managed: false,
    },
  ]) {
    const frame = await captureDashboardFrame([{ id, kind, scope, paths, managed }], {}, [], {
      columns: 120,
      rows: 48,
    });
    const details = detailBodyText(frame);
    if (labels) assert.ok(details.includes(`INSTALLEDFOR${labels}INSTALLEDPATH`), paths.join(', '));
    else {
      assert.ok(details.includes(`INSTALLEDPATH${paths[0]}`));
      assert.ok(!details.includes('INSTALLEDFOR'));
    }
  }
});

test('Browse details mirror Inventory hierarchy and retain catalog-specific metadata and actions', async () => {
  const candidate = {
    catalog: 'toolkit',
    kind: 'skill',
    id: 'candidate-review',
    description: 'Review catalog selections.',
    license_status: 'MIT',
    source_repository: 'org/toolkit',
    source_path: 'skills/review',
    source_ref: '0123456789abcdef0123456789abcdef01234567',
  };
  const actions = {
    catalogResources: [candidate],
    execute: async () => ({ code: 0, resources: [] }),
    listSourceVersions: async () => [],
  };
  const detailsActions = (dashboard, frame) => {
    const heading = renderedTextCell(frame, 'DETAILS');
    return dashboard.mouse
      .getRegions()
      .filter(({ target, top }) => target.type === 'action' && top > heading.y)
      .sort((left, right) => left.top - right.top || left.left - right.left);
  };
  const openBrowse = async (resources, catalogActions, name) => {
    const dashboard = await startInteractiveDashboard(resources, catalogActions, {
      columns: 200,
      rows: 64,
    });
    dashboard.input.write('a');
    const frame = await dashboard.wait(
      (next) => next.includes('ADD FROM CATALOG') && next.includes('DETAILS'),
      `${name} Browse details`,
    );
    return { dashboard, frame };
  };

  const installedBoth = ['project', 'user'].map((scope) => ({
    catalog: candidate.catalog,
    kind: candidate.kind,
    id: candidate.id,
    scope,
    managed: true,
  }));
  const allActions = await openBrowse(installedBoth, actions, 'installed candidate');
  try {
    const details = detailBodyText(allActions.frame);
    assert.ok(
      details.startsWith('skillcandidate-reviewReviewcatalogselections.'),
      'Browse uses the colored-kind eyebrow, prominent ID, and unlabeled description hierarchy',
    );
    assert.ok(!details.includes('DESCRIPTION'), 'Browse does not add a redundant description label');
    const metadata = [
      'CATALOGtoolkit',
      'LICENSEMIT',
      'INSTALLEDINboth',
      'PINNEDSOURCEorg/toolkit/skills/review@0123456789abcdef0123456789abcdef01234567',
    ];
    const positions = metadata.map((value) => details.indexOf(value));
    assert.ok(
      positions.every((position) => position >= 0),
      'all Browse-specific metadata values are visible',
    );
    assert.deepEqual(
      positions,
      [...positions].sort((left, right) => left - right),
      'catalog, license, installed scopes, and pinned source appear in order',
    );
    const detailsRows = selectedDetailsFrame(allActions.frame).split(/\r?\n/);
    for (const [label, value] of [
      ['CATALOG', 'toolkit'],
      ['LICENSE', 'MIT'],
      ['INSTALLED IN', 'both'],
    ]) {
      const labelRow = detailsRows.findIndex((row) => row.includes(label));
      assert.ok(labelRow >= 0, `${label} has its own metadata label row`);
      assert.ok(detailsRows[labelRow + 1]?.includes(value), `${label} value is stacked beneath its label`);
    }
    assert.equal(
      selectedDetailsFrame(allActions.frame).includes('ACTIONS'),
      false,
      'contextual Browse actions omit the redundant heading',
    );
    const pairedActionRegions = detailsActions(allActions.dashboard, allActions.frame);
    assert.deepEqual(
      pairedActionRegions.map(({ target }) => target.action),
      ['install', 'preview', 'revision'],
      'Browse keeps its candidate-specific action order',
    );
    assert.equal(
      pairedActionRegions[0].top,
      pairedActionRegions[1].top,
      'Install and Preview / audit share a row when space permits',
    );
  } finally {
    await allActions.dashboard.stop();
  }

  const notInstalled = await openBrowse([], actions, 'not-installed candidate');
  try {
    const actionIds = detailsActions(notInstalled.dashboard, notInstalled.frame).map(({ target }) => target.action);
    assert.deepEqual(
      actionIds,
      ['install', 'preview', 'revision'],
      'Browse offers the same actions for a candidate that is not installed',
    );
    assert.ok(detailBodyText(notInstalled.frame).includes('INSTALLEDINnone'));
  } finally {
    await notInstalled.dashboard.stop();
  }

  const localCandidate = {
    catalog: 'local',
    kind: 'skill',
    id: 'local-candidate',
    source_repository: 'org/local',
  };
  const noProvenance = await openBrowse(
    [
      {
        catalog: 'local',
        kind: 'skill',
        id: 'local-candidate',
        scope: 'project',
        managed: true,
      },
    ],
    { ...actions, catalogResources: [localCandidate] },
    'candidate without complete source metadata',
  );
  try {
    const details = detailBodyText(noProvenance.frame);
    assert.ok(details.includes('LICENSEnotdeclared'), 'missing license metadata uses the declared fallback');
    assert.ok(
      details.includes('PINNEDSOURCEorg/local/unknown@unknown'),
      'incomplete pinned-source metadata uses explicit unknown placeholders',
    );
    assert.ok(details.includes('INSTALLEDINproject'), 'a single installed scope is named directly');
    const actionIds = detailsActions(noProvenance.dashboard, noProvenance.frame).map(({ target }) => target.action);
    assert.deepEqual(
      actionIds,
      ['install', 'preview'],
      'Revisions requires a source path even for an installed candidate',
    );
    assert.match(noProvenance.frame, /ENTER install/);
    assert.match(noProvenance.frame, /P preview\/audit/);
    assert.doesNotMatch(noProvenance.frame, /V revisions/);
  } finally {
    await noProvenance.dashboard.stop();
  }
  let revisionRequests = 0;
  const noExecute = await openBrowse(
    installedBoth,
    {
      catalogResources: [candidate],
      listSourceVersions: async () => {
        revisionRequests++;
        return [];
      },
    },
    'candidate without an execute handler',
  );
  try {
    assert.deepEqual(
      noExecute.dashboard.mouse
        .getRegions()
        .filter(({ target }) => target.type === 'action' && target.action !== 'sort')
        .map(({ target }) => target.action),
      ['back-to-catalog'],
      'Add provides a direct return to the installed Catalog',
    );
    assert.doesNotMatch(noExecute.frame, /ENTER install|V revisions|P preview\/audit/);
    for (const key of ['\r', 'v', 'p']) {
      noExecute.dashboard.input.write(key);
      await noExecute.dashboard.flush();
      assert.equal(noExecute.dashboard.frame(), noExecute.frame, 'unavailable shortcut does not open a dialog');
    }
    assert.equal(revisionRequests, 0);
  } finally {
    await noExecute.dashboard.stop();
  }
});

test('Catalog keeps revision selection separate from available updates for every resource kind', async () => {
  for (const [kind, source_path] of [
    ['skill', 'skills/review'],
    ['agent', 'agents/review.md'],
    ['instruction', 'instructions/review.md'],
  ]) {
    const candidate = { catalog: 'sample', kind, id: 'review', source_repository: 'org/repo', source_path };
    const installed = {
      ...candidate,
      managed: true,
      scope: 'project',
      status: 'attention',
      issues: [{ code: 'UPDATE_AVAILABLE' }],
    };
    const dashboard = await startInteractiveDashboard([installed], {
      catalogResources: [candidate],
      targets: { project: '/fixtures/project', user: '/fixtures/user' },
      execute: async () => assert.fail('updates require confirmation'),
      listSourceVersions: async () => [
        { sha: 'a'.repeat(40), prefix: 'aaaaaaa', date: '2025-01-02T00:00:00Z', subject: 'An earlier revision' },
      ],
    });
    try {
      assert.match(dashboard.frame(), /Update available[\s\S]*Update resource/);
      dashboard.input.write('a');
      const browse = await dashboard.wait(
        (frame) => frame.includes('ADD FROM CATALOG') && frame.includes('Revisions'),
        `${kind} Catalog actions`,
      );
      assert.doesNotMatch(browse, /Update resource/);
      clickRenderedTarget(dashboard, (target) => target.type === 'action' && target.action === 'revision', 'Revisions');
      const revisions = await dashboard.wait(
        (frame) => frame.includes('An earlier revision'),
        `${kind} revision picker`,
      );
      assert.match(revisions, /RESOURCE REVISIONS/);
      assert.match(revisions, /ENTER CONTINUE/);
      dashboard.input.write('\r');
      let options = await dashboard.wait(
        (frame) =>
          frame.includes('INSTALL OPTIONS') &&
          frame.includes(kind === 'instruction' ? 'Target: /fixtures/project' : 'Target: /fixtures/user'),
        `${kind} revision scope options`,
      );
      if (kind === 'instruction') {
        assert.match(options, /Instructions are project-scoped/);
        assert.doesNotMatch(options, /\[Project\]|\[User\]/);
      } else {
        assert.match(options, /Destinations/);
        assert.doesNotMatch(options, /│ REPLACE │/);
        assert.match(options, /\[User\] \[Project\]/);
        dashboard.input.write('\x1b[C');
        options = await dashboard.wait(
          (frame) => frame.includes('Target: /fixtures/project') && frame.includes('│ REPLACE │'),
          'replacement in the installed project scope',
        );
        assert.doesNotMatch(options, /Destinations▾/);
        dashboard.input.write('\t');
        await dashboard.flush();
      }
      dashboard.input.write('\r');
      const confirmation = await dashboard.wait(
        (frame) => frame.includes('CONFIRM UPDATE'),
        `${kind} replacement review`,
      );
      assert.match(confirmation, /project scope\?/);
      assert.match(confirmation, /aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/);
    } finally {
      await dashboard.stop();
    }
  }
});

test('Inventory update action and shortcut require an available update', async () => {
  const revision = 'abcdef0123456789abcdef0123456789abcdef01';
  const resource = {
    catalog: 'sample',
    kind: 'skill',
    id: 'current-resource',
    scope: 'project',
    managed: true,
    status: 'current',
    source_repository: 'org/repo',
    source_path: 'skills/current-resource',
    source_ref: revision,
    paths: ['.agents/skills/current-resource/SKILL.md'],
  };
  const calls = [];
  const actions = {
    execute: async (operation, selected) => {
      calls.push({ operation, id: selected.id });
      return { code: 0, resources: [] };
    },
    listSourceVersions: async () => [],
  };
  const currentDashboard = await startInteractiveDashboard([resource], actions);
  try {
    let frame = currentDashboard.frame();
    assert.ok(!frame.includes('Update resource'), 'an up-to-date managed resource has no Update button');
    assert.ok(!frame.includes('U update'), 'an up-to-date managed resource has no U update hint');
    assert.ok(frame.includes('Uninstall'), 'Uninstall remains available for an up-to-date resource');
    currentDashboard.input.write('u');
    await new Promise((resolve) => setImmediate(resolve));
    frame = currentDashboard.frame();
    assert.ok(!frame.includes('CONFIRM UPDATE'), 'U does not open update confirmation when no update is available');
    assert.deepEqual(calls, [], 'U does not execute an update for a current resource');
  } finally {
    await currentDashboard.stop();
  }

  const updateDashboard = await startInteractiveDashboard(
    [
      {
        ...resource,
        id: 'outdated-resource',
        status: 'attention',
        issues: [{ code: 'UPDATE_AVAILABLE' }],
      },
    ],
    actions,
  );
  try {
    const frame = updateDashboard.frame();
    assert.ok(frame.includes('Update resource'), 'an update-available resource has an Update button');
    assert.ok(frame.includes('U update'), 'an update-available resource has a U update hint');
    updateDashboard.input.write('u');
    await updateDashboard.wait(
      (next) => next.includes('CONFIRM UPDATE'),
      'U opens the existing update confirmation for an available update',
    );
    assert.deepEqual(calls, [], 'update still requires confirmation before execution');
    updateDashboard.input.write('\u001b');
    await updateDashboard.wait((next) => !next.includes('CONFIRM UPDATE'), 'update confirmation cancels cleanly');
  } finally {
    await updateDashboard.stop();
  }
});

test('Inventory detail paging reveals every metadata field at narrow and short sizes without stealing action focus', async () => {
  const resource = {
    catalog: 'pager-catalog',
    kind: 'skill',
    id: 'paged-resource',
    scope: 'project',
    status: 'attention',
    issues: [{ code: 'UPDATE_AVAILABLE' }],
    source_repository: 'example/pager',
    source_path: 'skills/paged-resource',
    source_ref: '0123456789abcdef0123456789abcdef01234567',
    description: Array.from(
      { length: 12 },
      (_, index) => `Segment ${index + 1}: complete details remain available across pages.`,
    ).join(' '),
    category: 'Pager category',
    tags: ['Pager tags'],
    use_when: 'Pager use when',
    example: 'Pager example',
    prerequisites: ['Pager prerequisite'],
    owner: 'Pager owner',
    expected_output: 'Pager expected output',
    limitations: ['Pager limitation'],
    deprecation_reason: 'Pager deprecation reason',
    replacement: 'Pager replacement',
    apply_to: ['**/*.ts'],
  };
  for (const dimensions of [
    { columns: 47, rows: 60 },
    { columns: 160, rows: 40 },
  ]) {
    const dashboard = await startInteractiveDashboard(
      [resource],
      {
        execute: async () => ({ code: 0, resources: [] }),
        listSourceVersions: async () => [{ sha: resource.source_ref, date: '2026-01-01', subject: 'Current' }],
      },
      dimensions,
    );
    try {
      let frame = dashboard.frame();
      assert.ok(frame.includes('DETAILS'));
      assert.ok(frame.includes('PgUp/PgDn'), 'clipped details expose a visible page-key hint');
      assert.ok(frame.includes('Update resource'), 'contextual actions remain inside the details surface');
      assert.ok(!frame.includes('Pager replacement'), 'later metadata starts outside the first detail page');

      let pages = 0;
      while (!frame.includes('APPLIES TO') && pages < 24) {
        const previousDetails = selectedDetailsFrame(frame);
        dashboard.input.write('\u001b[6~');
        try {
          frame = await dashboard.wait(
            (next) => selectedDetailsFrame(next) !== previousDetails,
            'PageDown reveals the next detail slice',
          );
        } catch (error) {
          throw new Error(`${error.message}\nLast detail frame:\n${selectedDetailsFrame(dashboard.frame())}`);
        }
        pages += 1;
      }
      assert.ok(
        frame.includes('APPLIES TO'),
        `the final detail field is visible at ${dimensions.columns}×${dimensions.rows}`,
      );
      assert.ok(frame.includes('Pager replacement'));

      const actionFocusFrame = detailBodyText(frame);
      dashboard.input.write('\x1b[Z');
      dashboard.input.write('\u001b[5~');
      await dashboard.wait(
        (next) => detailBodyText(next) !== actionFocusFrame,
        'PageUp scrolls while contextual actions retain focus',
      );
      dashboard.input.write('\r');
      await dashboard.wait(
        (next) => next.includes('CONFIRM UPDATE'),
        'PageUp leaves Update focused and Enter remains actionable',
      );
    } finally {
      await dashboard.stop();
    }
  }
});

test('detail paging hints follow list focus without taking search input', async () => {
  const resource = {
    catalog: 'page-hint-catalog',
    kind: 'skill',
    id: 'page-hint-resource',
    scope: 'project',
    status: 'current',
    managed: true,
    source_repository: 'example/page-hint',
    source_path: 'skills/page-hint-resource/SKILL.md',
    source_ref: '0123456789abcdef0123456789abcdef01234567',
    description: 'Visible details stay pageable while search retains its input focus. '.repeat(8),
  };
  for (const screen of ['inventory', 'browse']) {
    const actions = screen === 'browse' ? { catalogResources: [resource] } : {};
    const dashboard = await startInteractiveDashboard(screen === 'inventory' ? [resource] : [], actions, {
      columns: 120,
      rows: 40,
    });
    try {
      if (screen === 'browse') {
        dashboard.input.write('a');
        await dashboard.wait(
          (frame) => frame.includes('ADD FROM CATALOG') && frame.includes('DETAILS'),
          'Browse section and details',
        );
      } else {
        await dashboard.wait(
          (frame) => frame.includes('INSTALLED RESOURCES') && frame.includes('DETAILS'),
          'Inventory details',
        );
      }
      assert.ok(dashboard.frame().includes('PgUp/PgDn'), `${screen} advertises clipped details while list-focused`);

      dashboard.input.write('f');
      const searchFrame = await dashboard.wait(
        (frame) => frame.includes('Search') && frame.includes('▏'),
        `${screen} search focus`,
      );
      assert.ok(!searchFrame.includes('PgUp/PgDn'), `${screen} hides page hints while search owns the keyboard`);
      const searchDetails = selectedDetailsFrame(searchFrame);
      dashboard.input.write('\u001b[6~');
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(
        selectedDetailsFrame(dashboard.frame()),
        searchDetails,
        `${screen} PageDown does not steal active search input`,
      );

      dashboard.input.write('\x1b');
      const restored = await dashboard.wait(
        (frame) => frame.includes('PgUp/PgDn') && !frame.includes('▏'),
        `${screen} list pager hint after leaving search`,
      );
      const previousDetails = selectedDetailsFrame(restored);
      dashboard.input.write('\u001b[6~');
      await dashboard.wait(
        (frame) => selectedDetailsFrame(frame) !== previousDetails,
        `${screen} PageDown after list focus returns`,
      );
    } finally {
      await dashboard.stop();
    }
  }
});

test('mouse wheel scrolls the pane under the pointer in split and stacked workspaces', async () => {
  const resources = ['wheel-first', 'wheel-second'].map((id) => ({
    catalog: 'sample',
    kind: 'skill',
    id,
    scope: 'user',
    managed: true,
    status: 'current',
    description: 'Details extend beyond the viewport so the wheel can reveal more. '.repeat(30),
  }));
  for (const dimensions of [
    { columns: 120, rows: 40 },
    { columns: 72, rows: 40 },
  ]) {
    const { input, frame, wait, stop, mouse } = await startInteractiveDashboard(
      resources,
      { catalogResources: resources },
      dimensions,
    );
    try {
      for (const heading of ['INSTALLED RESOURCES', 'ADD FROM CATALOG']) {
        if (heading === 'ADD FROM CATALOG') input.write('a');
        const original = await wait((next) => next.includes(heading), heading);
        const details = detailBodyText(original);
        const { x, y } = renderedTextCell(original, 'DETAILS');
        const scopeOverlap = mouse
          .getRegions()
          .find(
            ({ left, right, top, bottom, target }) =>
              target.type === 'inventory-scope' && x >= left && x <= right && y >= top && y <= bottom,
          );
        assert.equal(
          scopeOverlap,
          undefined,
          `detail wheel coordinates overlap a scope control: ${JSON.stringify(scopeOverlap)}`,
        );
        input.write(`\u001b[<69;${x};${y}M\u001b[<65;`);
        input.write(`${x};${y}M`);
        const scrolled = await wait((next) => detailBodyText(next) !== details, 'details move down one line');
        assert.match(scrolled, /›\s+wheel-first/);
        input.write(`\u001b[<64;${x};${y}M`);
        await wait((next) => detailBodyText(next) === details, 'one wheel step returns to the original details');
        const list = renderedTextCell(frame(), heading);
        input.write(`\u001b[<65;${list.x};${list.y}M`);
        await wait((next) => /›\s+wheel-second/.test(next), 'list wheel selects the next resource');
        input.write(`\u001b[<64;${list.x};${list.y}M`);
        await wait((next) => /›\s+wheel-first/.test(next), 'list wheel selects the previous resource');
      }
    } finally {
      await stop();
    }
  }
});

test('clicking a visible resource after scrolling keeps the same rows in place', async () => {
  const resources = Array.from({ length: 60 }, (_, index) => ({
    catalog: 'sample',
    kind: 'skill',
    id: `viewport-${String(index).padStart(2, '0')}`,
    scope: 'project',
    managed: true,
  }));
  const { input, wait, stop } = await startInteractiveDashboard(
    resources,
    { catalogResources: resources },
    {
      columns: 120,
      rows: 30,
    },
  );
  const listRows = (frame) => [...frame.matchAll(/^[^│\n]*│\s*›?\s*(viewport-\d+)\b/gm)].map((match) => match[1]);
  try {
    for (const heading of ['INSTALLED RESOURCES', 'ADD FROM CATALOG']) {
      if (heading === 'ADD FROM CATALOG') input.write('a');
      const initial = await wait((frame) => frame.includes(heading), heading);
      const { x, y } = renderedTextCell(initial, heading);
      input.write(`\u001b[<65;${x};${y}M`.repeat(32));
      const scrolled = await wait((frame) => /›\s+viewport-32/.test(frame), 'wheel selection reaches row 32');
      const visible = listRows(scrolled);
      assert.notEqual(visible[0], resources[0].id, 'the initial viewport has scrolled out of view');
      assert.equal(visible.at(-1), resources[32].id);

      const clicked = visible[1];
      assert.ok(clicked);
      clickRenderedText(input, scrolled, clicked);
      const selected = await wait((frame) => frame.includes(`›  ${clicked}`), 'click selects the visible row');
      assert.deepEqual(listRows(selected), visible);
      assert.equal(renderedTextCell(selected, clicked).y, renderedTextCell(scrolled, clicked).y);

      input.write('\u001b[A');
      const atTop = await wait((frame) => frame.includes(`›  ${visible[0]}`), 'keyboard reaches the first visible row');
      assert.deepEqual(listRows(atTop), visible);
      const preceding = resources[resources.findIndex(({ id }) => id === visible[0]) - 1].id;
      input.write('\u001b[A');
      const revealed = await wait((frame) => frame.includes(`›  ${preceding}`), 'keyboard reveals the preceding row');
      assert.deepEqual(listRows(revealed), [preceding, ...visible.slice(0, -1)]);
    }
  } finally {
    await stop();
  }
});

test('mouse input survives reaching the list boundary and clicking the active tab', async () => {
  const resources = ['first-wheel-row', 'last-wheel-row'].map((id) => ({ catalog: 'sample', kind: 'skill', id }));
  const { input, wait, stop } = await startInteractiveDashboard([], { catalogResources: resources });
  const waitForSelection = (id) =>
    wait((frame) => frame.includes('ADD FROM CATALOG') && frame.includes(`›  ${id}`), `${id} selected`);
  const nextTurn = () => new Promise((resolve) => setImmediate(resolve));
  try {
    input.write('a');
    const first = await waitForSelection('first-wheel-row');
    const { x, y } = renderedTextCell(first, 'ADD FROM CATALOG');
    const down = `\u001b[<65;${x};${y}M`;
    const up = `\u001b[<64;${x};${y}M`;
    input.write(down);
    await waitForSelection('last-wheel-row');
    input.write(down.repeat(3));
    await nextTurn();
    input.write(up);
    const backAtFirst = await waitForSelection('first-wheel-row');

    clickRenderedText(input, backAtFirst, 'Catalog 0');
    await wait((frame) => frame.includes('INSTALLED RESOURCES'), 'installed Catalog after tab click');
    input.write('a');
    const browsingAgain = await waitForSelection('first-wheel-row');
    clickRenderedText(input, browsingAgain, 'last-wheel-row');
    await waitForSelection('last-wheel-row');
    input.write(up);
    await waitForSelection('first-wheel-row');
  } finally {
    await stop();
  }
});

test('mouse wheel keeps separate page positions for the active preview panes', async () => {
  const resource = {
    catalog: 'sample',
    kind: 'skill',
    id: 'long-preview',
    scope: 'project',
    managed: true,
    source_repository: 'example/sample',
    source_path: 'skills/long-preview',
  };
  const dashboard = await startInteractiveDashboard([resource], {
    execute: async () => ({
      code: 0,
      previewFiles: [
        {
          path: 'SKILL.md',
          content: `${'X'.repeat(160)}\n${Array.from({ length: 100 }, (_, index) => `Source row ${index + 2}`).join('\n')}`,
        },
      ],
      previewAuditLines: Array.from({ length: 100 }, (_, index) => `Audit finding ${index}`),
    }),
  });
  const { input, wait, stop } = dashboard;
  try {
    input.write('p');
    const first = await wait((frame) => /› SOURCE · PAGE 1\/\d+/.test(frame), 'source preview opens on page one');
    assert.match(first, /1 │ X+[^\n]*\n[^\n]*│ {5}│ X+/);
    assert.match(first, /2 │ Source row 2/);
    input.write('\u001b[<65;80;12M');
    const second = await wait((frame) => /› SOURCE · PAGE 2\/\d+/.test(frame), 'wheel pages down in source');
    assert.match(second, /\b([3-9]|[1-9]\d+) │ Source row \1\b/);
    clickRenderedTarget(
      dashboard,
      (target) => target.type === 'preview-pane' && target.pane === 'audit',
      'AUDIT REPORT · PAGE 1/',
    );
    await wait((frame) => /› AUDIT REPORT · PAGE 1\/\d+/.test(frame), 'audit starts on its own first page');
    input.write('\u001b[<65;80;12M');
    await wait((frame) => /› AUDIT REPORT · PAGE 2\/\d+/.test(frame), 'wheel pages down in the active audit pane');
    input.write('t');
    await wait((frame) => frame.includes('› SOURCE TREE'), 'the tree has focus before clicking the source');
    clickRenderedTarget(
      dashboard,
      (target) => target.type === 'preview-pane' && target.pane === 'source',
      'SOURCE · PAGE 2/',
    );
    await wait((frame) => /› SOURCE · PAGE 2\/\d+/.test(frame), 'click focuses the source without resetting its page');
    input.write('\u001b[<64;80;12M');
    await wait((frame) => /› SOURCE · PAGE 1\/\d+/.test(frame), 'wheel pages back up in source');
    clickRenderedTarget(
      dashboard,
      (target) => target.type === 'preview-pane' && target.pane === 'audit',
      'AUDIT REPORT · PAGE 2/',
    );
    await wait((frame) => /› AUDIT REPORT · PAGE 2\/\d+/.test(frame), 'clicking audit preserves its page');
  } finally {
    input.write('\r');
    await wait((frame) => frame.includes('INSTALLED RESOURCES'), 'preview closes');
    await stop();
  }
});

for (const columns of [84, 120]) {
  test(`preview file tree supports search, keys and pointer selection at ${columns} columns`, async () => {
    const resource = {
      catalog: 'sample',
      kind: 'skill',
      id: 'file-tree',
      scope: 'project',
      managed: true,
      source_repository: 'example/sample',
      source_path: 'skills/file-tree',
    };
    const dashboard = await startInteractiveDashboard(
      [resource],
      {
        execute: async () => ({
          code: 0,
          previewFiles: [
            { path: 'SKILL.md', content: 'Entry source.' },
            { path: 'assets/diagram.svg', content: 'Diagram source.' },
            { path: 'references/usage.md', content: 'Usage source.' },
            ...Array.from({ length: 40 }, (_, index) => ({
              path: `zz-extra/file-${index}.md`,
              content: `Extra ${index}`,
            })),
          ],
          previewAuditLines: ['Independent audit.'],
        }),
      },
      { columns, rows: 40 },
    );
    const { input, wait } = dashboard;
    try {
      input.write('p');
      await wait((frame) => frame.includes('1 │ Entry source.'), 'entry file opens by default');
      input.write('v');
      const focusedTree = await wait((frame) => frame.includes('› SOURCE TREE'), 'focus the file tree');
      const { x, y } = renderedTextCell(focusedTree, 'SOURCE TREE');
      input.write(`\u001b[<65;${x};${y}M`);
      await wait(
        (frame) => !frame.includes('└── SKILL.md') && !frame.includes('├── SKILL.md') && frame.includes('usage.md'),
        'wheel scrolls the tree past the entry file',
      );
      if (columns === 120) assert.match(dashboard.frame(), /1 │ Entry source\./);
      input.write('\u001b[B');
      await wait((frame) => /› [^\n]*diagram\.svg/.test(frame), 'Down skips the folder row');
      if (columns === 120) assert.match(dashboard.frame(), /1 │ Entry source\./);
      input.write('\r');
      await wait(
        (frame) => frame.includes('› SOURCE ·') && frame.includes('1 │ Diagram source.'),
        'Enter opens the file under the tree cursor',
      );
      input.write('/');
      await wait((frame) => frame.includes('Find a file:'), 'open file search');
      input.write('missing');
      await wait((frame) => frame.includes('No matching files'), 'unmatched filter does not select a file');
      input.write('\u001b');
      await wait(
        (frame) => frame.includes('1 │ Diagram source.') && !frame.includes('Find a file:'),
        'cancel keeps selected file',
      );
      input.write('/');
      await wait((frame) => frame.includes('Find a file:'), 'reopen file search');
      input.write('references usage');
      await wait(
        (frame) => /› [^\n]*usage\.md/.test(frame) && !frame.includes('└── diagram.svg'),
        'filter by path and file name',
      );
      clickRenderedTarget(dashboard, (target) => target.type === 'preview-tree-file', 'usage.md');
      await wait(
        (frame) => frame.includes('1 │ Usage source.') && !frame.includes('Find a file:'),
        'click opens the matched file',
      );
      input.write('a');
      await wait(
        (frame) => frame.includes('› AUDIT REPORT') && frame.includes('Independent audit.'),
        'audit remains available',
      );
      input.write('s');
      await wait(
        (frame) => frame.includes('› SOURCE · PAGE 1/1') && frame.includes('1 │ Usage source.'),
        'audit preserves file selection',
      );
    } finally {
      await dashboard.stop();
    }
  });
}

test('mouse selects rendered resources, destination checkboxes, and install confirmation', async () => {
  const candidates = ['candidate-one', 'candidate-two'].map((id) => ({
    catalog: 'sample',
    kind: 'skill',
    id,
    description: 'A catalog candidate.',
    source_repository: 'org/repo',
    source_path: `skills/${id}`,
    source_ref: 'abcdef0123456789abcdef0123456789abcdef01',
  }));
  const installed = { ...candidates[1], scope: 'project', managed: true, status: 'current' };
  const sha = '0123456789abcdef0123456789abcdef01234567';
  const calls = [];
  const installation = Promise.withResolvers();
  const dashboard = await startInteractiveDashboard([installed], {
    catalogResources: candidates,
    targets: { project: '/fixtures/project', user: '/fixtures/user' },
    listSourceVersions: () => [{ sha, prefix: sha.slice(0, 7), date: '2026-11-24', subject: 'Earlier revision' }],
    execute: async (operation, resource, options) => {
      calls.push({ operation, id: resource.id, options });
      await installation.promise;
      return {
        code: 0,
        resources: [installed, { ...resource, scope: options.scope, managed: true, status: 'current' }],
      };
    },
  });
  try {
    clickRenderedTarget(
      dashboard,
      (target) => target.type === 'section' && target.section === 'inventory',
      'Catalog 1',
    );
    await dashboard.wait((frame) => frame.includes('INSTALLED RESOURCES'), 'Catalog after tab click');
    const browseTab = clickRenderedTarget(
      dashboard,
      (target) => target.type === 'action' && target.action === 'add-resource',
      'Add',
    );
    await dashboard.wait((frame) => frame.includes('ADD FROM CATALOG'), 'Add after button click');
    const inventoryTab = renderedTextCell(dashboard.frame(), 'Catalog 1');
    const tabRow = dashboard.frame().split(/\r?\n/)[inventoryTab.row];
    const previousSelection = selectedDetailsFrame(dashboard.frame());
    clickRenderedTarget(
      dashboard,
      (target) => target.type === 'row' && target.screen === 'browse' && target.index === 1,
      'candidate-two',
    );
    const selectedFrame = await dashboard.wait(
      (frame) => selectedDetailsFrame(frame) !== previousSelection,
      'second resource selected by row click',
    );
    assert.ok(selectedDetailsFrame(selectedFrame).includes('candidate-two'));
    clickRenderedTarget(
      dashboard,
      (target) => target.type === 'action' && target.action === 'install',
      'Install resource',
    );
    const defaults = await dashboard.wait(
      (frame) => frame.includes('INSTALL OPTIONS') && frame.includes('[User] [Project]'),
      'inline scope choices',
    );
    assert.equal(defaults.split(/\r?\n/)[inventoryTab.row], tabRow);
    const search = renderedTextCell(selectedFrame, 'Search resources…');
    assert.equal(defaults.split(/\r?\n/)[search.row], selectedFrame.split(/\r?\n/)[search.row]);
    assert.ok(
      !dashboard.mouse
        .getRegions()
        .some(
          ({ target }) =>
            target.type === 'section' ||
            target.type === 'filter-open' ||
            target.type === 'focus' ||
            target.type === 'action',
        ),
    );
    clickAt(dashboard.input, search);
    clickAt(dashboard.input, inventoryTab);
    await dashboard.flush();
    assert.ok(dashboard.frame().includes('INSTALL OPTIONS'));
    clickRenderedButtonRow(
      dashboard,
      (target) => target.type === 'modal-install-action' && target.action === 'cancel',
      '│ CANCEL │',
      -1,
    );
    const catalog = await dashboard.wait(
      (frame) => frame.includes('ADD FROM CATALOG') && !frame.includes('INSTALL OPTIONS'),
      'Cancel returns to the selected catalog resource',
    );
    assert.ok(selectedDetailsFrame(catalog).includes('candidate-two'));
    assert.deepEqual(calls, []);
    dashboard.input.write('\r');
    await dashboard.wait((frame) => frame.includes('INSTALL OPTIONS'), 'reopened install options');
    for (const [scope, label] of [
      ['project', '[Project]'],
      ['user', '[User]'],
    ]) {
      clickRenderedTarget(
        dashboard,
        (target) => target.type === 'modal-install-scope' && target.scope === scope,
        label,
      );
      await dashboard.wait(
        (frame) => frame.includes(`Target: /fixtures/${scope}`),
        `${scope} target after direct click`,
      );
    }
    const field = await dashboard.wait((frame) => frame.includes('│ Standard▾'), 'closed destination field');
    assert.ok(!field.includes('~/.copilot/skills/'));
    const { row, start } = renderedTextCell(field, '│ Standard▾');
    const lines = field.split(/\r?\n/);
    const topBorder = lines[row - 1].slice(start).match(/^╭─+╮/)?.[0];
    assert.ok(topBorder, 'the destination select has the Inventory-style rounded top border');
    assert.equal(lines[row + 1].slice(start, start + topBorder.length), `╰${topBorder.slice(1, -1)}╯`);
    clickAt(dashboard.input, { x: start + Math.floor(topBorder.length / 2) + 1, y: row });
    const opened = await dashboard.wait((frame) => frame.includes('~/.copilot/skills/'), 'user destination menu');
    const anchor = renderedTextCell(opened, '│ Standard▴');
    assert.equal(opened.split(/\r?\n/)[anchor.row + 2].slice(anchor.start, anchor.start + topBorder.length), topBorder);
    assert.ok(!opened.includes('candidate-two/SKILL.md'));
    clickRenderedTarget(
      dashboard,
      (target) => target.type === 'modal-option' && target.group === 'destination',
      '□ Claude Code',
    );
    await dashboard.wait((frame) => frame.includes('✓ Claude Code'), 'Claude selected without closing the menu');
    clickRenderedTarget(
      dashboard,
      (target) => target.type === 'modal-option' && target.group === 'destination',
      '□ Mistral Vibe',
    );
    await dashboard.wait((frame) => frame.includes('✓ Mistral Vibe'), 'Mistral Vibe selected');
    clickAt(dashboard.input, browseTab);
    const closed = await dashboard.wait(
      (frame) => frame.includes('Standard, Claude Code +1▾') && !frame.includes('~/.vibe/skills/'),
      'outside click closes the menu and retains selections',
    );
    assert.ok(closed.includes('INSTALL OPTIONS') && !closed.includes('CONFIRM INSTALL'));
    clickRenderedButtonRow(
      dashboard,
      (target) => target.type === 'modal-install-action' && target.action === 'review',
      '│ VALIDATE │',
      1,
    );
    const confirmation = await dashboard.wait((frame) => frame.includes('CONFIRM INSTALL'), 'install confirmation');
    assert.ok(confirmation.includes('Selected paths (user):'));
    assert.ok(confirmation.includes('• .agents/skills/candidate-two/SKILL.md'));
    assert.ok(confirmation.includes('• .claude/skills/candidate-two/SKILL.md'));
    assert.ok(confirmation.includes('• .vibe/skills/candidate-two/SKILL.md'));
    assert.ok(!confirmation.includes('• .copilot/skills/candidate-two/SKILL.md'));
    assert.deepEqual(calls, [], 'Validate does not execute the installation before confirmation');
    clickAt(dashboard.input, browseTab);
    clickRenderedTarget(dashboard, (target) => target.type === 'modal-choice' && target.index === 1, '│ INSTALL │');
    const loading = await dashboard.wait(
      (frame) => frame.includes('LOADING') && frame.includes('Installing skill:candidate-two'),
      'installation progress',
    );
    assert.ok(loading.includes('ADD FROM CATALOG'));
    assert.ok(!loading.includes('INSTALLED RESOURCES'));
    assert.equal(loading.split(/\r?\n/)[inventoryTab.row], tabRow);
    assert.match(loading, /›\s+candidate-two/);
    assert.match(loading, /\(-\.- {2}\)___/);
    const dreamRow = (frame) => frame.split(/\r?\n/).find((row) => row.includes('(-.-  )___'));
    await dashboard.wait(
      (frame) => Boolean(dreamRow(frame) && dreamRow(frame) !== dreamRow(loading)),
      'the sleeping mascot moves its Z while installation is pending',
    );
    installation.resolve();
    const completed = await dashboard.wait(
      (frame) => frame.includes('ADD FROM CATALOG') && frame.includes('Catalog 2') && !frame.includes('LOADING'),
      'the completed install refreshes Browse without leaving it',
    );
    assert.match(completed, /›\s+candidate-two\s+skill\s+sample\s+both/);
    assert.deepEqual(
      calls.map(({ operation, id, options }) => ({
        operation,
        id,
        scope: options.scope,
        destinations: options.destinations,
      })),
      [{ operation: 'install', id: 'candidate-two', scope: 'user', destinations: ['standard', 'claude', 'mistral'] }],
    );

    dashboard.input.write('v');
    await dashboard.wait((frame) => frame.includes('Earlier revision'), 'revision picker');
    dashboard.input.write('\r');
    await dashboard.wait((frame) => frame.includes('│ REPLACE │'), 'replace button in revision options');
    clickRenderedTarget(
      dashboard,
      (target) => target.type === 'modal-install-action' && target.action === 'review',
      '│ REPLACE │',
    );
    const replacement = await dashboard.wait(
      (frame) => frame.includes('CONFIRM UPDATE') && !frame.includes('INSTALL OPTIONS'),
      'revision replacement confirmation after mouse review',
    );
    assert.ok(replacement.includes('user scope?'));
    assert.ok(replacement.includes(sha));
    assert.equal(calls.length, 1, 'Replace does not execute the update before confirmation');
  } finally {
    installation.resolve();
    await dashboard.stop();
  }
});

test('install options keep scope selections independent and only add newly selected destinations', async () => {
  const source = { catalog: 'sample', kind: 'skill', id: 'review' };
  const standardPath = '.agents/skills/review/SKILL.md';
  const copilotPath = '.github/skills/review/SKILL.md';
  const installed = { ...source, scope: 'project', managed: true, paths: [standardPath] };
  const calls = [];
  const dashboard = await startInteractiveDashboard([installed], {
    catalogResources: [source],
    targets: { project: '/fixtures/project', user: '/fixtures/user' },
    execute: async (action, resource, { scope, destinations }) => {
      calls.push({ action, id: resource.id, scope, destinations });
      return { code: 0, resources: [{ ...installed, paths: [standardPath, copilotPath] }] };
    },
  });
  const press = (key, text) => {
    dashboard.input.write(key);
    return dashboard.wait((frame) => frame.includes(text), text);
  };
  try {
    await press('a', 'ADD FROM CATALOG');
    await press('\r', 'Target: /fixtures/user');
    dashboard.input.write('\x1b[Z');
    await dashboard.wait(
      (frame) => frame.includes('│ CANCEL │') && !frame.includes('› Scope'),
      'focus moves to Cancel',
    );
    dashboard.input.write(' ');
    await dashboard.wait((frame) => !frame.includes('INSTALL OPTIONS'), 'Space activates Cancel');
    assert.deepEqual(calls, []);
    await press('\r', 'Target: /fixtures/user');
    const changeScope = (key, scope) => press(key, `Target: /fixtures/${scope}`);
    const options = await changeScope('\x1b[C', 'project');
    assert.ok(options.includes('│ 0 selected▾') && !options.includes('Standard [Installed]'));
    assert.ok(options.includes('Select at least one new destination.'));
    assert.ok(!options.includes('│ VALIDATE │'), 'an installed destination cannot be added again');
    await press('\t', '› Destinations');
    const opened = await press('\r', '› □ GitHub Copilot');
    assert.ok(opened.includes('Standard [Installed]') && opened.includes('.agents/skills/'));
    await press('\x1b[A', '› Standard [Installed]');
    dashboard.input.write(' ');
    await dashboard.flush();
    assert.ok(dashboard.frame().includes('│ 0 selected▴'));
    await press('\x1b[B', '› □ GitHub Copilot');
    await press(' ', '› ✓ GitHub Copilot');
    await press('\x1b', '│ GitHub Copilot▾');
    dashboard.input.write('\x1b[Z');
    await dashboard.wait((frame) => !frame.includes('› Destinations'), 'focus returns to scope');
    const userOptions = await changeScope('\x1b[D', 'user');
    assert.ok(userOptions.includes('│ Standard▾'));
    assert.ok(!userOptions.includes('□ GitHub Copilot'));
    const projectOptions = await changeScope('\x1b[C', 'project');
    assert.ok(projectOptions.includes('│ GitHub Copilot▾'));
    await press('\t', '› Destinations');
    await press(' ', '› ✓ GitHub Copilot');
    dashboard.input.write('\t');
    await dashboard.wait(
      (frame) => frame.includes('│ VALIDATE │') && !frame.includes('› Destinations'),
      'Tab dismisses the menu and moves to Validate',
    );
    const confirmation = await press('\r', 'CONFIRM INSTALL');
    assert.ok(confirmation.includes(`• ${copilotPath}`));
    assert.ok(!confirmation.includes(`• ${standardPath}`));
    assert.deepEqual(calls, []);
    dashboard.input.write('y');
    await dashboard.wait(
      (frame) => frame.includes('ADD FROM CATALOG') && !frame.includes('CONFIRM INSTALL') && !frame.includes('LOADING'),
      'Browse after adding the destination',
    );
    assert.deepEqual(calls, [{ action: 'install', id: source.id, scope: 'project', destinations: ['copilot'] }]);
    assert.match(detailBodyText(dashboard.frame()), /MESSAGEInstalledskill:review\./);
    await press('i', 'INSTALLED RESOURCES');
    const uninstall = await press('\x1b[3~', 'CONFIRM UNINSTALL');
    assert.ok(uninstall.includes(`• ${standardPath}`));
    assert.ok(uninstall.includes(`• ${copilotPath}`));
  } finally {
    await dashboard.stop();
  }
});

test('install options use kind defaults and block a scope with an inventory scan error', async () => {
  const candidate = { catalog: 'sample', kind: 'instruction', id: 'review' };
  const actions = { catalogResources: [candidate], execute: async () => assert.fail('options do not execute') };
  const dimensions = { columns: 80, rows: 40 };
  const project = await captureDashboardFrame([], actions, ['a', '\r', '\r'], dimensions);
  assert.ok(project.includes('Scope: Project') && project.includes('Instructions are project-scoped.'));
  assert.doesNotMatch(project, /\[User\]|\[Project\]/);
  assert.ok(project.includes('✓ GitHub Copilot'));
  assert.ok(project.includes('.github/instructions/'));
  assert.ok(project.includes('.claude/rules/'));
  assert.ok(!project.includes('□ Standard'));
  assert.ok(!project.includes('Mistral Vibe'));
  const userFrame = (keys) =>
    captureDashboardFrame([], { ...actions, catalogResources: [{ ...candidate, kind: 'agent' }] }, keys, dimensions, [
      { scope: 'user', code: 'CATALOG_ERROR', message: 'Cannot read user inventory.' },
    ]);
  const user = await userFrame(['a', '\r', '\t', '\r']);
  assert.ok(user.includes('USER unavailable: CATALOG_ERROR'));
  assert.match(user, /\[User\] \[Project\]/);
  assert.ok(user.includes('~/.copilot/agents/'));
  assert.ok(!user.includes('Mistral Vibe'));
  const closed = await userFrame(['a', '\r']);
  assert.ok(closed.includes('│ CANCEL │'));
  assert.ok(closed.includes('Cannot read user inventory.'));
  assert.ok(!closed.includes('│ VALIDATE │'));
});

test('destination menu opens above the field and scrolls at short terminal heights', async () => {
  const source = { catalog: 'sample', kind: 'skill', id: 'review' };
  const dashboard = await startInteractiveDashboard([], {
    catalogResources: [source],
    execute: async () => assert.fail('destination selection does not execute'),
  });
  const press = (key, marker) => {
    dashboard.input.write(key);
    return dashboard.wait((frame) => frame.includes(marker), marker);
  };
  try {
    await press('a', 'ADD FROM CATALOG');
    await press('\r', '│ Standard▾');
    await press('\t', '› Destinations');
    Object.assign(dashboard.output, { columns: 38, rows: 10 });
    dashboard.output.emit('resize');
    await dashboard.wait(
      (frame) => frame.includes('Pinned source audit required.') && frame.includes('│ VALIDATE │ │ CANCEL │'),
      'both install buttons remain visible in compact options',
    );
    const open = await press('\r', '› ✓ Standard');
    assert.ok(renderedTextCell(open, '› ✓ Standard').y < renderedTextCell(open, '▴').y);
    assert.ok(!open.includes('Mistral Vibe'));
    await press('\x1b[B', '› □ GitHub Copilot');
    const copilot = await press(' ', '› ✓ GitHub Copilot');
    const { x, y } = renderedTextCell(copilot, '› ✓ GitHub Copilot');
    dashboard.input.write(`\u001b[<65;${x};${y}M`);
    await dashboard.wait((frame) => frame.includes('› □ Claude Code'), 'wheel moves through the destination menu');
    await press('\x1b[B', '› □ Mistral Vibe');
    await press(' ', '› ✓ Mistral Vibe');
    const closed = await press('\x1b', '│ 3 selected▾');
    assert.ok(!closed.includes('✓ Mistral Vibe'));
  } finally {
    await dashboard.stop();
  }
});

test('Inventory Remove button accepts the production xterm cell click', async () => {
  const calls = [];
  const dashboard = await startInteractiveDashboard(
    [
      {
        catalog: 'local',
        kind: 'skill',
        id: 'local-testing',
        scope: 'project',
        managed: false,
        status: 'unmanaged',
        paths: ['.agents/skills/local-testing'],
      },
    ],
    {
      catalogResources: [{ catalog: 'sample', kind: 'skill', id: 'candidate' }],
      execute: async (operation) => {
        calls.push(operation);
        return { code: 0, resources: [] };
      },
    },
    { columns: 159, rows: 48 },
  );
  try {
    await dashboard.wait((frame) => frame.includes('Remove') && frame.includes('local-testing'), 'local skill shown');
    const position = clickRenderedTarget(
      dashboard,
      (target) => target.type === 'action' && target.action === 'remove',
      'Remove',
    );
    await dashboard.wait(
      (frame) => frame.includes('CONFIRM REMOVE'),
      `Remove confirmation from rendered cell ${position.x},${position.y}`,
    );
    assert.equal(
      dashboard.mouse.getRegions().some(({ target }) => target.type === 'action'),
      false,
      'modal choices replace underlying action hit regions',
    );
    assert.deepEqual(calls, [], 'the button opens confirmation rather than executing immediately');
  } finally {
    await dashboard.stop();
  }
});

test('inventory action hitboxes follow Ink layout across descriptions, focus, and widths', async (t) => {
  const inkRequire = require('node:module').createRequire(require.resolve('ink'));
  const { default: chalk } = await import(require('node:url').pathToFileURL(inkRequire.resolve('chalk')).href);
  const previousLevel = chalk.level;
  chalk.level = 1;
  t.after(() => {
    chalk.level = previousLevel;
  });
  const cases = [
    { columns: 160, rows: 40, description: 'Preview this resource.', focusActions: true },
    {
      columns: 160,
      rows: 48,
      description: 'A longer description for layout measurement. '.repeat(5),
    },
    {
      columns: 47,
      rows: 60,
      description: 'A longer description for layout measurement. '.repeat(5),
    },
    { columns: 40, rows: 36, description: 'Preview this resource.' },
  ];
  for (const { columns, rows, description, focusActions } of cases) {
    const calls = [];
    const resource = {
      catalog: 'sample',
      kind: 'skill',
      id: 'local-testing',
      scope: 'project',
      managed: true,
      status: 'attention',
      issues: [{ code: 'UPDATE_AVAILABLE' }],
      description,
      source_repository: 'org/repo',
      source_path: 'skills/local-testing',
      source_ref: 'abcdef0123456789abcdef0123456789abcdef01',
    };
    const dashboard = await startInteractiveDashboard(
      [resource],
      {
        execute: async (operation, selected) => {
          calls.push({ operation, id: selected.id });
          return { code: 0, messages: ['source content'] };
        },
        listSourceVersions: async () => [
          {
            sha: resource.source_ref,
            prefix: resource.source_ref.slice(0, 7),
            date: '2026-01-01',
            subject: 'Current',
          },
        ],
      },
      { columns, rows },
    );
    try {
      const initial = dashboard.frame();
      assert.ok(initial.includes('Preview / audit'), `Preview remains visible at ${columns}×${rows}`);
      if (columns === 40) {
        assert.ok(
          ['Catalog 1', 'Market'].every((label) => initial.includes(label)),
          'compact tab labels preserve every section count',
        );
      }
      if (focusActions) {
        dashboard.input.write('\x1b[Z');
        await dashboard.wait(
          (frame) => frame.includes('› Update resource'),
          'Shift+Tab marks the focused action with a plain chevron',
        );
      }
      const position = clickRenderedTarget(
        dashboard,
        (target) => target.type === 'action' && target.action === 'preview',
        'Preview / audit',
      );
      await dashboard.wait(
        (frame) => calls.length === 1,
        `preview click at ${position.x},${position.y}, region ${JSON.stringify(position.region)}`,
      );
      assert.deepEqual(calls, [{ operation: 'preview', id: 'local-testing' }]);
      if (focusActions) {
        dashboard.input.write('\u001b');
        await dashboard.wait(
          (frame) => frame.includes('DETAILS') && frame.includes('Update resource') && frame.includes('Uninstall'),
          'Preview closes back to contextual actions',
        );
        clickRenderedTarget(
          dashboard,
          (target) => target.type === 'action' && target.action === 'update',
          'Update resource',
        );
        await dashboard.wait((frame) => frame.includes('CONFIRM UPDATE'), 'Update button preserves confirmation');
        dashboard.input.write('\u001b');
        await dashboard.wait((frame) => !frame.includes('CONFIRM UPDATE'), 'Update confirmation cancels safely');

        clickRenderedTarget(
          dashboard,
          (target) => target.type === 'action' && target.action === 'revision',
          'Revisions',
        );
        await dashboard.wait((frame) => frame.includes('RESOURCE REVISIONS'), 'Revisions button opens source choices');
        dashboard.input.write('\u001b');
        await dashboard.wait((frame) => !frame.includes('RESOURCE REVISIONS'), 'Revision picker cancels safely');

        clickRenderedTarget(dashboard, (target) => target.type === 'action' && target.action === 'remove', 'Uninstall');
        await dashboard.wait((frame) => frame.includes('CONFIRM UNINSTALL'), 'Uninstall button preserves confirmation');
        assert.deepEqual(
          calls,
          [{ operation: 'preview', id: 'local-testing' }],
          'update and uninstall buttons do not bypass their confirmation steps',
        );
        dashboard.input.write('\u001b');
        await dashboard.wait((frame) => !frame.includes('CONFIRM UNINSTALL'), 'Uninstall confirmation cancels safely');
      }
    } finally {
      await dashboard.stop();
    }
  }
});

test('each wrapped Install resource button row opens install options rather than revisions', async () => {
  const candidate = {
    catalog: 'sample',
    kind: 'skill',
    id: 'candidate',
    description: 'A source-backed resource.',
    source_repository: 'org/repo',
    source_path: 'skills/candidate',
    source_ref: 'abcdef0123456789abcdef0123456789abcdef01',
  };
  for (const dimensions of [
    { columns: 47, rows: 60 },
    { columns: 160, rows: 48 },
  ]) {
    const calls = [];
    const dashboard = await startInteractiveDashboard(
      [],
      {
        catalogResources: [candidate],
        execute: async (...args) => {
          calls.push(args);
          return { code: 0, resources: [] };
        },
        listSourceVersions: async () => [
          {
            sha: candidate.source_ref,
            prefix: candidate.source_ref.slice(0, 7),
            date: '2026-01-01',
            subject: 'Current',
          },
        ],
      },
      dimensions,
    );
    try {
      dashboard.input.write('a');
      await dashboard.wait(
        (frame) => frame.includes('ADD FROM CATALOG') && frame.includes('DETAILS'),
        `Browse button panel at ${dimensions.columns}×${dimensions.rows}`,
      );
      for (const rowOffset of [-1, 0, 1]) {
        clickRenderedButtonRow(
          dashboard,
          (target) => target.type === 'action' && target.action === 'install',
          'Install resource',
          rowOffset,
        );
        await dashboard.wait((frame) => frame.includes('INSTALL OPTIONS'), `Install button row ${rowOffset}`);
        assert.equal(
          dashboard.frame().includes('RESOURCE REVISIONS'),
          false,
          'every visible Install border and label cell dispatches install, not revisions',
        );
        assert.deepEqual(calls, [], 'opening install options does not execute the installation');
        dashboard.input.write('\u001b');
        await dashboard.wait(
          (frame) => frame.includes('ADD FROM CATALOG') && !frame.includes('INSTALL OPTIONS'),
          `Install options cancel after button row ${rowOffset}`,
        );
      }
    } finally {
      await dashboard.stop();
    }
  }
});

test('mouse preserves cancel and two-stage unmanaged removal confirmations', async () => {
  const calls = [];
  const resource = {
    catalog: 'unmanaged',
    kind: 'skill',
    id: 'orphan',
    scope: 'project',
    managed: false,
    paths: ['.agents/skills/orphan'],
    status: 'unmanaged',
  };
  const dashboard = await startInteractiveDashboard(
    [resource],
    {
      execute: async (operation) => {
        calls.push(operation);
        return { code: 0, resources: [] };
      },
    },
    { columns: 40, rows: 36 },
  );
  try {
    await dashboard.wait(
      (frame) => frame.includes('Hide unmanaged') && frame.includes('orphan'),
      'unmanaged skill is visible by default before opening removal',
    );
    clickRenderedTarget(dashboard, (target) => target.type === 'action' && target.action === 'remove', 'Remove');
    await dashboard.wait((frame) => frame.includes('CONFIRM REMOVE'), 'first unmanaged removal confirmation');
    clickRenderedTarget(dashboard, (target) => target.type === 'modal-choice' && target.index === 0, 'CANCEL');
    await dashboard.wait(
      (frame) => frame.includes('INSTALLED RESOURCES') && !frame.includes('CONFIRM REMOVE'),
      'cancelled removal confirmation',
    );
    assert.deepEqual(calls, [], 'mouse cancel preserves the unmanaged resource');
    clickRenderedTarget(dashboard, (target) => target.type === 'action' && target.action === 'remove', 'Remove');
    await dashboard.wait((frame) => frame.includes('CONFIRM REMOVE'), 'reopened removal confirmation');
    clickRenderedTarget(dashboard, (target) => target.type === 'modal-choice' && target.index === 1, '│ REMOVE │');
    await dashboard.wait(
      (frame) => frame.includes('CONFIRM PERMANENT REMOVAL'),
      'second unmanaged removal confirmation',
    );
    assert.deepEqual(calls, [], 'the first mouse confirmation does not remove unmanaged content');
    clickRenderedTarget(
      dashboard,
      (target) => target.type === 'modal-choice' && target.index === 1,
      '│ REMOVE PERMANENT │',
    );
    await dashboard.wait(
      (frame) =>
        frame.includes('INSTALLED RESOURCES') &&
        !frame.includes('CONFIRM PERMANENT REMOVAL') &&
        !frame.includes('LOADING') &&
        !frame.includes('orphan'),
      'unmanaged removal completes after its second confirmation',
    );
    assert.deepEqual(calls, ['remove-unmanaged']);
  } finally {
    await dashboard.stop();
  }
});

test('Browse details expose license and pinned source only when provenance exists', async () => {
  const source = {
    catalog: 'sample',
    kind: 'skill',
    id: 'demo',
    description: 'A test resource.',
    license_status: 'MIT',
    source_repository: 'org/repo',
    source_path: 'skills/demo',
    source_ref: '0123456789abcdef0123456789abcdef01234567',
  };
  const sourceFrame = (
    await captureDashboardFrame([], { catalogResources: [source] }, ['a'], {
      columns: 120,
      rows: 60,
    })
  ).replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '');
  assert.ok(sourceFrame.includes('LICENSE'));
  assert.ok(sourceFrame.includes('MIT'));
  assert.ok(sourceFrame.includes('PINNED SOURCE'));

  const localFrame = (
    await captureDashboardFrame(
      [],
      {
        catalogResources: [
          {
            catalog: 'local',
            kind: 'skill',
            id: 'local-demo',
            description: 'A local resource.',
          },
        ],
      },
      ['a'],
      { columns: 120, rows: 60 },
    )
  ).replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '');
  assert.ok(localFrame.includes('LICENSE'));
  assert.ok(localFrame.includes('not declared'));
  assert.ok(!localFrame.includes('PINNED SOURCE'));
  assert.ok(!localFrame.includes('@0123456789abcdef0123456789abcdef01234567'));
});

test('Browse pages full descriptions, catalog/license values, and pinned sources at narrow widths', async () => {
  const description =
    'A long description with enough detail to wrap across several narrow terminal lines without losing any words.';
  const sourcePath = 'skills/long-resource-folder/with-an-extraordinarily-long-unbroken-source-path-segment';
  const sourceRef = '0123456789abcdef0123456789abcdef01234567';
  const source = `org/very-long-example-repository/${sourcePath}@${sourceRef}`;
  const catalog = 'very-long-custom-catalog-name-for-paged-browser-details';
  const license = 'Apache-2.0 WITH a very-long-proprietary-license-exception-for-extended-metadata';
  const resource = {
    catalog,
    kind: 'skill',
    id: 'long-resource',
    description,
    license_status: license,
    source_repository: 'org/very-long-example-repository',
    source_path: sourcePath,
    source_ref: sourceRef,
  };
  // PageDown advances at least one detail row; text length plus labels bounds the finite page range.
  const pageLimit = description.length + source.length + catalog.length + license.length + 64;
  for (const columns of [56, 120]) {
    const dashboard = await startInteractiveDashboard([], { catalogResources: [resource] }, { columns, rows: 40 });
    try {
      dashboard.input.write('a');
      await dashboard.wait(
        (frame) => frame.includes('ADD FROM CATALOG') && frame.includes('DETAILS') && frame.includes('long-resource'),
        'Browse and selected details before reading pages',
      );
      let allPages = '';
      let frame = dashboard.frame();
      for (let page = 0; page < pageLimit; page += 1) {
        allPages = appendDetailPage(allPages, frame);
        if (
          allPages.includes(description.replace(/\s/g, '')) &&
          allPages.includes(source.replace(/\s/g, '')) &&
          allPages.includes(catalog.replace(/\s/g, '')) &&
          allPages.includes(license.replace(/\s/g, ''))
        )
          break;
        const previousDetails = selectedDetailsFrame(frame);
        dashboard.input.write('\u001b[6~');
        try {
          frame = await dashboard.wait(
            (next) => selectedDetailsFrame(next) !== previousDetails,
            'Browse PageDown detail content',
          );
        } catch (error) {
          if (error instanceof Error && error.message === 'Timed out waiting for Browse PageDown detail content') break;
          throw error;
        }
      }
      allPages = appendDetailPage(allPages, frame);
      assert.ok(
        allPages.includes(description.replace(/\s/g, '')),
        `description remains complete at ${columns} columns`,
      );
      assert.ok(allPages.includes(source.replace(/\s/g, '')), `pinned source remains complete at ${columns} columns`);
      assert.ok(allPages.includes(catalog.replace(/\s/g, '')), `catalog label remains complete at ${columns} columns`);
      assert.ok(allPages.includes(license.replace(/\s/g, '')), `license value remains complete at ${columns} columns`);
    } finally {
      await dashboard.stop();
    }
  }
});

test('Inventory pages complete locations, descriptions, catalog labels, and licenses at narrow widths', async () => {
  const description = 'A long inventory description that must remain complete when shown in a narrow terminal.';
  const location = '/workspace/projects/a-resource-folder/with-an-extraordinarily-long-unbroken-path-segment';
  const sourceRef = '0123456789abcdef0123456789abcdef01234567';
  const catalog = 'very-long-custom-catalog-name-for-paged-inventory-details';
  const license = 'Apache-2.0 WITH a very-long-proprietary-license-exception-for-extended-metadata';
  const resource = {
    catalog,
    kind: 'skill',
    id: 'long-resource',
    scope: 'project',
    status: 'current',
    managed: true,
    paths: [location],
    source_repository: 'example/long-repository-name',
    description,
    source_ref: sourceRef,
    license_status: license,
  };
  // PageDown advances at least one detail row; text length plus labels bounds the finite page range.
  const pageLimit = description.length + location.length + sourceRef.length + catalog.length + license.length + 64;
  for (const columns of [56, 120]) {
    const dashboard = await startInteractiveDashboard([resource], {}, { columns, rows: 40 });
    try {
      let frame = dashboard.frame();
      let allPages = '';
      for (let page = 0; page < pageLimit; page += 1) {
        allPages = appendDetailPage(allPages, frame);
        if (
          allPages.includes(description.replace(/\s/g, '')) &&
          allPages.includes(location) &&
          allPages.includes('https://github.com/example/long-repository-name') &&
          allPages.includes(sourceRef.slice(0, 7)) &&
          allPages.includes(catalog.replace(/\s/g, '')) &&
          allPages.includes(license.replace(/\s/g, ''))
        )
          break;
        const previousDetails = selectedDetailsFrame(frame);
        dashboard.input.write('\u001b[6~');
        try {
          frame = await dashboard.wait(
            (next) => selectedDetailsFrame(next) !== previousDetails,
            'Inventory PageDown detail content',
          );
        } catch (error) {
          if (error instanceof Error && error.message === 'Timed out waiting for Inventory PageDown detail content')
            break;
          throw error;
        }
      }
      allPages = appendDetailPage(allPages, frame);
      assert.ok(allPages.includes(description.replace(/\s/g, '')));
      assert.ok(allPages.includes(location));
      assert.ok(allPages.includes('https://github.com/example/long-repository-name'));
      assert.ok(allPages.includes(sourceRef.slice(0, 7)));
      assert.ok(allPages.includes(catalog.replace(/\s/g, '')));
      assert.ok(allPages.includes(license.replace(/\s/g, '')));
    } finally {
      await dashboard.stop();
    }
  }
});
test('inventory keeps full resource context available across viewport sizes', async () => {
  const id = 'release-assistant-resource-v2';
  const catalog = 'platform-team';
  const resource = {
    catalog,
    kind: 'skill',
    id,
    scope: 'project',
    status: 'current',
    source_repository: 'example/platform-team',
  };
  const ansi = /\x1b\[[0-?]*[ -/]*[@-~]/g;
  const wideFrame = await captureDashboardFrame([resource]);
  const widePlain = wideFrame.replace(ansi, '');
  const wideRow = widePlain.split(/\r?\n/).find((line) => line.includes(id));
  assert.ok(wideRow, 'inventory row should show the complete resource ID');
  assert.ok(wideRow.length >= 70, 'inventory columns should use most of the list panel width');
  assert.ok(detailBodyText(widePlain).includes(`CATALOG${catalog}`), 'catalog stays in selection details');
  const largeResource = {
    ...resource,
    category: 'Release Engineering',
    tags: ['automation', 'deployments'],
    use_when: 'Prepare production releases.',
    example: 'Run release checks.',
    prerequisites: ['Release approval', 'Git access'],
  };
  const dashboard = await startInteractiveDashboard([largeResource], {}, { columns: 120, rows: 60 });
  let largeFrame = '';
  try {
    await dashboard.wait(
      (frame) => frame.includes('DETAILS') && frame.includes(id),
      'selected Inventory details before reading context pages',
    );
    let frame = dashboard.frame();
    const compactText = (value) => value.replace(ansi, '').replace(/│/g, '').replace(/\s/g, '');
    for (let page = 0; page < 8; page += 1) {
      const current = compactText(frame);
      largeFrame += current;
      if (
        [id, 'ReleaseEngineering', 'USEWHEN', 'Runreleasechecks.', 'PREREQUISITES'].every((value) =>
          largeFrame.includes(value),
        )
      )
        break;
      const previousDetails = selectedDetailsFrame(frame);
      dashboard.input.write('\u001b[6~');
      try {
        frame = await dashboard.wait(
          (next) => selectedDetailsFrame(next) !== previousDetails,
          'Inventory PageDown context content',
        );
      } catch (error) {
        if (error instanceof Error && error.message === 'Timed out waiting for Inventory PageDown context content')
          break;
        throw error;
      }
    }
  } finally {
    await dashboard.stop();
  }
  assert.ok(largeFrame.includes(id));
  assert.ok(largeFrame.includes('ReleaseEngineering'));
  assert.ok(largeFrame.includes('USEWHEN'));
  assert.ok(largeFrame.includes('Runreleasechecks.'));
  assert.ok(largeFrame.includes('PREREQUISITES'));

  const narrowFrame = await captureDashboardFrame([{ ...largeResource, id: 'short-id' }], {}, [], {
    columns: 56,
    rows: 56,
  });
  const narrowPlain = narrowFrame.replace(ansi, '');
  const narrowHeader = narrowPlain.split(/\r?\n/).find((line) => line.includes('RESOURCE') && line.includes('STATUS'));
  assert.ok(narrowHeader);
  assert.doesNotMatch(narrowHeader, /SCOPE/);
  assert.equal(narrowHeader.includes('CATALOG'), false);
  assert.ok(narrowPlain.includes('short-id'));
  assert.ok(narrowPlain.includes('PgUp/PgDn'), 'clipped metadata exposes its detail paging hint');
});
test('inventory columns align in the joined workspace at 80, 120, and 160 columns', async () => {
  const id = 'assistant';
  const catalog = 'platform-team';
  const resource = {
    id,
    catalog,
    kind: 'skill',
    scope: 'project',
    status: 'current',
    source_repository: 'example/platform-team',
  };
  const ansi = /\x1b\[[0-?]*[ -/]*[@-~]/g;
  for (const dimensions of [
    { columns: 80, rows: 56 },
    { columns: 120, rows: 60 },
    { columns: 160, rows: 60 },
  ]) {
    const plain = (await captureDashboardFrame([resource], {}, [], dimensions)).replace(ansi, '');
    const lines = plain.split(/\r?\n/);
    assert.ok(plain.includes('INSTALLED RESOURCES'));
    assert.ok(plain.includes('Search resources'));
    assert.ok(lines.some((line) => line.includes('CATALOG')));
    assert.ok(lines.some((line) => line.includes(catalog)));
    const header = lines.find((line) => line.includes('RESOURCE') && line.includes('KIND') && line.includes('STATUS'));
    const row = lines.find((line) => line.includes(id) && line.includes('Current'));
    assert.ok(header && row, `inventory row should render at ${dimensions.columns} columns`);
    assert.doesNotMatch(header, /SCOPE/);
    assert.doesNotMatch(row, /project/i);
    assert.equal(header.indexOf('RESOURCE'), row.indexOf(id));
    assert.equal(header.indexOf('KIND'), row.indexOf('skill'));
    assert.equal(header.indexOf('STATUS'), row.indexOf('Current'));
    const innerWidth = dimensions.columns - 4;
    const listWidth = dimensions.columns >= 94 ? Math.floor((innerWidth - 1) * 0.76) : innerWidth;
    assert.ok(row.length >= listWidth + 2, 'table rows should fill the list column');
  }
});
test('Inventory keeps its summary and Catalog keeps source controls at layout breakpoints', async () => {
  const sizes = [
    { columns: 75, rows: 39 },
    { columns: 76, rows: 40 },
    { columns: 93, rows: 49 },
    { columns: 94, rows: 50 },
  ];
  const resource = {
    catalog: 'platform-team',
    kind: 'skill',
    id: 'assistant-helper',
    scope: 'user',
    status: 'current',
    description: 'A reusable assistant workflow.',
    source_repository: 'example/platform-team',
    source_path: 'skills/assistant-helper',
    source_ref: 'a'.repeat(40),
  };
  const warning = {
    scope: 'user',
    code: 'SCAN_FAILED',
    message: 'A scan warning remains visible.',
  };
  const actions = { catalogResources: [resource] };
  const ansi = /\x1b\[[0-?]*[ -/]*[@-~]/g;

  for (const size of sizes) {
    const inventory = (await captureDashboardFrame([resource], {}, [], size, [warning])).replace(ansi, '');
    const browse = (await captureDashboardFrame([], actions, ['a'], size)).replace(ansi, '');
    assert.ok(inventory.includes('INSTALLED RESOURCES'));
    assert.ok(inventory.includes('SCAN_FAILED'));
    assert.ok(
      inventory.indexOf('SCAN_FAILED') < inventory.indexOf('INSTALLED RESOURCES'),
      'Inventory scan warnings stay above and reserve space before the workspace',
    );
    assert.match(browse, /ADD FROM CATALOG[^\n]*1 results/);
    assert.ok(browse.includes('Back to Catalog'));
    for (const label of ['PROJECT', 'USER', 'UPDATES']) {
      assert.ok(browse.includes(label), `Add keeps ${label} summary visible at ${size.columns}×${size.rows}`);
    }
    for (const label of ['PROJECT', 'USER', 'UPDATES']) {
      assert.ok(inventory.includes(label), `Inventory keeps ${label} summary visible at ${size.columns}×${size.rows}`);
    }
  }
});

test('Browse and Manage Catalog keep table hierarchies at desktop and compact sizes', async () => {
  const dimensions = [
    { columns: 80, rows: 56 },
    { columns: 120, rows: 60 },
    { columns: 160, rows: 40 },
    { columns: 47, rows: 60 },
  ];
  const candidate = {
    catalog: 'platform-team',
    kind: 'skill',
    id: 'assistant-helper',
    description: 'A reusable assistant workflow that prepares consistent release notes from repository changes.',
    source_repository: 'example/platform-team',
    source_path: 'skills/assistant-helper',
    source_ref: 'a'.repeat(40),
  };
  const catalogActions = {
    catalogResources: [candidate],
    userCatalogs: [{ name: 'platform-team', repository: 'example/platform-team' }],
    execute: async () => ({ code: 0, resources: [] }),
    addCatalog: async () => ({}),
    updateCatalog: async () => ({}),
    refreshCatalog: async () => ({}),
    removeCatalog: async () => ({}),
    transferCatalogs: async () => ({}),
    checkCatalogFreshness: async () => [],
  };
  const ansi = /\x1b\[[0-?]*[ -/]*[@-~]/g;
  for (const size of dimensions) {
    const browseFrame = await captureDashboardFrame([], catalogActions, ['a'], size);
    const browsePlain = browseFrame.replace(ansi, '');
    const browseLines = browsePlain.split(/\r?\n/);
    assert.ok(browsePlain.includes('ADD FROM CATALOG'));
    for (const label of ['PROJECT', 'USER', 'UPDATES']) {
      assert.ok(browsePlain.includes(label), `Add keeps ${label} summary visible at ${size.columns}×${size.rows}`);
    }
    assert.ok(browsePlain.includes('Search resources'));
    assert.ok(browsePlain.indexOf('Search resources') < browsePlain.indexOf('Back to Catalog'));
    const browseHeader = browseLines.find(
      (line) =>
        line.includes('RESOURCE') &&
        line.includes('KIND') &&
        line.includes('CATALOG') &&
        /INST(?:ALLED|\.\.\.)/.test(line),
    );
    const browseHeaderIndex = browseLines.indexOf(browseHeader);
    const browseRow = browseLines.slice(browseHeaderIndex + 1).find((line) => line.includes('›'));
    assert.ok(browseHeader && browseRow, `Browse row should render at ${size.columns} columns`);
    assert.ok(
      browseHeader.indexOf('RESOURCE') < browseHeader.indexOf('KIND') &&
        browseHeader.indexOf('KIND') < browseHeader.indexOf('CATALOG'),
      'Browse columns keep their visible order',
    );
    if (size.columns >= 80) {
      assert.ok(browseRow.includes(candidate.id), 'the resource column remains available when space allows');
      assert.equal(browseHeader.indexOf('RESOURCE'), browseRow.indexOf(candidate.id));
      assert.ok(browseRow.includes(candidate.kind));
      assert.equal(browseHeader.indexOf('KIND'), browseRow.indexOf(candidate.kind));
      assert.ok(browseRow.includes(candidate.catalog), 'the catalog column remains available when space allows');
      assert.equal(browseHeader.indexOf('CATALOG'), browseRow.indexOf(candidate.catalog));
    } else {
      assert.ok(browseRow.includes('...'), 'compact cells indicate values are truncated rather than lost');
    }
    assert.ok(
      browsePlain.includes(candidate.id) && browsePlain.includes(candidate.catalog),
      'Details keep complete resource identity visible in compact mode',
    );
    assert.ok(browsePlain.includes('DETAILS'));
    assert.ok(browsePlain.includes('PINNED SOURCE'));
    const browseListWidth = size.columns >= 94 ? Math.floor((size.columns - 5) * 0.76) : size.columns - 4;
    assert.ok(browseRow.length >= browseListWidth + 2, 'Browse rows should fill the list column');

    const catalogFrame = await captureDashboardFrame([], catalogActions, ['g'], size);
    const catalogPlain = catalogFrame.replace(ansi, '');
    assert.ok(catalogPlain.includes('CONNECTED CATALOGS 1'));
    assert.ok(
      catalogPlain.indexOf('PROJECT') < catalogPlain.indexOf('Add catalog') &&
        catalogPlain.indexOf('Add catalog') < catalogPlain.indexOf('CONNECTED CATALOGS'),
      'Manage Catalog source actions follow the summary and precede the catalog list',
    );
    for (const label of ['PROJECT', 'USER', 'UPDATES']) {
      assert.ok(
        catalogPlain.includes(label),
        `Manage Catalog keeps ${label} summary visible at ${size.columns}×${size.rows}`,
      );
    }
    assert.ok(catalogPlain.includes('platform-team'));
    assert.ok(
      catalogPlain.includes('example/platform-team') || catalogPlain.includes('PgUp/PgDn'),
      'the repository remains visible or reachable through Details paging',
    );
    assert.ok(catalogPlain.includes('Add catalog'));
    assert.ok(catalogPlain.includes('Edit'));
    assert.ok(catalogPlain.includes('Refresh'));
    assert.ok(catalogPlain.includes('Remove'));
    assert.equal(
      catalogPlain.split(/\r?\n/).length,
      size.rows,
      `Catalogs should remain inside the ${size.columns}×${size.rows} terminal`,
    );
  }
});

test('Browse details and Manage Catalog rows keep long resource values readable as the viewport grows', async () => {
  const source = 'platform-engineering-team';
  const id = 'deployment-automation-assistant';
  const repository = 'github.com/platform-engineering/automation-catalog';
  const candidate = {
    catalog: source,
    kind: 'instruction',
    id,
    source_repository: 'example/platform',
    source_path: 'instructions/deploy.md',
    source_ref: 'a'.repeat(40),
  };
  const ansi = /\x1b\[[0-?]*[ -/]*[@-~]/g;
  for (const columns of [80, 120, 160]) {
    const size = { columns, rows: columns === 160 ? 40 : 60 };
    const browser = (await captureDashboardFrame([], { catalogResources: [candidate] }, ['a'], size)).replace(ansi, '');
    assert.ok(browser.includes('RESOURCE') && browser.includes('KIND'));
    const compactBrowser = browser.replace(/\s/g, '');
    assert.ok(compactBrowser.includes(id), `full resource ID remains available in Browse details at ${columns}`);
    assert.ok(compactBrowser.includes(source), `catalog identity remains available at ${columns}`);

    const managementActions = { userCatalogs: [{ name: source, repository }] };
    const management = (await captureDashboardFrame([], managementActions, ['g'], size)).replace(ansi, '');
    assert.ok(management.includes('CONNECTED CATALOGS 1'));
    for (const label of ['PROJECT', 'USER', 'UPDATES']) assert.ok(management.includes(label));
    const compactManagement = management.replace(/[\s│]/g, '');
    assert.ok(compactManagement.includes(source), `catalog name should remain visible at ${columns}`);
    assert.ok(compactManagement.includes(repository), `catalog repository should remain visible at ${columns}`);
  }
});

test('dashboard lists widen when detail columns are hidden', async () => {
  const size = { columns: 160, rows: 60 };
  const resource = {
    catalog: 'platform-team',
    kind: 'skill',
    id: 'assistant-helper',
    scope: 'project',
    status: 'current',
    source_repository: 'example/platform-team',
    source_path: 'skills/assistant-helper',
    source_ref: 'a'.repeat(40),
  };
  for (const entry of [
    { resources: [resource], actions: {}, keys: [], label: 'INSTALLED RESOURCES' },
    {
      resources: [],
      actions: { catalogResources: [resource] },
      keys: ['a'],
      label: 'ADD FROM CATALOG',
    },
  ]) {
    const withDetails = (await captureDashboardFrame(entry.resources, entry.actions, entry.keys, size)).replace(
      /\x1b\[[0-?]*[ -/]*[@-~]/g,
      '',
    );
    const withoutDetails = (
      await captureDashboardFrame(entry.resources, entry.actions, [...entry.keys, 'd'], size)
    ).replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '');
    const header = (frame) =>
      frame
        .split(/\r?\n/)
        .find((line) =>
          entry.resources.length
            ? /RESOURCE\s+KIND\s+STATUS/.test(line)
            : /RESOURCE\s+KIND\s+CATALOG\s+INSTALLED/.test(line),
        );
    assert.ok(withDetails.includes(entry.label) && withoutDetails.includes(entry.label));
    const splitHeader = header(withDetails);
    const fullHeader = header(withoutDetails);
    assert.ok(splitHeader && fullHeader, `${entry.label} header should render in both modes`);
    assert.ok(
      fullHeader.indexOf('KIND') > splitHeader.indexOf('KIND'),
      `${entry.label} gives its resource column more room when details are hidden`,
    );
  }

  const actions = { userCatalogs: [{ name: 'tooling', repository: 'example/tool-catalog' }] };
  const withDetails = await captureDashboardFrame([], actions, ['g'], size);
  const withoutDetails = await captureDashboardFrame([], actions, ['g', 'd'], size);
  assert.ok(withDetails.includes('REPOSITORY'));
  assert.ok(!withoutDetails.includes('REPOSITORY'), 'D hides Catalogs details');
});
test('source-version picker adapts SHA, date, and subject columns at 80 and 120 columns', async () => {
  const resource = {
    catalog: 'platform-team',
    kind: 'skill',
    id: 'assistant-helper',
    scope: 'project',
    status: 'current',
    source_repository: 'example/platform-team',
    source_path: 'skills/assistant-helper',
    source_ref: 'a'.repeat(40),
  };
  const versions = [
    {
      sha: 'a'.repeat(40),
      prefix: 'abcdef0',
      date: '2025-04-03T12:13:14Z',
      subject: 'Add TUI table sizing',
    },
    {
      sha: 'b'.repeat(40),
      prefix: 'fedcba987',
      date: '2025-04-04T12:13:14Z',
      subject: 'Fix adaptive columns in terminal frames',
    },
  ];
  for (const dimensions of [
    { columns: 80, rows: 56 },
    { columns: 120, rows: 60 },
  ]) {
    const frame = await captureDashboardFrame(
      [resource],
      {
        listSourceVersions: () => versions,
      },
      ['v'],
      dimensions,
    );
    const lines = frame.split(/\r?\n/);
    const revisions = separatedPanelFrame(frame, 'RESOURCE REVISIONS', true);
    const shortcuts = separatedPanelFrame(frame, 'SHORTCUTS');
    assert.deepEqual(
      revisions.header.map((line) => line.trim()),
      ['platform-team / skill:assistant-helper', 'Select a commit to update; the catalog pin remains unchanged.'],
    );
    assert.equal(revisions.body[0].trim(), '', 'the existing gap stays in the revision body');
    assert.equal(
      revisions.body.length,
      versions.length + 1,
      'moving metadata preserves both revision rows and the body gap',
    );
    const lastFilterRow = lines.findLastIndex((line) =>
      /All kinds|All catalogs|All licenses|Hide unmanaged/.test(line),
    );
    assert.ok(
      lastFilterRow >= 0 && revisions.topIndex > lastFilterRow,
      'the revision dialog leaves Inventory controls visible',
    );
    assert.equal(shortcuts.topIndex, revisions.bottomIndex + 2, 'modal frames have one gap row');
    assert.deepEqual(
      shortcuts.body.map((line) => line.trim()),
      ['Actions', 'ENTER UPDATE', 'Navigation', '↑↓ SELECT · ESC BACK'],
    );
    assert.ok(
      revisions.body.some((line) => line.startsWith(`› ${versions[0].prefix}`)),
      'the selected revision marker remains visible',
    );
    const first = lines.find((line) => line.includes(versions[0].prefix) && line.includes(versions[0].subject));
    const second = lines.find((line) => line.includes(versions[1].prefix) && line.includes(versions[1].subject));
    assert.ok(first && second, `revision rows should render at ${dimensions.columns} columns`);
    assert.equal(first.indexOf('2025-04-03'), second.indexOf('2025-04-04'));
    assert.equal(first.indexOf(versions[0].subject), second.indexOf(versions[1].subject));
    assert.ok(first.length <= dimensions.columns);
  }
});

test('revision viewport keeps the selected commit and separated shortcuts bounded on narrow short terminals', async () => {
  const resource = {
    catalog: 'platform-team',
    kind: 'skill',
    id: 'assistant-helper',
    scope: 'project',
    status: 'current',
    source_repository: 'example/platform-team',
    source_path: 'skills/assistant-helper',
    source_ref: 'a'.repeat(40),
  };
  const versions = Array.from({ length: 18 }, (_, index) => ({
    sha: index.toString(16).padStart(40, '0'),
    prefix: index.toString(16).padStart(7, '0'),
    date: '2025-04-03T12:13:14Z',
    subject: `Revision ${index + 1} with a complete subject`,
  }));
  for (const dimensions of [
    { columns: 40, rows: 16 },
    { columns: 80, rows: 18 },
  ]) {
    const selectedIndex = 9;
    const dashboard = await startInteractiveDashboard([resource], { listSourceVersions: () => versions }, dimensions);
    try {
      dashboard.input.write('v');
      let frame = await dashboard.wait(
        (frame) => frame.includes('RESOURCE REVISIONS') && frame.includes(versions[0].prefix),
        'revision table',
      );
      assert.match(frame, /platform-team \//);
      assert.match(frame, /skill:assistant-helper/);
      for (const version of versions.slice(1, selectedIndex + 1)) {
        dashboard.input.write('\x1b[B');
        frame = await dashboard.wait((frame) => frame.includes(`› ${version.prefix}`), 'selected revision');
        assert.equal(frame.split(/\r?\n/).length, dimensions.rows, 'the overlay stays inside the terminal height');
      }
      while (frame.includes('↓ Shift+↑/↓ scroll')) {
        const previous = frame;
        dashboard.input.write('\x1b[1;2B');
        frame = await dashboard.wait((frame) => frame !== previous, 'scroll toward revision shortcuts');
      }
      const shortcuts = separatedPanelFrame(frame, 'SHORTCUTS');
      for (const hint of ['↑↓ SELECT', 'ENTER UPDATE', 'ESC BACK']) {
        assert.ok(shortcuts.body.join(' ').includes(hint), `the complete ${hint} hint is reachable`);
      }
      assert.ok(shortcuts.right < dimensions.columns && shortcuts.bottomIndex < dimensions.rows);
    } finally {
      await dashboard.stop();
    }
  }
});
test('narrow inventory terminal links wrapped URL fragments to the complete location', async () => {
  const { PassThrough } = require('node:stream');
  const { runDashboard } = await import('../dashboard.mts');
  const input = new PassThrough();
  input.isTTY = true;
  input.setRawMode = () => {};
  input.ref = () => {};
  input.unref = () => {};
  const output = new PassThrough();
  output.isTTY = true;
  output.columns = 40;
  output.rows = 80;
  let rendered = '';
  output.on('data', (chunk) => {
    rendered += chunk.toString();
  });
  const url = 'https://github.com/grasdouble/AI-Kit';
  const done = runDashboard(
    [
      {
        catalog: 'AI-Kit',
        kind: 'skill',
        id: 'demo',
        scope: 'project',
        status: 'current',
        managed: true,
        source_repository: 'grasdouble/AI-Kit',
        description: 'Demo resource.',
      },
    ],
    input,
    output,
  );
  await waitForOutput(
    output,
    () => rendered,
    (text) => text.includes('\u001b[?2026l'),
    'the initial dashboard frame',
  );
  input.write('2');
  await waitForOutput(
    output,
    () => rendered,
    (text) => text.includes(url),
    'the Project resource location',
  );
  input.write('q');
  assert.equal(await done, true);
  input.destroy();
  output.destroy();

  const anchors = [...rendered.matchAll(/\u001b\]8;;([^\u001b]*)\u001b\\([^\u001b]*)\u001b\]8;;\u001b\\/g)];
  const locationAnchors = anchors.filter(([, href]) => href === url);
  assert.ok(locationAnchors.length > 1, 'the narrow location URL wraps into hyperlink fragments');
  assert.ok(
    locationAnchors.every(([, href]) => href === url),
    'every fragment targets the complete URL',
  );
  assert.ok(
    locationAnchors
      .map(([, , text]) => text)
      .join('')
      .includes(url),
    'the linked visible fragments retain the complete URL',
  );
  assert.ok(
    locationAnchors.some(([, , text]) => text === 'AI-Kit'),
    'URL wrapping preserves the complete final repository segment',
  );
});
test('inventory detail pages preserve update paths and keep shortcuts inside short layouts', async () => {
  const path = '.agents/skills/engineering/a-resource-with-a-deliberately-long-name/SKILL.md';
  const issue = `Update available: ${path}`;
  const resource = {
    catalog: 'engineering',
    kind: 'skill',
    id: 'long-update',
    scope: 'user',
    status: 'attention',
    issues: [{ code: 'UPDATE_AVAILABLE', paths: [path] }],
  };
  for (const { columns, rows } of [
    { columns: 40, rows: 36 },
    { columns: 100, rows: 56 },
  ]) {
    const dashboard = await startInteractiveDashboard([resource], {}, { columns, rows });
    try {
      let frame = dashboard.frame();
      let allPages = '';
      for (let page = 0; page < 20; page += 1) {
        allPages = appendDetailPage(allPages, frame);
        if (allPages.includes(issue.replace(/\s/g, ''))) break;
        const previousDetails = selectedDetailsFrame(frame);
        dashboard.input.write('\u001b[6~');
        try {
          frame = await dashboard.wait(
            (next) => selectedDetailsFrame(next) !== previousDetails,
            'update path detail page',
          );
        } catch (error) {
          if (error instanceof Error && error.message === 'Timed out waiting for update path detail page') break;
          throw error;
        }
      }
      allPages = appendDetailPage(allPages, frame);
      assert.ok(
        allPages.includes(issue.replace(/\s/g, '')),
        `complete update path remains available at ${columns}x${rows}: ${allPages}\n${frame}`,
      );
      const frameLines = frame.split(/\r?\n/);
      assert.equal(frameLines.length, rows, `the rendered frame should occupy ${rows} rows`);
      assert.ok(
        frame.includes('I Catalog') && /M Market(?:place)?/.test(frame) && frame.includes('F filter'),
        'section and filter navigation stay visible',
      );
      const shortcuts = separatedPanelFrame(frame, 'SHORTCUTS', false, rows < 30 || columns < 76);
      assert.equal(shortcuts.bottomIndex, rows - 1, 'the shortcut panel stays bottom-anchored');
      assert.ok(shortcuts.body.some((line) => line.includes('Q quit')));
      if (columns === 40) {
        assert.ok(
          frame.includes('PROJECT') && frame.includes('USER') && frame.includes('UPDATES'),
          'short layouts retain compact summary cards',
        );
      }
    } finally {
      await dashboard.stop();
    }
  }
});

test('managed inventory U confirms an update and renders the successful result', async () => {
  const { PassThrough } = require('node:stream');
  const { runDashboard } = await import('../dashboard.mts');
  const resource = {
    catalog: 'Test',
    kind: 'skill',
    id: 'update-me',
    scope: 'project',
    status: 'attention',
    managed: true,
    issues: [{ code: 'UPDATE_AVAILABLE', paths: ['.agents/skills/update-me/SKILL.md'] }],
    source_repository: 'example/repo',
    source_path: 'skills/update-me/SKILL.md',
    source_ref: 'a'.repeat(40),
    description: 'A managed resource with an available update.',
  };
  const updatedResource = { ...resource, status: 'current', issues: [] };
  const executions = [];
  const input = new PassThrough();
  input.isTTY = true;
  input.setRawMode = () => {};
  input.ref = () => {};
  input.unref = () => {};
  const output = new PassThrough();
  output.isTTY = true;
  output.columns = 120;
  output.rows = 56;
  let rendered = '';
  output.on('data', (chunk) => {
    rendered += chunk.toString();
  });
  const done = runDashboard([resource], input, output, [], {
    showOnboarding: false,
    execute: async (...args) => {
      executions.push(args);
      return {
        code: 0,
        messages: ['Update complete'],
        resources: [updatedResource],
        errors: [],
      };
    },
  });
  let finished = false;
  const latestFrame = () => {
    const start = rendered.lastIndexOf('\u001b[?2026h');
    const end = rendered.indexOf('\u001b[?2026l', start);
    return start >= 0 && end > start
      ? rendered
          .slice(start, end)
          .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
          .replace(/\u001b\]8;;[^\u001b]*(?:\u0007|\u001b\\)/g, '')
      : '';
  };
  const waitForFrame = (predicate, description) =>
    waitForOutput(output, latestFrame, predicate, `dashboard ${description}`);

  try {
    await waitForFrame((frame) => frame.includes('↑↓ navigate'), 'the Inventory screen');
    input.write('2');
    await waitForFrame((frame) => frame.includes(resource.id), 'the Project resource');
    input.write('u');
    const confirmation = await waitForFrame((frame) => frame.includes('CONFIRM UPDATE'), 'the update confirmation');
    const confirmationText = confirmation.replace(/[│]/g, ' ').replace(/\s+/g, ' ');
    assert.ok(confirmationText.includes('latest upstream version'));
    assert.ok(confirmationText.includes('Kitia checks local changes first'));
    assert.ok(confirmation.includes('Y/N SHORTCUTS'));
    assert.equal(executions.length, 0, 'U must request confirmation, not execute immediately');

    input.write('y');
    let completed = await waitForFrame(
      (frame) => !frame.includes('CONFIRM UPDATE') && !frame.includes('LOADING') && frame.includes('Current'),
      'the updated resource status',
    );
    for (let page = 0; page < 10 && !completed.includes('Update complete'); page += 1) {
      const previousDetails = detailBodyText(completed);
      input.write('\u001b[6~');
      completed = await waitForFrame(
        (frame) => detailBodyText(frame) !== previousDetails,
        'the next update details page',
      );
    }
    assert.ok(completed.includes('Update complete'), 'the success message is reachable in the updated details');
    assert.equal(executions.length, 1);
    assert.equal(executions[0][0], 'update');
    assert.deepEqual(executions[0][1], resource);
    assert.equal(executions[0][2].scope, undefined);
    assert.equal(executions[0][2].destinations, undefined);
    assert.equal(typeof executions[0][2].onProgress, 'function');
    assert.ok(completed.includes('Current'), 'the returned refreshed resource replaces its old status');
    input.write('q');
    assert.equal(await done, true);
    finished = true;
  } finally {
    if (!finished) {
      input.write('\x1b');
      await new Promise((resolve) => setTimeout(resolve, 20));
      input.write('q');
    }
    await done;
    input.destroy();
    output.destroy();
  }
});

test('managed inventory U selects Update and Enter executes the confirmed action', async () => {
  const { PassThrough } = require('node:stream');
  const { runDashboard } = await import('../dashboard.mts');
  const resource = {
    catalog: 'Test',
    kind: 'skill',
    id: 'enter-update',
    scope: 'project',
    status: 'attention',
    managed: true,
    issues: [{ code: 'UPDATE_AVAILABLE', paths: ['.agents/skills/enter-update/SKILL.md'] }],
  };
  const updatedResource = { ...resource, status: 'current', issues: [] };
  const executions = [];
  const input = new PassThrough();
  input.isTTY = true;
  input.setRawMode = () => {};
  input.ref = () => {};
  input.unref = () => {};
  const output = new PassThrough();
  output.isTTY = true;
  output.columns = 120;
  output.rows = 56;
  let rendered = '';
  output.on('data', (chunk) => {
    rendered += chunk.toString();
  });
  const done = runDashboard([resource], input, output, [], {
    showOnboarding: false,
    execute: async (...args) => {
      executions.push(args);
      return {
        code: 0,
        messages: ['Update complete'],
        resources: [updatedResource],
        errors: [],
      };
    },
  });
  let finished = false;
  const latestFrame = () => {
    const start = rendered.lastIndexOf('\u001b[?2026h');
    const end = rendered.indexOf('\u001b[?2026l', start);
    return start >= 0 && end > start
      ? rendered
          .slice(start, end)
          .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
          .replace(/\u001b\]8;;[^\u001b]*(?:\u0007|\u001b\\)/g, '')
      : '';
  };
  const waitForFrame = (predicate, description) =>
    waitForOutput(output, latestFrame, predicate, `dashboard ${description}`);

  try {
    await waitForFrame((frame) => frame.includes('↑↓ navigate'), 'the Inventory screen');
    input.write('2');
    await waitForFrame((frame) => frame.includes(resource.id), 'the Project resource');
    input.write('u');
    const confirmation = await waitForFrame((frame) => frame.includes('CONFIRM UPDATE'), 'the update confirmation');
    assert.ok(confirmation.includes('UPDATE'), 'the confirmation offers the Update action');
    assert.equal(executions.length, 0, 'U must not execute before confirmation');

    input.write('\r');
    const completed = await waitForFrame(
      (frame) => frame.includes('Update complete') && frame.includes('Current'),
      'the successful update result',
    );
    assert.equal(executions.length, 1);
    assert.equal(executions[0][0], 'update');
    assert.deepEqual(executions[0][1], resource);
    assert.equal(executions[0][2].scope, undefined);
    assert.equal(executions[0][2].destinations, undefined);
    assert.equal(typeof executions[0][2].onProgress, 'function');
    assert.ok(completed.includes('Update complete'));
    assert.ok(completed.includes('Current'), 'the refreshed resource replaces its old status');
    input.write('q');
    assert.equal(await done, true);
    finished = true;
  } finally {
    if (!finished) input.destroy();
    await done;
    input.destroy();
    output.destroy();
  }
});

test('local conflicts and GH force-required updates require explicit retry consent', async () => {
  const { PassThrough } = require('node:stream');
  const { runDashboard } = await import('../dashboard.mts');
  const resource = {
    catalog: 'Test',
    kind: 'skill',
    id: 'conflicted-skill',
    scope: 'project',
    status: 'update',
    managed: true,
  };

  function modalText(frame, title) {
    const lines = frame.split(/\r?\n/);
    const heading = `┌─ ${title} `;
    const top = lines.findIndex((line) => line.includes(heading));
    if (top < 0) return '';
    const left = lines[top].indexOf(heading);
    const right = lines[top].indexOf('┐', left + heading.length);
    const bottom = lines.findIndex((line, index) => index > top && line[left] === '└' && line[right] === '┘');
    if (bottom < 0) return '';
    return lines
      .slice(top + 1, bottom)
      .map((line) => line.slice(left + 1, right))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  for (const category of [
    'tracked-modification',
    'untracked-skill-content',
    'github-force-required',
    'github-next-destination',
    'github-repeated-destination',
  ]) {
    const ghForceRequired = category.startsWith('github-');
    const responses = ghForceRequired ? ['no', 'escape', 'yes'] : ['no', 'yes'];
    for (const response of responses) {
      const accept = response === 'yes';
      const input = new PassThrough();
      input.isTTY = true;
      input.setRawMode = () => {};
      input.ref = () => {};
      input.unref = () => {};
      const output = new PassThrough();
      output.isTTY = true;
      output.columns = 100;
      output.rows = 48;
      let rendered = '';
      output.on('data', (chunk) => {
        rendered += chunk.toString();
      });
      const calls = [];
      const done = runDashboard([resource], input, output, [], {
        showOnboarding: false,
        execute: async (...args) => {
          calls.push(args);
          if (calls.length === 1 && ghForceRequired) {
            const error = new Error('raw GH overwrite diagnostic');
            error.code = 'GH_FORCE_REQUIRED';
            error.category = 'github-force-required';
            error.paths = [];
            error.recoverable = true;
            error.agent = 'standard';
            error.userMessage = 'GitHub CLI says this skill is already installed and requires --force.';
            error.technicalDetail = 'raw secret diagnostic: token=secret-value';
            throw error;
          }
          if (calls.length === 1) {
            const error = new Error('local conflict');
            error.code = 'LOCAL_CONFLICT';
            error.category = category;
            error.paths = [
              category === 'tracked-modification'
                ? '.agents/skills/conflicted-skill/SKILL.md'
                : '.agents/skills/conflicted-skill/local-note.txt',
            ];
            error.recoverable = true;
            throw error;
          }
          if (calls.length === 2 && category === 'github-next-destination') {
            const error = new Error('raw GH overwrite diagnostic for another destination');
            error.code = 'GH_FORCE_REQUIRED';
            error.category = 'github-force-required';
            error.paths = [];
            error.recoverable = true;
            error.agent = 'claude';
            error.userMessage = 'GitHub CLI says this skill is already installed and requires --force for claude.';
            throw error;
          }
          if (calls.length === 2 && category === 'github-repeated-destination') {
            const error = new Error('raw GH overwrite diagnostic repeated');
            error.code = 'GH_FORCE_REQUIRED';
            error.category = 'github-force-required';
            error.paths = [];
            error.recoverable = true;
            error.agent = 'standard';
            error.userMessage = 'GitHub CLI says this skill is already installed and requires --force.';
            throw error;
          }
          return {
            code: 0,
            messages: ['Update complete'],
            resources: [{ ...resource, status: 'current' }],
            errors: [],
          };
        },
      });
      const latestFrame = () => {
        const start = rendered.lastIndexOf('\u001b[?2026h');
        const end = rendered.indexOf('\u001b[?2026l', start);
        return start >= 0 && end > start
          ? rendered
              .slice(start, end)
              .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
              .replace(/\u001b\]8;;[^\u001b]*(?:\u0007|\u001b\\)/g, '')
          : '';
      };
      const waitForFrame = (predicate, label) => waitForOutput(output, latestFrame, predicate, `dashboard ${label}`);

      try {
        await waitForFrame((frame) => frame.includes('↑↓ navigate'), 'inventory');
        input.write('2');
        await waitForFrame((frame) => frame.includes(resource.id), 'the Project resource');
        input.write('u');
        await waitForFrame((frame) => frame.includes('CONFIRM UPDATE'), 'update confirmation');
        input.write('\r');
        const promptTitle = ghForceRequired ? 'GH REQUESTS OVERWRITE' : 'LOCAL CONFLICT';
        const conflict = await waitForFrame((frame) => frame.includes(promptTitle), 'force confirmation');
        const promptText = modalText(conflict, promptTitle);
        assert.ok(promptText.includes('conflicted-skill'));
        assert.ok(promptText.includes('catalog Test'));
        assert.ok(promptText.includes('scope project'));
        if (ghForceRequired) {
          assert.ok(promptText.includes('already installed'), `missing installation reason: ${promptText}`);
          assert.ok(promptText.includes('requires'), `missing GH force requirement: ${promptText}`);
          assert.ok(promptText.includes('--force'), `missing explicit force flag: ${promptText}`);
          assert.ok(promptText.includes('for standard'), `missing retry target in modal: ${promptText}`);
          assert.ok(promptText.includes('local-modification and untracked-content checks still apply'));
          assert.ok(!promptText.includes('secret-value'));
        } else {
          assert.ok(
            conflict.includes(
              category === 'tracked-modification'
                ? '.agents/skills/conflicted-skill/SKILL.md'
                : '.agents/skills/conflicted-skill/local-note.txt',
            ),
          );
        }
        assert.ok(conflict.includes('YES, RETRY WITH --FORCE'));
        assert.equal(calls.length, 1, 'the first update attempt has no retry flag');
        assert.equal(calls[0][2].scope, undefined);
        assert.equal(calls[0][2].destinations, undefined);
        assert.equal(typeof calls[0][2].onProgress, 'function');

        if (accept) {
          input.write('\x1b[C');
          await new Promise((resolve) => setImmediate(resolve));
          input.write('\r');
          if (category === 'github-next-destination') {
            const nextPrompt = await waitForFrame(
              (frame) => modalText(frame, promptTitle).includes('for claude'),
              'second destination force confirmation',
            );
            const nextPromptText = modalText(nextPrompt, promptTitle);
            assert.ok(nextPromptText.includes('already installed'), `missing destination reason: ${nextPromptText}`);
            assert.ok(nextPromptText.includes('requires'), `missing force requirement: ${nextPromptText}`);
            assert.ok(nextPromptText.includes('--force'), `missing force flag: ${nextPromptText}`);
            assert.equal(calls.length, 2);
            const { onProgress: firstProgress, ...firstRetryOptions } = calls[1][2];
            assert.equal(typeof firstProgress, 'function');
            assert.deepEqual(firstRetryOptions, {
              scope: undefined,
              destinations: undefined,
              ghForce: true,
              ghForceAgent: 'standard',
            });
            input.write('\x1b[C');
            await new Promise((resolve) => setImmediate(resolve));
            input.write('\r');
            try {
              await waitForFrame(
                (frame) => calls.length === 3 && frame.includes('Current'),
                'second destination forced update',
              );
            } catch (error) {
              throw new Error(`${error}\n${latestFrame()}\nupdate calls: ${calls.length}`);
            }
            assert.equal(calls.length, 3);
            const { onProgress: secondProgress, ...secondRetryOptions } = calls[2][2];
            assert.equal(typeof secondProgress, 'function');
            assert.deepEqual(secondRetryOptions, {
              scope: undefined,
              destinations: undefined,
              ghForce: true,
              ghForceAgent: 'claude',
            });
            input.write('q');
            assert.equal(await done, true);
          } else if (category === 'github-repeated-destination') {
            const failure = await waitForFrame(
              (frame) => frame.includes('UPDATE FAILED'),
              'same-destination retry failure',
            );
            assert.ok(
              !failure.includes('GH REQUESTS OVERWRITE'),
              'the same destination must not get an endless force prompt',
            );
            assert.equal(calls.length, 2);
            input.write('\x1b');
            await waitForFrame(
              (frame) =>
                frame.includes('INSTALLED RESOURCES') &&
                frame.includes('↑↓ navigate') &&
                !frame.includes('UPDATE FAILED'),
              'dismissed same-destination failure',
            );
            input.write('q');
            assert.equal(await done, false);
          } else {
            await waitForFrame(
              (frame) => new RegExp(`${resource.id}[^\\n]*Current`).test(frame),
              'forced update result in Project',
            );
            assert.equal(calls.length, 2);
            const { onProgress: retryProgress, ...retryOptions } = calls[1][2];
            assert.equal(typeof retryProgress, 'function');
            assert.deepEqual(
              retryOptions,
              ghForceRequired
                ? {
                    scope: undefined,
                    destinations: undefined,
                    ghForce: true,
                    ghForceAgent: 'standard',
                  }
                : { scope: undefined, destinations: undefined, force: true },
            );
            input.write('q');
            assert.equal(await done, true);
          }
        } else {
          input.write(response === 'escape' ? '\x1b' : '\r');
          await waitForFrame(
            (frame) =>
              frame.includes('INSTALLED RESOURCES') && frame.includes('↑↓ navigate') && !frame.includes(promptTitle),
            'cancelled force prompt',
          );
          assert.equal(calls.length, 1, 'declining must not retry');
          input.write('q');
          assert.equal(await done, false);
        }
      } finally {
        input.write('\x1b');
        await new Promise((resolve) => setTimeout(resolve, 20));
        input.write('q');
        await Promise.race([done.catch(() => {}), new Promise((resolve) => setTimeout(resolve, 100))]);
        input.destroy();
        output.destroy();
      }
    }
  }
});

test('failed managed updates show an actionable error modal in compact and normal layouts', async () => {
  const { PassThrough } = require('node:stream');
  const { runDashboard } = await import('../dashboard.mts');
  const resource = {
    catalog: 'AI-Kit',
    kind: 'skill',
    id: 'conventional-commits',
    scope: 'project',
    status: 'update',
    managed: true,
  };
  const actualError =
    'Could not update AI-Kit catalog skill conventional-commits for standard: gh exited with status 1. GitHub reports an API rate limit; wait for the limit to reset, then retry. No destinations were confirmed updated before this failure.';

  for (const rows of [36, 56]) {
    const input = new PassThrough();
    input.isTTY = true;
    input.setRawMode = () => {};
    input.ref = () => {};
    input.unref = () => {};
    const output = new PassThrough();
    output.isTTY = true;
    output.columns = 80;
    output.rows = rows;
    let rendered = '';
    output.on('data', (chunk) => {
      rendered += chunk.toString();
    });
    let executions = 0;
    const done = runDashboard([resource], input, output, [], {
      execute: async () => {
        executions += 1;
        if (rows === 36) {
          const error = new Error(
            `${actualError} gh diagnostic: GitHub API rate limit exceeded; ghp_secret_token_value`,
          );
          error.userMessage = actualError;
          error.technicalDetail = 'GitHub API rate limit exceeded; ghp_secret_token_value';
          throw error;
        }
        return {
          code: 1,
          messages: ['GitHub API rate limit exceeded; ghp_secret_token_value'],
          failure: { code: 'GH_UPDATE_FAILED', userMessage: actualError },
          resources: [resource],
          errors: [],
        };
      },
    });
    const latestFrame = () => {
      const start = rendered.lastIndexOf('\u001b[?2026h');
      const end = rendered.indexOf('\u001b[?2026l', start);
      return start >= 0 && end > start
        ? rendered
            .slice(start, end)
            .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
            .replace(/\u001b\]8;;[^\u001b]*(?:\u0007|\u001b\\)/g, '')
        : '';
    };
    const waitForFrame = (predicate, description) =>
      waitForOutput(output, latestFrame, predicate, `dashboard ${description}`);
    const waitForDone = async () => {
      let timer;
      try {
        return await Promise.race([
          done,
          new Promise((resolve) => {
            timer = setTimeout(() => resolve(null), 1_000);
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    };

    try {
      await waitForFrame((frame) => frame.includes('↑↓ navigate'), 'the Inventory screen');
      input.write('2');
      await waitForFrame((frame) => frame.includes(resource.id), 'the Project resource');
      input.write('u');
      await waitForFrame((frame) => frame.includes('CONFIRM UPDATE'), 'the update confirmation');
      input.write('y');
      const failed = await waitForFrame((frame) => frame.includes('UPDATE FAILED'), 'the failed update modal');
      const normalized = failed.replace(/[│]/g, '').replace(/\s+/g, ' ');
      assert.ok(normalized.includes(actualError), `the modal must show the safe actionable error:\n${failed}`);
      assert.doesNotMatch(failed, /gh diagnostic|ghp_secret_token_value|GitHub API rate limit exceeded;/);
      assert.ok(failed.includes('SHORTCUTS'));
      assert.equal(executions, 1);

      input.write('\x1b');
      const dismissed = await waitForFrame(
        (frame) => !frame.includes('UPDATE FAILED') && frame.includes('INSTALLED RESOURCES'),
        'the dashboard after dismissing the error',
      );
      assert.ok(dismissed.includes('INSTALLED RESOURCES'));
      input.write('q');
      assert.equal(await waitForDone(), false, 'a failed CLI status must remain nonzero after dismissal');
    } finally {
      if (executions) {
        input.write('\x1b');
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      input.write('\x03');
      await waitForDone();
      input.destroy();
      output.destroy();
    }
  }
});

test('joined Inventory keeps row selection geometry stable across detail lengths', async () => {
  const resources = [
    {
      catalog: 'sample',
      kind: 'skill',
      id: 'short-detail',
      scope: 'project',
      status: 'current',
      description: 'Short.',
    },
    {
      catalog: 'sample',
      kind: 'skill',
      id: 'long-detail',
      scope: 'project',
      status: 'update',
      issues: [{ code: 'UPDATE_AVAILABLE', paths: ['.agents/skills/example/SKILL.md'] }],
      description: 'Long description for the selected resource. '.repeat(5),
    },
    ...['third', 'fourth', 'fifth'].map((id) => ({
      catalog: 'sample',
      kind: 'skill',
      id,
      scope: 'project',
      status: 'current',
    })),
  ];
  const dimensions = { columns: 120, rows: 56 };
  const ansi = /\x1b\[[0-?]*[ -/]*[@-~]/g;
  const visibleInventory = (frame) => {
    const plain = frame.replace(ansi, '');
    const lines = plain.split(/\r?\n/);
    const tableHeader = lines.find((line) => line.includes('RESOURCE') && line.includes('STATUS'));
    const listDivider = tableHeader?.indexOf('│', tableHeader.indexOf('STATUS')) ?? -1;
    const listText = (line) => (listDivider < 0 ? line : line.slice(0, listDivider));
    const rowLines = lines
      .map(listText)
      .filter((line) => ['short-detail', 'long-detail', 'third', 'fourth', 'fifth'].some((id) => line.includes(id)));
    const heading = lines.findIndex((line) => line.includes('INSTALLED RESOURCES'));
    const detailsHeading = lines.findIndex((line) => line.includes('DETAILS'));
    return {
      ids: rowLines.map((line) =>
        ['short-detail', 'long-detail', 'third', 'fourth', 'fifth'].find((id) => line.includes(id)),
      ),
      height: lines.length,
      heading,
      detailsHeading,
      tableHeader,
      shortcuts: separatedPanelFrame(plain, 'SHORTCUTS'),
      plain,
    };
  };
  const shortFrame = await captureDashboardFrame(resources, {}, [], dimensions);
  const longFrame = await captureDashboardFrame(resources, {}, ['\x1b[B'], dimensions);
  const shortViewport = visibleInventory(shortFrame);
  const longViewport = visibleInventory(longFrame);
  assert.deepEqual(
    longViewport.ids,
    shortViewport.ids,
    'changing selected details must not move or resize the list rows',
  );
  assert.deepEqual(shortViewport.ids, ['short-detail', 'long-detail', 'third', 'fourth', 'fifth']);
  for (const viewport of [shortViewport, longViewport]) {
    assert.equal(viewport.height, dimensions.rows);
    assert.equal(
      viewport.heading,
      viewport.detailsHeading,
      'list and details headings share the same joined workspace row',
    );
    assert.ok(viewport.tableHeader.includes('RESOURCE') && viewport.tableHeader.includes('STATUS'));
    assert.equal(viewport.shortcuts.bottomIndex, dimensions.rows - 1, 'the shortcut panel stays bottom-anchored');
    assert.ok(viewport.shortcuts.body.some((line) => line.includes('Q quit')));
  }

  const extremeDetails = resources.map((resource) =>
    resource.id === 'long-detail'
      ? { ...resource, description: 'Long description for the selected resource. '.repeat(25) }
      : resource,
  );
  const extremeFrame = await captureDashboardFrame(extremeDetails, {}, ['\x1b[B'], dimensions);
  assert.deepEqual(
    visibleInventory(extremeFrame).ids,
    shortViewport.ids,
    'very long selected details must leave row count and selection geometry unchanged',
  );
});

test('InventoryScreen renders supported shortcuts in the spacious details column', async () => {
  const { PassThrough } = require('node:stream');
  const { runDashboard } = await import('../dashboard.mts');
  const input = new PassThrough();
  input.isTTY = true;
  input.setRawMode = () => {};
  input.ref = () => {};
  input.unref = () => {};
  const output = new PassThrough();
  output.isTTY = true;
  output.columns = 120;
  output.rows = 56;
  let rendered = '';
  output.on('data', (chunk) => {
    rendered += chunk.toString();
  });
  const resource = {
    catalog: 'engineering',
    kind: 'skill',
    id: 'long-update',
    scope: 'project',
    status: 'attention',
    issues: [
      {
        code: 'UPDATE_AVAILABLE',
        paths: ['.agents/skills/engineering/a-resource-with-a-deliberately-long-name/SKILL.md'],
      },
    ],
  };
  const done = runDashboard([resource], input, output, [], {
    catalogResources: [{ catalog: 'engineering', kind: 'skill', id: 'available' }],
    execute: async () => ({ success: true }),
  });
  await waitForOutput(
    output,
    () => rendered,
    (text) => text.includes('I Catalog') && text.includes('\u001b[?2026l'),
    'initial shortcuts panel',
  );
  input.write('2');
  await waitForOutput(
    output,
    () => rendered,
    (text) => text.includes('U update'),
    'the Project update shortcut',
  );
  input.write('q');
  assert.equal(await done, true);
  input.destroy();
  output.destroy();

  const plain = rendered.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '');
  for (const shortcut of [
    'U update',
    'Delete uninstall',
    'I Catalog',
    'M Marketplace',
    'F filter',
    'C catalog',
    'K kind',
    'D details',
    '↑↓ navigate',
    '? guide',
    'Q quit',
  ]) {
    assert.ok(plain.includes(shortcut), `missing rendered shortcut: ${shortcut}`);
  }
  assert.ok(plain.includes('INSTALLED RESOURCES'));
  assert.ok(plain.includes('Update available:'));
});

test('Inventory omits action shortcuts that are unavailable in this inventory', async () => {
  const frame = await captureDashboardFrame([], {}, [], { columns: 120, rows: 40 });
  assert.ok(frame.includes('I Catalog'));
  assert.ok(!frame.includes('A install'));
  assert.ok(!frame.includes('U update'));
  assert.ok(!frame.includes('Delete uninstall'));
});

test('Catalog does not advertise resource action shortcuts when no candidates are visible', async () => {
  const frame = await captureDashboardFrame([], { execute: async () => assert.fail() }, ['a']);
  assert.ok(frame.includes('Back to Catalog'));
  assert.doesNotMatch(frame, /G manage catalogs|ENTER install|V revisions|P preview\/audit/);
});

test('all dashboard modes show visible shortcuts for active controls', async () => {
  const candidate = {
    catalog: 'sample',
    kind: 'skill',
    id: 'candidate',
    description: 'A catalog candidate.',
    license_status: 'MIT',
    source_repository: 'org/repo',
    source_path: 'skills/candidate',
    source_ref: '0123456789abcdef0123456789abcdef01234567',
  };
  const actions = {
    catalogResources: [candidate],
    execute: async () => assert.fail('opening options does not execute an installation'),
    userCatalogs: [{ name: 'sample', repository: 'https://github.com/org/repo' }],
    addCatalog: async () => ({ success: true }),
    removeCatalog: async () => ({ success: true }),
    updateCatalog: async () => ({ success: true }),
    refreshCatalog: async () => ({ success: true }),
    transferCatalogs: async () => ({ success: true }),
    checkCatalogFreshness: async () => [],
  };
  const compactDimensions = { columns: 80, rows: 80 };

  const inventory = await captureDashboardFrame([], actions, [], compactDimensions);
  const sectionNavigation = /Navigation: I Catalog[\s\S]*M Marketplace/;
  assert.match(inventory, sectionNavigation);
  assert.doesNotMatch(inventory, /A install|1\/2\/3 sections/);

  const catalog = await captureDashboardFrame([], actions, ['a'], compactDimensions);
  assert.ok(catalog.includes('ENTER install'));
  assert.ok(catalog.includes('C catalog'));
  assert.match(catalog, sectionNavigation);
  assert.doesNotMatch(catalog, /A install|1\/2\/3 sections/);

  const installOptions = await captureDashboardFrame([], actions, ['a', '\r'], compactDimensions);
  assert.ok(installOptions.includes('│ Standard▾'));
  assert.match(installOptions, /┌─ INSTALL OPTIONS /, 'non-table modal title bars stay unchanged');
  assert.ok(installOptions.includes('TAB MOVE'));
  assert.ok(installOptions.includes('←/→ SWITCH SCOPE'));
  assert.ok(installOptions.includes('ESC BACK'));
  assert.ok(!installOptions.includes('ENTER select'));
  assert.ok(installOptions.includes('C catalog'), 'the modal does not remove the Browse shortcut panel');

  const catalogManagement = await captureDashboardFrame([], actions, ['g'], compactDimensions);
  assert.match(catalogManagement, sectionNavigation);
  assert.doesNotMatch(catalogManagement, /ESC inventory|1\/2\/3 sections/);
  for (const shortcut of [
    'I Catalog',
    'A add',
    'P presets',
    'Delete remove',
    'E edit',
    'R refresh',
    'Shift+R refresh all',
    'Shift+I import',
    'X export',
    'D details',
  ]) {
    assert.ok(catalogManagement.includes(shortcut), `missing management shortcut: ${shortcut}`);
  }
});

test('Manage Catalog rows, actions, and shortcuts stay reachable in short and narrow terminals', async () => {
  const catalogs = Array.from({ length: 5 }, (_, index) => ({
    name: `catalog-${index}`,
    repository: `example/catalog-${index}`,
  }));
  const actions = {
    userCatalogs: catalogs,
    addCatalog: async () => ({}),
    removeCatalog: async () => ({}),
    updateCatalog: async () => ({}),
    refreshCatalog: async () => ({}),
    transferCatalogs: async () => ({}),
  };
  for (const dimensions of [
    { columns: 120, rows: 56 },
    { columns: 160, rows: 40 },
    { columns: 47, rows: 60 },
  ]) {
    const frame = await captureDashboardFrame([], actions, ['g'], dimensions);
    const plain = frame.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '');
    const lines = plain.split(/\r?\n/);
    assert.equal(lines.length, dimensions.rows, `Catalogs stays within ${dimensions.columns}×${dimensions.rows}`);
    assert.ok(plain.includes('CONNECTED CATALOGS 5'));
    assert.ok(plain.indexOf('PROJECT') < plain.indexOf('Add catalog'));
    assert.ok(plain.indexOf('Add catalog') < plain.indexOf('CONNECTED CATALOGS'));
    for (const label of ['PROJECT', 'USER', 'UPDATES']) {
      assert.ok(
        plain.includes(label),
        `Manage Catalog keeps ${label} summary visible at ${dimensions.columns}×${dimensions.rows}`,
      );
    }
    assert.ok(plain.includes('catalog-0'));
    assert.ok(
      plain.includes('example/catalog-0') || plain.includes('PgUp/PgDn'),
      'the repository remains visible or reachable through Details paging',
    );
    assert.ok(
      plain.includes('FRESHNESS') || plain.includes('PgUp/PgDn'),
      `freshness remains visible or reachable through Details paging at ${dimensions.columns} columns:\n${plain}`,
    );
    assert.ok(['Edit', 'Refresh', 'Refresh all', 'Remove'].every((label) => plain.includes(label)));
    for (const shortcut of [
      'A add',
      'P presets',
      'Delete remove',
      'E edit',
      'R refresh',
      'Shift+R refresh all',
      'Shift+I import',
      'X export',
      'D details',
      'I Catalog',
      'M Marketplace',
      'Q quit',
    ]) {
      assert.ok(plain.includes(shortcut), `missing Catalogs shortcut at ${dimensions.columns}: ${shortcut}`);
    }
    assert.ok(
      lines.every((line) => line.length <= dimensions.columns),
      `Catalogs content should not wrap beyond ${dimensions.columns} columns`,
    );
  }
});

test('Catalog refresh keeps the existing shortcut layout in standard and short terminals', async () => {
  for (const [columns, rows, key, target] of [
    [80, 44, 'r', 'alpha'],
    [47, 18, 'R', 'all catalogs'],
  ]) {
    const loading = Promise.withResolvers();
    const dashboard = await startInteractiveDashboard(
      [],
      {
        userCatalogs: [{ name: 'alpha', repository: 'example/alpha' }],
        refreshCatalog: () => loading.promise,
      },
      { columns, rows },
    );
    try {
      await dashboard.wait(
        (frame) => frame.includes('Refresh') || frame.includes('Hide unmanaged'),
        'Inventory is ready',
      );
      clickMouseTarget(dashboard, (target) => target.type === 'section' && target.section === 'inventory');
      await dashboard.wait((frame) => frame.includes('Manage Catalog'), 'Catalog actions are ready');
      clickMouseTarget(dashboard, (target) => target.type === 'action' && target.action === 'manage-catalogs');
      const before = await dashboard.wait(
        (frame) => frame.includes('CONNECTED CATALOGS'),
        `Manage Catalogs is open at ${columns}×${rows}`,
      );
      dashboard.input.write(key);
      const pending = await dashboard.wait(
        (frame) => frame.includes(`Refreshing ${target}...`),
        `refresh loading dialog at ${columns}×${rows}`,
      );
      assert.match(pending, /Catalog 0[\s\S]*┌─ LOADING [\s\S]*Refreshing [^\n]+[\s\S]*└─+┘/);
      const shortcutRow = (frame) => frame.split(/\r?\n/).findIndex((line) => line.includes('SHORTCUTS'));
      assert.equal(shortcutRow(pending), shortcutRow(before), 'refresh does not relayout the shortcut panel');
      if (columns === 80) assert.match(pending, /SHORTCUTS[\s\S]*Shift\+R refresh all[\s\S]*Q quit/);
      loading.resolve({ refreshed: [{ name: 'alpha', count: 1 }] });
      await dashboard.wait(
        (frame) => frame.includes('REFRESH CATALOG') && frame.includes('indexed.'),
        'the loading dialog is replaced by the refresh result',
      );
    } finally {
      loading.resolve({});
      await dashboard.stop();
    }
  }
});

test('catalog refresh updates the terminal inventory count without a second manual refresh', async () => {
  const skill = { id: 'demo', kind: 'skill', catalog: 'Fixture', scope: 'project', status: 'current' };
  let snapshot = [skill];
  const dashboard = await startInteractiveDashboard(snapshot, {
    userCatalogs: [{ name: 'Fixture', repository: 'example/fixture' }],
    refreshCatalog: async () => {
      snapshot = [{ ...skill, status: 'attention', issues: [{ code: 'UPDATE_AVAILABLE' }] }];
      return { refreshed: [{ name: 'Fixture', count: 1 }] };
    },
    refreshInventory: async () => ({ resources: snapshot, errors: [] }),
    updateSkills: async () => assert.fail('refresh must not install updates'),
  });
  try {
    assert.ok(dashboard.frame().includes('Update all (0)'));
    dashboard.input.write('g');
    await dashboard.wait((frame) => frame.includes('CONNECTED CATALOGS'), 'catalog management');
    dashboard.input.write('r');
    await dashboard.wait((frame) => frame.includes('Refreshed Fixture'), 'catalog refresh result');
    dashboard.input.write('\r');
    await dashboard.wait((frame) => !frame.includes('REFRESH CATALOG'), 'closed refresh result');
    dashboard.input.write('i');
    await dashboard.wait((frame) => frame.includes('Update all (1)'), 'updated inventory count');
  } finally {
    await dashboard.stop();
  }
});

test('Manage Catalog mouse selection scopes row actions and blocks background clicks behind modals', async (t) => {
  const activeDashboards = new Set();
  const stopDashboard = async (dashboard) => {
    await dashboard.stop();
    activeDashboards.delete(dashboard);
  };
  t.after(async () => {
    await Promise.all(Array.from(activeDashboards, (dashboard) => dashboard.stop()));
  });
  const catalogs = [
    { name: 'alpha', repository: 'example/alpha' },
    { name: 'beta', repository: 'example/beta' },
  ];
  const refreshRequests = [];
  const addedCatalogs = [];
  const removedCatalogs = [];
  const transfers = [];
  let failRefresh = false;
  const actions = {
    userCatalogs: catalogs,
    addCatalog: async ({ name }) => {
      addedCatalogs.push(name);
      return { catalog: name, count: 1 };
    },
    updateCatalog: async () => ({}),
    refreshCatalog: async (name) => {
      refreshRequests.push(name);
      if (failRefresh) return { failures: [{ name, message: 'Repository unavailable.' }] };
      const refreshed = name ? catalogs.filter((catalog) => catalog.name === name) : catalogs;
      return { refreshed: refreshed.map((catalog) => ({ name: catalog.name, count: 1 })) };
    },
    removeCatalog: async (name) => {
      removedCatalogs.push(name);
      return { removed: name };
    },
    transferCatalogs: async (action, content) => {
      transfers.push([action, content && JSON.parse(content).sources.map(({ name }) => name)]);
      return {};
    },
    checkCatalogFreshness: async () => [],
  };
  for (const { columns, rows, selectBeta, hideDetails, label } of [
    { columns: 160, rows: 44, selectBeta: true, hideDetails: false, label: 'desktop' },
    { columns: 80, rows: 40, selectBeta: true, hideDetails: false, label: 'compact' },
    {
      columns: 80,
      rows: 40,
      selectBeta: false,
      hideDetails: true,
      label: 'compact without details',
    },
  ]) {
    const dashboard = await startInteractiveDashboard([], actions, { columns, rows });
    activeDashboards.add(dashboard);
    const waitForTarget = async (matches) => {
      for (let attempt = 0; attempt < 10; attempt += 1) {
        if (dashboard.mouse.getRegions().some(({ target }) => matches(target))) return;
        await new Promise((resolve) => setImmediate(resolve));
      }
      assert.fail(`the rendered Catalogs control did not register its mouse region at ${columns} columns`);
    };
    const clickModalButton = async (action, text, rowOffset = 0) => {
      const match = (target) => target.type === 'catalog-modal-button' && target.action === action;
      await waitForTarget(match);
      clickRenderedButtonRow(dashboard, match, `│ ${text} │`, rowOffset);
    };
    const clickModalOption = async (index, text) => {
      const match = (target) => target.type === 'catalog-modal-option' && target.index === index;
      await waitForTarget(match);
      clickRenderedTarget(dashboard, match, text);
    };
    const assertActionCell = (click, action) => {
      assert.ok(
        click.overlappingRegions.some(({ target }) => target.type === 'action' && target.action === action),
        `${action} must own its rendered cell at ${columns} columns`,
      );
      assert.ok(
        !click.overlappingRegions.some(({ target }) => target.type === 'row'),
        `${action} cell must not overlap a card row at ${columns} columns: ${JSON.stringify(click.overlappingRegions)}`,
      );
    };
    try {
      clickRenderedTarget(
        dashboard,
        (target) => target.type === 'section' && target.section === 'inventory',
        'Catalog 0',
      );
      await dashboard.wait((frame) => frame.includes('Manage Catalog'), 'Catalog actions are ready');
      clickRenderedTarget(
        dashboard,
        (target) => target.type === 'action' && target.action === 'manage-catalogs',
        'Manage Catalog',
      );
      await dashboard.wait((frame) => frame.includes('CONNECTED CATALOGS 2'), `Catalog administration ${label}`);
      if (hideDetails) {
        dashboard.input.write('d');
        await dashboard.wait((frame) => !frame.includes('DETAILS'), 'selected Details pane hidden');
      }
      const selectedCatalog = selectBeta ? 'beta' : 'alpha';
      if (selectBeta && columns < 94) {
        dashboard.input.write('\x1b[B');
        await dashboard.wait((frame) => frame.includes('beta'), 'keyboard-selected catalog is brought into view');
      }
      const alphaCell =
        selectBeta && dashboard.frame().includes('alpha') ? renderedTextCell(dashboard.frame(), 'alpha') : undefined;
      if (selectBeta) {
        const rowClick = clickRenderedTarget(
          dashboard,
          (target) => target.type === 'row' && target.screen === 'catalogs' && target.index === 1,
          'beta',
        );
        assert.ok(rowClick.overlappingRegions.some(({ target }) => target.type === 'row' && target.index === 1));
        assert.ok(
          rowClick.overlappingRegions.every(({ target }) => target.type === 'row'),
          'a non-action catalog cell remains a row-selection target',
        );
      }
      await waitForTarget((target) => target.type === 'action' && target.action === 'edit-catalog');

      for (const rowOffset of [-1, 0, 1]) {
        const editClick = clickRenderedButtonRow(
          dashboard,
          (target) => target.type === 'action' && target.action === 'edit-catalog',
          'Edit',
          rowOffset,
        );
        assertActionCell(editClick, 'edit-catalog');
        await dashboard.wait(
          (frame) => frame.includes('EDIT CATALOG') && frame.includes(selectedCatalog),
          `Edit button row ${rowOffset} belongs to ${selectedCatalog} at ${label}`,
        );
        if (rowOffset === -1 && alphaCell) {
          clickAt(dashboard.input, alphaCell);
          await dashboard.wait(
            (frame) => frame.includes('EDIT CATALOG') && frame.includes('beta'),
            'background card click is gated by the modal',
          );
        }
        await clickModalButton('dismiss', 'CANCEL', rowOffset);
        await dashboard.wait(
          (frame) => !frame.includes('EDIT CATALOG') && frame.includes('CONNECTED CATALOGS 2'),
          'Edit modal closes without changing the selected catalog',
        );
        await waitForTarget((target) => target.type === 'action' && target.action === 'edit-catalog');
      }

      for (const rowOffset of [-1, 0, 1]) {
        const refreshClick = clickRenderedButtonRow(
          dashboard,
          (target) => target.type === 'action' && target.action === 'refresh-catalog',
          '│ Refresh │',
          rowOffset,
        );
        assertActionCell(refreshClick, 'refresh-catalog');
        await dashboard.wait(
          (frame) => frame.includes(`Refreshed ${selectedCatalog} · 1 resource indexed`),
          `Refresh button row ${rowOffset} refreshes ${selectedCatalog} directly at ${label}`,
        );
        assert.equal(refreshRequests.shift(), selectedCatalog);
        assert.deepEqual(refreshRequests, []);
        await clickModalButton('dismiss', 'CLOSE', rowOffset);
        await dashboard.wait(
          (frame) => frame.includes('CONNECTED CATALOGS 2') && !frame.includes('REFRESH CATALOG'),
          'Refresh result closes',
        );
        await waitForTarget((target) => target.type === 'action' && target.action === 'refresh-catalog');
      }

      const refreshAll = (target) => target.type === 'action' && target.action === 'refresh-all-catalogs';
      await waitForTarget(refreshAll);
      const refreshAllClick = clickRenderedButtonRow(dashboard, refreshAll, '│ Refresh all │', 0);
      assertActionCell(refreshAllClick, 'refresh-all-catalogs');
      await dashboard.wait(
        (frame) => frame.includes('Refreshed 2 catalogs · 2 resources indexed'),
        `Toolbar Refresh all refreshes both catalogs directly at ${label}`,
      );
      assert.deepEqual(refreshRequests.splice(0), [undefined]);
      await clickModalButton('dismiss', 'CLOSE');
      await dashboard.wait(
        (frame) => frame.includes('CONNECTED CATALOGS 2') && !frame.includes('REFRESH CATALOG'),
        'Refresh all result closes',
      );
      await waitForTarget((target) => target.type === 'action' && target.action === 'remove-catalog');

      for (const rowOffset of [-1, 0, 1]) {
        const removeClick = clickRenderedButtonRow(
          dashboard,
          (target) => target.type === 'action' && target.action === 'remove-catalog',
          'Remove',
          rowOffset,
        );
        assertActionCell(removeClick, 'remove-catalog');
        await dashboard.wait((frame) => frame.includes('REMOVE CATALOG'), `Remove button row ${rowOffset} action`);
        await clickModalButton('dismiss', 'CANCEL', rowOffset);
        await dashboard.wait((frame) => !frame.includes('REMOVE CATALOG'), 'Remove selection closes safely');
        await waitForTarget((target) => target.type === 'action' && target.action === 'remove-catalog');
      }

      if (label === 'desktop') {
        failRefresh = true;
        dashboard.input.write('r');
        await dashboard.wait((frame) => frame.includes('│ SHOW DETAILS │'), 'failed refresh has a Details button');
        await clickModalButton('details', 'SHOW DETAILS');
        await dashboard.wait((frame) => frame.includes('beta: Repository unavailable.'), 'source error is displayed');
        await clickModalButton('dismiss', 'BACK');
        await dashboard.wait((frame) => frame.includes('│ SHOW DETAILS │'), 'Back returns to the refresh result');
        await clickModalButton('dismiss', 'CLOSE');
        await dashboard.wait((frame) => !frame.includes('REFRESH CATALOG'), 'failed result closes');
        assert.deepEqual(refreshRequests.splice(0), ['beta']);
        failRefresh = false;

        dashboard.input.write('\u001b[3~');
        await dashboard.wait((frame) => frame.includes('Choose a user catalog to remove'), 'catalog removal picker');
        await clickModalOption(0, 'alpha (example/alpha)');
        await dashboard.wait((frame) => frame.includes('› alpha (example/alpha)'), 'clicked catalog becomes selected');
        await clickModalButton('accept', 'CONTINUE');
        await dashboard.wait((frame) => frame.includes('Remove catalog alpha?'), 'confirm the clicked catalog');
        await clickModalButton('dismiss', 'BACK');
        await dashboard.wait((frame) => frame.includes('Choose a user catalog to remove'), 'back to removal picker');
        assert.deepEqual(removedCatalogs, []);
        await clickModalButton('accept', 'CONTINUE');
        await dashboard.wait((frame) => frame.includes('Remove catalog alpha?'), 'return to removal confirmation');
        await clickModalButton('accept', 'REMOVE');
        await dashboard.wait((frame) => frame.includes('│ CLOSE │'), 'removal result');
        assert.deepEqual(removedCatalogs, ['alpha']);
        await clickModalButton('dismiss', 'CLOSE');
        await dashboard.wait((frame) => !frame.includes('REMOVE CATALOG'), 'removal result closes');

        dashboard.input.write('p');
        await dashboard.wait((frame) => frame.includes('Matt Pocock'), 'preset choices');
        await clickModalOption(1, 'Matt Pocock');
        await dashboard.wait((frame) => frame.includes('› Matt Pocock'), 'clicked preset becomes selected');
        await clickModalButton('accept', 'ADD');
        await dashboard.wait((frame) => frame.includes('Catalog added: matt-pocock'), 'preset added by mouse');
        assert.deepEqual(addedCatalogs, ['matt-pocock']);
        await clickModalButton('dismiss', 'CLOSE');
        await dashboard.wait((frame) => !frame.includes('ADD CATALOG'), 'preset result closes');

        dashboard.input.write('x');
        await dashboard.wait((frame) => frame.includes('│ COPY │'), 'export starts with a Copy button');
        await clickModalButton('accept', 'COPY');
        await dashboard.wait((frame) => frame.includes('Configuration copied to clipboard.'), 'export result');
        await clickModalButton('dismiss', 'CLOSE');
        await dashboard.wait((frame) => !frame.includes('EXPORT CATALOGS'), 'export result closes');

        dashboard.input.write('I');
        await dashboard.wait((frame) => frame.includes('│ REVIEW │'), 'import paste step');
        const sources = ['One', 'Two'].map((name) => ({ name, repository: `https://github.com/demo/${name}` }));
        dashboard.input.write(JSON.stringify({ catalog_version: 1, sources }));
        await dashboard.wait((frame) => frame.includes('"name":"One"'), 'import JSON is in the editor');
        await clickModalButton('transfer', 'REVIEW');
        await dashboard.wait((frame) => frame.includes('[x] Two'), 'both new catalogs are selected');
        await clickModalOption(1, '[x] Two');
        await dashboard.wait((frame) => frame.includes('[ ] Two'), 'second catalog unchecked by mouse');
        await clickModalButton('transfer', 'IMPORT');
        await dashboard.wait((frame) => frame.includes('│ CLOSE │'), 'import result closes with a button');
        assert.deepEqual(transfers, [
          ['export', ''],
          ['import', ['One']],
        ]);
        await clickModalButton('dismiss', 'CLOSE');
        await dashboard.wait((frame) => !frame.includes('IMPORT CATALOGS'), 'import result closes');
      }
    } finally {
      await stopDashboard(dashboard);
    }
  }

  const longCatalogs = Array.from({ length: 20 }, (_, index) => ({
    name: `catalog-${String(index).padStart(2, '0')}`,
    repository: `example/catalog-${index}`,
  }));
  const longDashboard = await startInteractiveDashboard(
    [],
    { ...actions, userCatalogs: longCatalogs },
    { columns: 160, rows: 44 },
  );
  activeDashboards.add(longDashboard);
  try {
    clickRenderedTarget(
      longDashboard,
      (target) => target.type === 'section' && target.section === 'inventory',
      'Catalog 0',
    );
    await longDashboard.wait((frame) => frame.includes('Manage Catalog'), 'Catalog actions for the long list');
    clickRenderedTarget(
      longDashboard,
      (target) => target.type === 'action' && target.action === 'manage-catalogs',
      'Manage Catalog',
    );
    await longDashboard.wait((frame) => frame.includes('CONNECTED CATALOGS 20'), 'long Manage Catalog list');
    const regions = longDashboard.mouse.getRegions();
    const editRegion = regions.find(({ target }) => target.type === 'action' && target.action === 'edit-catalog');
    assert.ok(editRegion, 'selected catalog actions register their mouse region');
    const alignedRow = regions.find(
      ({ target, top }) => target.type === 'row' && target.screen === 'catalogs' && top === editRegion.top,
    );
    assert.ok(alignedRow, 'a visible table row retains its hitbox when vertically aligned with a detail action');
    const alignedCatalog = longCatalogs[alignedRow.target.index];
    const click = clickRenderedTarget(
      longDashboard,
      (target) => target.type === 'row' && target.screen === 'catalogs' && target.index === alignedRow.target.index,
      alignedCatalog.name,
    );
    assert.ok(
      click.overlappingRegions.some(({ target }) => target.type === 'row' && target.index === alignedRow.target.index),
      'the aligned table cell remains clickable without overlapping the right-pane action',
    );
    await longDashboard.wait(
      (frame) => detailBodyText(frame).startsWith(`catalog${alignedCatalog.name}`),
      'the aligned row becomes the selected catalog',
    );
  } finally {
    await stopDashboard(longDashboard);
  }

  const emptyDashboard = await startInteractiveDashboard(
    [],
    {
      addCatalog: async () => ({}),
      refreshCatalog: actions.refreshCatalog,
    },
    { columns: 80, rows: 40 },
  );
  activeDashboards.add(emptyDashboard);
  try {
    clickRenderedTarget(
      emptyDashboard,
      (target) => target.type === 'section' && target.section === 'inventory',
      'Catalog 0',
    );
    await emptyDashboard.wait((frame) => frame.includes('Manage Catalog'), 'Catalog actions are ready');
    clickRenderedTarget(
      emptyDashboard,
      (target) => target.type === 'action' && target.action === 'manage-catalogs',
      'Manage Catalog',
    );
    await emptyDashboard.wait((frame) => frame.includes('Connect a source'), 'empty Catalogs state');
    await new Promise((resolve) => setImmediate(resolve));
    assert.doesNotMatch(emptyDashboard.frame(), /Refresh all|Shift\+R/);
    clickRenderedTarget(
      emptyDashboard,
      (target) => target.type === 'action' && target.action === 'add-catalog',
      'Add catalog',
    );
    await emptyDashboard.wait(
      (frame) => frame.includes('ADD CATALOG') && frame.includes('Catalog name'),
      'Add action remains available for an empty catalog collection',
    );
  } finally {
    await stopDashboard(emptyDashboard);
  }
});
