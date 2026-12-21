import { createChoiceList } from '@grasdouble/kitia-react-ui/choices';
import { Box, Text, useInput } from 'ink';
import { createElement } from 'react';

function editFilter(value, input, key, onChange) {
  if (key.backspace || key.delete) {
    onChange(value.slice(0, -1));
    return;
  }
  const text = input.replace(/[\r\n]/g, '');
  if (text && !key.ctrl && !key.meta) onChange(value + text);
}

function TerminalFilter({ value, onChange }) {
  useInput((input, key) => editFilter(value, input, key, onChange));
  return createElement(Text, null, `Filter: ${value}`);
}

function TerminalOption({ label, selected, onSelect }) {
  useInput((input, key) => {
    if (selected && (key.return || input === '\r' || input === '\n')) onSelect();
  });
  return createElement(Text, null, `${selected ? '>' : ' '} ${label}`);
}

const ChoiceList = createChoiceList({
  Section: ({ children }) => createElement(Box, { flexDirection: 'column' }, children),
  Heading: ({ children }) => createElement(Text, { bold: true }, children),
  Filter: TerminalFilter,
  List: ({ children }) => createElement(Box, { flexDirection: 'column' }, children),
  Option: TerminalOption,
});

export function renderChoiceList(props) {
  return createElement(ChoiceList, props);
}
