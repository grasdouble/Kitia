import assert from 'node:assert/strict';
import test from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { createChoiceList } from '../src/choices/index.js';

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
      filter: 'deploy',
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
