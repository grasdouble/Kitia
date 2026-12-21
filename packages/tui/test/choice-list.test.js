import assert from 'node:assert/strict';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';

import { render, renderToString } from 'ink';
import { createElement } from 'react';

import { renderChoiceList } from '../src/choices/index.js';

const props = {
  title: 'Available actions',
  filter: 'deploy',
  options: [
    { id: 'preview', label: 'Preview changes', selected: false },
    { id: 'apply', label: 'Apply changes', selected: true },
  ],
};

test('terminal choice list keeps filter and option order with a visible selection', () => {
  const output = renderToString(renderChoiceList(props));

  assert.ok(output.includes('Available actions'));
  assert.ok(output.includes('Filter: deploy'));
  assert.ok(output.indexOf('Preview changes') < output.indexOf('Apply changes'));
  assert.ok(output.includes('> Apply changes'));
});

test('mounted terminal input edits the filter and activates the selected option', async () => {
  const changes = [];
  const activations = [];
  let filter = '';
  let instance;
  const onFilterChange = (value) => {
    changes.push(value);
    filter = value;
    instance.rerender(renderChoiceList({ ...props, filter, onFilterChange, onSelect: (id) => activations.push(id) }));
  };
  const stdin = new PassThrough();
  stdin.isTTY = true;
  stdin.setRawMode = () => {};
  const stdout = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  stdout.columns = 80;
  stdout.rows = 24;
  stdout.isTTY = true;
  const stderr = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  instance = render(
    renderChoiceList({
      ...props,
      filter,
      onFilterChange,
      onSelect: (id) => activations.push(id),
    }),
    { stdin, stdout, stderr, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );

  try {
    stdin.write('deploy');
    await new Promise((resolve) => setImmediate(resolve));
    stdin.write('\x7f');
    await new Promise((resolve) => setImmediate(resolve));
    stdin.write('\r');
    await instance.waitUntilRenderFlush();
    assert.deepEqual(changes, ['deploy', 'deplo']);
    assert.deepEqual(activations, ['apply']);
  } finally {
    instance.unmount();
  }
});
