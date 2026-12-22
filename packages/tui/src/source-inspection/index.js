import { createSourceInspectionPanel } from '@grasdouble/kitia-react-ui/source-inspection';
import { Box, Text, useInput } from 'ink';
import { Children, cloneElement, createElement, useRef } from 'react';

function inspectionInput(input, props, rows) {
  if (input === 'b') return props.onBack();
  const index = Number(input) - 1;
  if (Number.isInteger(index) && index >= 0) rows.current[index]?.props.onSelect();
}

function InspectionScreen(props) {
  const rows = useRef([]);
  useInput((input) => inspectionInput(input, props, rows));
  const Panel = createSourceInspectionPanel({
    Section: ({ children }) => createElement(Box, { flexDirection: 'column' }, children),
    Heading: ({ children }) => createElement(Text, { bold: true }, children),
    Text: ({ children }) => createElement(Text, null, children),
    Action: ({ label, onSelect }) => createElement(Text, { onSelect }, label),
    File: ({ path, contents }) => createElement(Text, null, `${path}\n${contents}`),
    Finding: ({ code }) => createElement(Text, null, code),
    List: ({ children }) => {
      rows.current = Children.toArray(children);
      return createElement(
        Box,
        { flexDirection: 'column' },
        ...rows.current.map((row, index) => cloneElement(row, { label: `${index + 1}. ${row.props.label}` })),
      );
    },
  });
  return createElement(Panel, props);
}

export function renderSourceInspection(props) {
  return createElement(InspectionScreen, props);
}
