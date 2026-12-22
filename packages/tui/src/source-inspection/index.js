import { createSourceInspectionPanel } from '@grasdouble/kitia-react-ui/source-inspection';
import { Box, Text, useInput } from 'ink';
import { Children, cloneElement, createElement, useRef, useState } from 'react';

import { usePointer } from '../dashboard/pointer.js';

function selectRow(input, rows, role) {
  const index = Number(input) - 1;
  if (Number.isInteger(index) && index >= 0) rows.current[role]?.[index]?.props.onSelect();
}

function actionPrefix(kind, expanded) {
  if (kind === 'directory') return expanded ? '[DIR] ' : '[+] ';
  return kind === 'file' ? '[FILE] ' : '';
}

function editSearch(input, key, setFileSearch, setEditing) {
  if (key.escape || key.return) return setEditing(false);
  setFileSearch((current) => (key.backspace ? current.slice(0, -1) : current + input));
}

function inspectionInput(input, key, props, rows, editing, setFileSearch, setEditing, filesFocused, setFilesFocused) {
  if (editing) return editSearch(input, key, setFileSearch, setEditing);
  if (input === 'b') return props.onBack();
  if (input === 'f') {
    setFilesFocused(true);
    return setEditing(true);
  }
  if (input === 'v') return setFilesFocused(false);
  selectRow(input, rows, filesFocused ? 'source-files' : 'revisions');
}

function InspectionOption({ label, onSelect, selected, kind, expanded }) {
  const hit = usePointer(true, onSelect);
  return createElement(
    Box,
    { ref: hit, alignSelf: 'flex-start' },
    createElement(Text, null, `${selected ? '› ' : '  '}${actionPrefix(kind, expanded)}${label}`),
  );
}

function InspectionScreen(props) {
  const rows = useRef({});
  const [fileSearch, setFileSearch] = useState(props.fileSearch ?? '');
  const [editing, setEditing] = useState(false);
  const [selectedFile, setSelectedFile] = useState(props.selectedFile);
  const [filesFocused, setFilesFocused] = useState(Boolean(props.scope || !props.revisions?.length));
  useInput((input, key) =>
    inspectionInput(input, key, props, rows, editing, setFileSearch, setEditing, filesFocused, setFilesFocused),
  );
  const Panel = createSourceInspectionPanel({
    Section: ({ children }) => createElement(Box, { flexDirection: 'column' }, children),
    Heading: ({ children }) => createElement(Text, { bold: true }, children),
    Text: ({ children }) => createElement(Text, null, children),
    Search: ({ label, value }) =>
      createElement(Text, null, `${label}: ${value || '(empty)'}${editing ? ' (Enter to finish)' : ' (F to edit)'}`),
    Action: InspectionOption,
    File: ({ path, contents }) => createElement(Text, null, `${path}\n${contents}`),
    Finding: ({ code }) => createElement(Text, null, code),
    List: ({ children, role }) => {
      const current = Children.toArray(children);
      if (role) rows.current[role] = current;
      return createElement(
        Box,
        { flexDirection: 'column' },
        ...current.map((row, index) => cloneElement(row, { label: `${index + 1}. ${row.props.label}` })),
      );
    },
  });
  return createElement(Panel, {
    ...props,
    fileSearch,
    selectedFile,
    onFileSelect: (path) => {
      setSelectedFile(path);
      props.onFileSelect?.(path);
    },
    onFileSearchChange: setFileSearch,
  });
}

export function renderSourceInspection(props) {
  return createElement(InspectionScreen, props);
}
