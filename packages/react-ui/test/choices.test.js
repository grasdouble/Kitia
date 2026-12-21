import assert from 'node:assert/strict';
import test from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { createChoiceList } from '../src/choices/index.js';

test('choice list text filter limits options without changing their order', () => {
  const ChoiceList = createChoiceList({
    Section: 'section',
    Heading: 'h2',
    Filter: 'input',
    List: 'ul',
    Option: ({ label }) => createElement('li', null, label),
  });
  const output = renderToStaticMarkup(
    createElement(ChoiceList, {
      title: 'Inventory',
      filter: 'alp',
      onFilterChange() {},
      options: [
        { id: 'alpha', label: 'Alpha tool', selected: false },
        { id: 'beta', label: 'Beta tool', selected: false },
        { id: 'alpine', label: 'Alpine agent', selected: false },
      ],
      onSelect() {},
    }),
  );

  assert.ok(output.includes('Alpha tool'));
  assert.ok(output.includes('Alpine agent'));
  assert.ok(!output.includes('Beta tool'));
});

test('choice list forwards filter and selection callbacks with ordered selected options', () => {
  let filterControl;
  const options = [];
  const changedFilters = [];
  const selectedIds = [];
  const ChoiceList = createChoiceList({
    Section: 'section',
    Heading: 'h2',
    Filter: (props) => {
      filterControl = props;
      return createElement('input', { value: props.value, onChange: props.onChange });
    },
    List: 'ul',
    Option: (props) => {
      options.push(props);
      return createElement('li', { 'aria-current': props.selected }, props.label);
    },
  });
  const output = renderToStaticMarkup(
    createElement(ChoiceList, {
      title: 'Available actions',
      filter: '',
      onFilterChange: (value) => changedFilters.push(value),
      options: [
        { id: 'preview', label: 'Preview changes', selected: false },
        { id: 'apply', label: 'Apply changes', selected: true },
      ],
      onSelect: (id) => selectedIds.push(id),
    }),
  );

  assert.ok(output.indexOf('Preview changes') < output.indexOf('Apply changes'));
  assert.equal(options[1].selected, true);
  filterControl.onChange('apply');
  options[1].onSelect();
  assert.deepEqual(changedFilters, ['apply']);
  assert.deepEqual(selectedIds, ['apply']);
});
