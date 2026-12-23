import { createSourceInspectionPanel } from '@grasdouble/kitia-react-ui/source-inspection';
import { Box, Text, useInput, useWindowSize } from 'ink';
import { Children, cloneElement, createElement, useRef, useState } from 'react';

import { Panel, SectionTitle } from '../dashboard/chrome.js';
import { usePointer } from '../dashboard/pointer.js';
import { Text as SafeText, safeText } from '../dashboard/primitives.js';
import { DASHBOARD_THEME } from '../dashboard/theme.js';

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

function useSplitInspection() {
  return useWindowSize().columns >= 100;
}

function FileLayout({ children }) {
  const split = useSplitInspection();
  return createElement(Box, { flexDirection: split ? 'row' : 'column', gap: 1 }, children);
}

function FileTree({ children }) {
  const split = useSplitInspection();
  return createElement(
    Panel,
    { width: split ? '28%' : '100%' },
    createElement(SectionTitle, null, 'SOURCE TREE'),
    children,
  );
}

function SourceFile({ path, contents }) {
  const split = useSplitInspection();
  return createElement(
    Panel,
    { flexGrow: 1, flexBasis: split ? 0 : 'auto' },
    createElement(SectionTitle, null, 'SOURCE'),
    createElement(SafeText, null, `${path}\n${contents}`),
  );
}

function InspectionOption({ label, onSelect, selected, kind, expanded }) {
  const hit = usePointer(true, onSelect);
  return createElement(
    Box,
    { ref: hit, alignSelf: 'flex-start' },
    createElement(
      Text,
      { color: selected ? DASHBOARD_THEME.semantic.selected : undefined },
      `${selected ? '› ' : '  '}${actionPrefix(kind, expanded)}${safeText(label)}`,
    ),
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
    Heading: SectionTitle,
    Text: SafeText,
    Search: ({ label, value }) =>
      createElement(Text, null, `${label}: ${value || '(empty)'}${editing ? ' (Enter to finish)' : ' (F to edit)'}`),
    Action: InspectionOption,
    File: SourceFile,
    FileLayout,
    FileTree,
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
