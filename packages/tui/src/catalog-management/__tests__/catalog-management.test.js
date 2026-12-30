import assert from 'node:assert/strict';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';

import { render } from 'ink';
import { createElement as h, useState } from 'react';

import { quiet } from '../../__tests__/quiet.js';
import { Frame } from '../../dashboard/primitives.js';
import { createCatalogManagementScreen } from '../index.js';

const enter = '\r';
const escape = '\x1b';
const down = '\x1b[B';
const right = '\x1b[C';
const remove = '\x1b[3~';
const save = '\x13';

const team = { name: 'Team', repository: 'https://github.com/acme/team' };
const alpha = {
  id: 'alpha',
  name: 'Alpha',
  url: 'https://github.com/acme/alpha',
  setup: 'basic',
  entries: [],
  freshness: 'outdated',
  resourceCount: 3,
  installedCount: 1,
};
const zulu = { ...alpha, id: 'zulu', name: 'Zulu', url: 'https://github.com/acme/zulu', freshness: 'current' };

function terminal() {
  const stdin = new PassThrough();
  stdin.isTTY = true;
  stdin.setRawMode = () => {};
  let frame = '';
  const stdout = new Writable({
    write(chunk, _encoding, callback) {
      const text = chunk.toString().replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/gu, '');
      if (text.includes('\n')) frame = text;
      callback();
    },
  });
  Object.assign(stdout, { columns: 140, rows: 50, isTTY: true });
  const stderr = new Writable({ write: (_chunk, _encoding, callback) => callback() });
  return { stdin, stdout, stderr, frame: () => frame };
}

// Stands in for the dashboard, which holds whether the details are shown for all its pages.
function Page({ Screen, ...props }) {
  const [showDetails, show] = useState(true);
  return h(Screen, { ...props, showDetails, toggleDetails: () => show(!showDetails) });
}

async function open(t, props, Screen = createCatalogManagementScreen()) {
  const io = terminal();
  const instance = render(h(Frame, { page: 'catalogs' }, h(Page, { Screen, ...props })), {
    ...io,
    debug: true,
    interactive: true,
    patchConsole: false,
    exitOnCtrlC: false,
  });
  const close = () => instance.unmount();
  t.after(close);
  const settle = async () => {
    await quiet();
    await instance.waitUntilRenderFlush();
  };
  const send = async (...inputs) => {
    for (const input of inputs) {
      io.stdin.write(input);
      await settle();
    }
  };
  await settle();
  // Separate reads, without the time to draw between them.
  const burst = async (inputs) => {
    for (const input of inputs) {
      io.stdin.write(input);
      // Ink reads each one on the next tick.
      for (let tick = 0; tick < 3; tick += 1) await new Promise((resolve) => process.nextTick(resolve));
      assert.equal(io.stdin.readableLength, 0, 'the input was read on its own');
    }
  };
  return { send, burst, settle, close, frame: io.frame };
}

// One key press per character, as typing does.
const typed = (text) => [...text];

test('the catalogs are listed with their status, the buttons above them and the actions in the details', async (t) => {
  const screen = await open(t, { catalogs: [alpha, zulu], onBack: () => {} });
  const frame = screen.frame();
  const inOrder = ['Search', 'Sort by', 'Back to Catalog', 'Add catalog', 'Presets', 'Refresh all', 'Import', 'Export'];
  const positions = inOrder.map((label) => frame.indexOf(label));
  assert.deepEqual(
    positions.toSorted((a, b) => a - b),
    positions,
    frame,
  );
  assert.ok(
    positions.every((position) => position >= 0),
    frame,
  );
  assert.match(frame, /CONNECTED CATALOGS 2/);
  assert.match(frame, /›  Alpha +3 +1 +OUTDATED/);
  assert.match(frame, /Zulu +3 +1 +UP TO DATE/);
  for (const text of ['DETAILS', 'catalog', 'REPOSITORY', 'https://github.com/acme/alpha'])
    assert.ok(frame.includes(text));
  for (const text of ['Edit', 'Refresh', 'Remove']) assert.ok(frame.includes(text), text);
  assert.doesNotMatch(frame, /Custom mappings|Name:|\[E edit\]/);
});

test('D hides and shows the details, and only Delete asks for a removal', async (t) => {
  const screen = await open(t, { catalogs: [alpha] });
  await screen.send('d');
  assert.doesNotMatch(screen.frame(), /REMOVE CATALOG|REPOSITORY/);
  await screen.send('d');
  assert.match(screen.frame(), /REPOSITORY/);
  await screen.send(remove);
  assert.match(screen.frame(), /REMOVE CATALOG[\s\S]*ENTER CONTINUE · ESC CANCEL[\s\S]*↑↓ SELECT/);
});

test('a removal asks twice, then says what it keeps', async (t) => {
  const calls = [];
  const removal = Promise.withResolvers();
  const screen = await open(t, {
    catalogs: [alpha],
    onRemove: (id) => {
      calls.push(id);
      return removal.promise;
    },
  });
  await screen.send(remove, enter);
  assert.match(screen.frame(), /CONFIRM CATALOG REMOVAL[\s\S]*ENTER CONFIRM · Y\/N SHORTCUTS[\s\S]*←\/→ CHOOSE/);
  assert.deepEqual(calls, []);
  await screen.send('y', 'y', enter, escape);
  assert.deepEqual(calls, ['alpha']);
  assert.match(screen.frame(), /LOADING[\s\S]*Removing catalog Alpha\.\.\./);
  removal.resolve({ catalog: 'Alpha' });
  await screen.settle();
  assert.match(screen.frame(), /Removed catalog Alpha\. Installed artifacts were not removed\./);
});

test('Enter takes the highlighted button of a removal, which is Back until an arrow moves it', async (t) => {
  const calls = [];
  const screen = await open(t, { catalogs: [alpha], onRemove: (id) => calls.push(id) });
  await screen.send(remove, enter, enter);
  assert.deepEqual(calls, []);
  assert.match(screen.frame(), /Choose a user catalog to remove/);
  await screen.send(enter, right, enter);
  assert.deepEqual(calls, ['alpha']);
});

test('the preset picker shows each repository', async (t) => {
  const calls = [];
  const screen = await open(t, { catalogs: [], onAddPreset: (id) => (calls.push(id), { resources: 2 }) });
  await screen.send('p');
  assert.match(screen.frame(), /› Anthropics · https:\/\/github\.com\/anthropics\/skills/);
  assert.match(screen.frame(), /Matt Pocock · https:\/\/github\.com\/mattpocock\/skills/);
  await screen.send(down, enter);
  assert.deepEqual(calls, ['matt-pocock']);
  assert.match(screen.frame(), /Catalog added: matt-pocock · 2 resources indexed\./);
});

test('one refresh and a refresh of all wait, then report counts, with failures behind S', async (t) => {
  const refreshing = Promise.withResolvers();
  const screen = await open(t, {
    catalogs: [alpha, zulu],
    onRefresh: () => refreshing.promise,
    onRefreshAll: () => ({
      results: [{ catalog: 'zulu', resources: 4 }],
      errors: [{ catalog: 'alpha', message: 'Repository not found' }],
    }),
  });
  await screen.send('r');
  assert.match(screen.frame(), /LOADING[\s\S]*Refreshing Alpha\.\.\./);
  refreshing.resolve({ catalog: 'alpha', resources: 3 });
  await screen.settle();
  assert.match(screen.frame(), /Refreshed Alpha · 3 resources indexed\./);
  await screen.send(enter, 'R');
  assert.match(screen.frame(), /Refreshed 1 catalog · 4 resources indexed\. Failed: 1 catalog\./);
  assert.doesNotMatch(screen.frame(), /Repository not found/);
  await screen.send('s');
  assert.match(screen.frame(), /CATALOG REFRESH ERRORS[\s\S]*Alpha: Repository not found/);
  await screen.send(escape);
  assert.match(screen.frame(), /Refreshed 1 catalog/);
  await screen.send(escape);
  assert.doesNotMatch(screen.frame(), /REFRESH CATALOG/);
});

test('a refused refresh reports the catalog and its reason behind S', async (t) => {
  const screen = await open(t, {
    catalogs: [alpha],
    onRefresh: () => Promise.reject(new Error('Repository not found')),
  });
  await screen.send('r', 's');
  assert.match(screen.frame(), /Alpha: Repository not found/);
});

test('the add wizard checks each step and waits for the index', async (t) => {
  const calls = [];
  const indexing = Promise.withResolvers();
  const screen = await open(t, {
    catalogs: [],
    onAdd: (definition) => {
      calls.push(definition);
      return indexing.promise;
    },
  });
  await screen.send('a', enter);
  assert.match(screen.frame(), /ADD CATALOG[\s\S]*Catalog name: …▏[\s\S]*ENTER CONTINUES · ESC CANCEL/);
  await screen.send(...typed('Team'), enter, ...typed('notaurl'), enter);
  assert.match(screen.frame(), /HTTPS GitHub URL: notaurl▏[\s\S]*Enter an HTTPS GitHub repository URL\./);
  // A key that edits nothing leaves the reason there.
  await screen.send('\t');
  assert.match(screen.frame(), /Enter an HTTPS GitHub repository URL\./);
  await screen.send(...Array(7).fill('\x7f'), ...typed(team.repository), enter);
  assert.match(screen.frame(), /Choose catalog setup:[\s\S]*│ BASIC │ │ CUSTOM │[\s\S]*← → CHOOSE/);
  await screen.send(right, right, enter);
  assert.match(screen.frame(), /Adding catalog Team\.\.\./);
  // Neither a second Enter nor Escape may start it again or hide it.
  await screen.send(enter, escape, enter);
  assert.deepEqual(calls, [{ name: 'Team', url: team.repository, setup: 'basic', entries: [] }]);
  indexing.resolve({ catalog: 'Team', resources: 1 });
  await screen.settle();
  assert.match(screen.frame(), /ADD CATALOG RESULT[\s\S]*Catalog added: Team · 1 resource indexed\./);
  await screen.send(enter);
  assert.doesNotMatch(screen.frame(), /ADD CATALOG/);
});

test('a custom catalog is a list of entries that are added and removed one by one', async (t) => {
  const calls = [];
  const screen = await open(t, { catalogs: [], onAdd: (definition) => (calls.push(definition), { resources: 2 }) });
  await screen.send('a', ...typed('Team'), enter, ...typed(team.repository), enter, right, enter);
  assert.match(screen.frame(), /Artifact kind:[\s\S]*│ SKILL │ │ AGENT │ │ INSTRUCTION │/);
  await screen.send(enter, enter);
  assert.match(screen.frame(), /Enter a safe repository-relative directory or Markdown file path\./);
  await screen.send(...typed('skills/'), enter);
  assert.match(screen.frame(), /Entries configured: 1[\s\S]*› skill ← skills/);
  await screen.send('a', right, enter, ...typed('agents'), enter);
  assert.match(screen.frame(), /› agent ← agents/);
  await screen.send(remove);
  assert.doesNotMatch(screen.frame(), /agent ← agents/);
  await screen.send(remove, enter);
  assert.match(screen.frame(), /Add at least one explicit entry/);
  await screen.send('a', enter, ...typed('skills'), enter, enter);
  assert.deepEqual(calls, [
    { name: 'Team', url: team.repository, setup: 'custom', entries: [{ kind: 'skill', path: 'skills' }] },
  ]);
});

test('editing a custom catalog keeps its entries and identifies it by its id', async (t) => {
  const calls = [];
  const entries = [{ kind: 'agent', path: 'agents', id: 'reviewer' }];
  const screen = await open(t, {
    catalogs: [{ ...alpha, setup: 'custom', entries }],
    onEdit: (id, changes) => (calls.push({ id, changes }), { resources: 1 }),
  });
  await screen.send('e');
  assert.match(screen.frame(), /EDIT CATALOG[\s\S]*Catalog name: Alpha▏/);
  await screen.send(enter, enter, enter);
  assert.match(screen.frame(), /› agent ← agents/);
  await screen.send(enter);
  assert.deepEqual(calls, [{ id: 'alpha', changes: { name: 'Alpha', url: alpha.url, setup: 'custom', entries } }]);
  assert.match(screen.frame(), /Catalog updated: Alpha · 1 resource indexed\./);
});

test('Escape in the import review returns to the pasted text', async (t) => {
  const screen = await open(t, { catalogs: [alpha] });
  await screen.send('I', JSON.stringify({ catalog_version: 1, sources: [team] }), save);
  assert.match(screen.frame(), /Choose which catalogs to import:[\s\S]*\[x\] Team · https:\/\/github\.com\/acme\/team/);
  await screen.send(escape);
  assert.match(screen.frame(), /Paste the JSON catalog configuration below:[\s\S]*"catalog_version":1/);
  await screen.send(escape);
  assert.doesNotMatch(screen.frame(), /IMPORT CATALOGS/);
});

test('an import leaves out what is configured and lists what it did', async (t) => {
  const calls = [];
  const existing = { name: 'Alpha', repository: alpha.url };
  const extra = { name: 'Extra', repository: 'https://github.com/acme/extra' };
  const configuration = { catalog_version: 1, sources: [existing, team, extra] };
  const screen = await open(t, {
    catalogs: [alpha],
    onImportConfiguration: (value) => {
      calls.push(value);
      return {
        added: ['Extra'],
        ignored: [{ name: 'Late', reason: 'Catalog name already exists.' }],
        refreshed: [],
        refreshFailures: [{ name: 'Extra', message: 'Repository not found' }],
      };
    },
  });
  await screen.send('I', JSON.stringify(configuration), save);
  assert.match(screen.frame(), /› \[ \] Alpha · already configured/);
  // Space leaves a configured catalog out, and takes Team out of the selection.
  await screen.send(' ', down, ' ', save);
  assert.deepEqual(calls, [{ catalog_version: 1, sources: [extra] }]);
  assert.match(screen.frame(), /Added \(1\)[\s\S]*Imported 1, ignored 1, refreshed 0, refresh failed 1\./);
  for (const line of ['Added (1): Extra', 'Late: Catalog name already exists.', 'Extra: Repository not found']) {
    assert.ok(screen.frame().includes(line), line);
  }
});

test('a pasted configuration of up to 2 MiB is reviewed, and a larger one is refused', async (t) => {
  const limit = 2 * 1024 * 1024;
  const document = JSON.stringify({ catalog_version: 1, sources: [team] });
  for (const size of [limit - 1, limit]) {
    const screen = await open(t, { catalogs: [] });
    await screen.send('I', document.padStart(size), save);
    assert.match(screen.frame(), /Choose which catalogs to import:/, String(size));
    screen.close();
  }
  const screen = await open(t, { catalogs: [] });
  await screen.send('I', document.padStart(limit + 1), save);
  assert.match(screen.frame(), /Catalog configuration must be a JSON file no larger than 2 MiB/);
  assert.doesNotMatch(screen.frame(), /Choose which catalogs to import:/);
});

test('a pasted text on one long line leaves room for the reason why it is refused', async (t) => {
  const screen = await open(t, { catalogs: [] });
  await screen.send('I', `${'🐈'.repeat(300_000)}${'x'.repeat(1_000_000)}THE END`, save);
  assert.match(screen.frame(), /│ …x+[\s\S]*THE END[\s\S]*no larger than 2 MiB/);
  assert.ok(screen.frame().split('\n').length <= 50, screen.frame().slice(0, 5000));
});

test('the parts of a paste that arrive together are all kept, in order', async (t) => {
  const calls = [];
  const screen = await open(t, { catalogs: [], onImportConfiguration: (value) => (calls.push(value), {}) });
  const sources = ['Start', 'Middle', 'End'].map((name) => ({ name, repository: `https://github.com/acme/${name}` }));
  const configuration = { catalog_version: 1, sources, note: 'x'.repeat(200_000) };
  const text = JSON.stringify(configuration, null, 2);
  await screen.send('I');
  const size = Math.ceil(text.length / 7);
  await screen.burst(Array.from({ length: 7 }, (_, index) => text.slice(index * size, (index + 1) * size)));
  await screen.settle();
  await screen.send(save, save);
  assert.deepEqual(calls, [configuration]);
});

test('keys read together all edit the pasted text, and the review reads all of it', async (t) => {
  const screen = await open(t, { catalogs: [] });
  await screen.send('I', 'START\x7fMIDDLE\x7fEND');
  assert.match(screen.frame(), /│ STARMIDDLEND /);
  await screen.send(escape, 'I', `${JSON.stringify({ catalog_version: 1, sources: [team] })}!\x7f\x1b[115;5u`);
  assert.match(screen.frame(), /Choose which catalogs to import:[\s\S]*\[x\] Team/);
});

test('a refused import stays in the review with its reason', async (t) => {
  const screen = await open(t, {
    catalogs: [],
    onImportConfiguration: () => Promise.reject(new Error('Import denied by host')),
  });
  await screen.send('I', JSON.stringify({ catalog_version: 1, sources: [team] }), save, save);
  assert.match(screen.frame(), /IMPORT CATALOGS[\s\S]*\[x\] Team[\s\S]*Import denied by host/);
});

test('an export copies the configuration and says so in one line', async (t) => {
  const copied = [];
  const configuration = { catalog_version: 1, sources: [team] };
  const screen = await open(t, {
    catalogs: [alpha],
    onExportConfiguration: () => configuration,
    onCopyConfiguration: async (text) => copied.push(text),
  });
  await screen.send('x', enter);
  assert.deepEqual(copied, [`${JSON.stringify(configuration, null, 2)}\n`]);
  assert.match(screen.frame(), /Configuration copied to clipboard\./);
  assert.doesNotMatch(screen.frame(), /catalog_version/);
  await screen.send(' ');
  assert.match(screen.frame(), /EXPORT CATALOGS/);
  await screen.send(enter);
  assert.doesNotMatch(screen.frame(), /EXPORT CATALOGS/);
});

test('an export that cannot reach the clipboard only says why', async (t) => {
  const screen = await open(t, {
    catalogs: [alpha],
    onExportConfiguration: () => ({ catalog_version: 1, sources: [team] }),
    onCopyConfiguration: () => Promise.reject(new Error('clipboard denied')),
  });
  await screen.send('x', enter);
  assert.match(screen.frame(), /EXPORT CATALOGS[\s\S]*clipboard denied/);
  assert.doesNotMatch(screen.frame(), /"repository"/);
});

test('only Delete opens the removal, not Backspace', async (t) => {
  const screen = await open(t, { catalogs: [alpha] });
  await screen.send('\x7f');
  assert.doesNotMatch(screen.frame(), /REMOVE CATALOG/);
  await screen.send(remove);
  assert.match(screen.frame(), /REMOVE CATALOG/);
});

test('a failed refresh of one catalog names it', async (t) => {
  const screen = await open(t, { catalogs: [alpha], onRefresh: () => Promise.reject(new Error('no access')) });
  await screen.send('r');
  assert.match(screen.frame(), /Catalog Alpha was not refreshed\. Failed: 1 catalog\./);
});

test('a long import shows the end of its text and eight choices', async (t) => {
  const sources = Array.from({ length: 12 }, (_value, index) => ({
    name: `Import ${index + 1}`,
    repository: `https://github.com/other/i${index + 1}`,
  }));
  const screen = await open(t, { catalogs: [alpha] });
  await screen.send('I', JSON.stringify({ catalog_version: 1, sources }, null, 2));
  assert.doesNotMatch(screen.frame(), /│ {4}"name": "Import 1",|catalog_version/);
  await screen.send(save);
  assert.match(screen.frame(), /Import 8 [\s\S]*…/);
  assert.doesNotMatch(screen.frame(), /Import 9 /);
  await screen.send(...Array(6).fill(down));
  assert.match(screen.frame(), /…[\s\S]*› \[x\] Import 7 [\s\S]*Import 11 [\s\S]*…/);
  // An empty configuration has nothing to choose.
  await screen.send(escape, escape, 'I', '{"catalog_version":1,"sources":[]}', save, down, ' ');
  assert.match(screen.frame(), /Choose which catalogs to import:/);
});

test('catalogs keep the order they were added in until another sort is chosen', async (t) => {
  const screen = await open(t, { catalogs: [zulu, alpha] });
  assert.match(screen.frame(), /Sort by[\s\S]*Default[\s\S]*Zulu +3[\s\S]*Alpha +3/);
  // Tab reaches the search, then the sort.
  await screen.send('\t', '\t', enter);
  assert.match(screen.frame(), /Name[\s\S]*Alpha +3[\s\S]*Zulu +3/);
});

test('the search shows a cursor, Escape clears it, and no match says so', async (t) => {
  const screen = await open(t, { catalogs: [alpha, zulu] });
  await screen.send('f', ...typed('zu'));
  assert.match(screen.frame(), /zu▏/);
  assert.doesNotMatch(screen.frame(), /Alpha +3/);
  await screen.send(...typed('qq'));
  assert.match(screen.frame(), /No user catalogs connected/);
  // Without a match, there are no details and no actions on a catalog.
  assert.doesNotMatch(screen.frame(), /DETAILS|E edit|Delete remove/);
  await screen.send(escape);
  assert.match(screen.frame(), /Search resources…[\s\S]*Alpha +3/);
});

test('a search selects its first match, on which R acts, and Shift-R refreshes all', async (t) => {
  const calls = [];
  const screen = await open(t, {
    catalogs: [alpha, zulu],
    onRefresh: (id) => calls.push(id),
    onRefreshAll: () => (calls.push('all'), {}),
  });
  await screen.send('f', ...typed('zulu'), enter);
  assert.match(screen.frame(), /›  Zulu/);
  await screen.send('r', enter, 'R');
  assert.deepEqual(calls, ['zulu', 'all']);
});

test('the selection, search and sort stay while other pages are visited', async (t) => {
  const Screen = createCatalogManagementScreen();
  const first = await open(t, { catalogs: [alpha, zulu] }, Screen);
  await first.send(down);
  first.close();
  const second = await open(t, { catalogs: [alpha, zulu] }, Screen);
  assert.match(second.frame(), /›  Zulu/);
});

const altEnter = '\x1b\r';
const altSpace = '\x1b ';

test('a key with Alt neither removes, adds, exports nor imports a catalog', async (t) => {
  const calls = [];
  const called = (name) => () => (calls.push(name), {});
  const screen = await open(t, {
    catalogs: [alpha],
    onRemove: called('remove'),
    onAddPreset: called('preset'),
    onExportConfiguration: called('export'),
    onCopyConfiguration: async () => {},
    onImportConfiguration: called('import'),
  });
  const ignores = async (...keys) => {
    const before = screen.frame();
    for (const key of keys) {
      await screen.send(key);
      assert.equal(screen.frame(), before, JSON.stringify(key));
    }
  };
  await screen.send(remove);
  await ignores(altEnter, altSpace);
  await screen.send(enter, right);
  await ignores('\x1by', '\x1bY', altEnter, altSpace, '\x1b\x1b[D');
  await screen.send(escape, escape, 'p');
  await ignores(altEnter, altSpace, '\x1b\x1b[B');
  await screen.send(escape, 'x');
  await ignores(altEnter, altSpace);
  await screen.send(escape, 'I', JSON.stringify({ catalog_version: 1, sources: [team] }));
  await ignores(`\x1b${save}`);
  await screen.send(save);
  await ignores(`\x1b${save}`, altEnter, altSpace);
  assert.deepEqual(calls, []);
  await screen.send(save);
  assert.deepEqual(calls, ['import']);
});

test('a key with Alt does not move the wizard on, and its text fields take the same keys as before', async (t) => {
  const calls = [];
  const screen = await open(t, { catalogs: [], onAdd: (definition) => (calls.push(definition), {}) });
  await screen.send('a', ...typed('Team'), '\x1bx');
  assert.match(screen.frame(), /Catalog name: Team▏/);
  await screen.send(altEnter);
  assert.match(screen.frame(), /Catalog name: Team▏/);
  await screen.send('s', '\x1b\x7f', enter, ...typed(team.repository), enter);
  assert.match(screen.frame(), /Choose catalog setup:/);
  await screen.send('\x1b\x1b[C', altEnter);
  assert.match(screen.frame(), /Choose catalog setup:/);
  await screen.send(enter);
  assert.deepEqual(calls, [{ name: 'Team', url: team.repository, setup: 'basic', entries: [] }]);
});

test('Enter with Alt is still a line of the pasted configuration', async (t) => {
  const screen = await open(t, { catalogs: [] });
  await screen.send('I', '{', altEnter, '}');
  assert.match(screen.frame(), /│ \{ [\s\S]*│ \} /);
});

test('R with Alt refreshes no catalog', async (t) => {
  const calls = [];
  const screen = await open(t, {
    catalogs: [alpha],
    onRefresh: (id) => (calls.push(id), {}),
    onRefreshAll: () => (calls.push('all'), {}),
  });
  await screen.send('\x1br', '\x1bR');
  assert.deepEqual(calls, []);
  await screen.send('r');
  assert.deepEqual(calls, ['alpha']);
});
