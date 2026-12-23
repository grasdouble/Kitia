import { createSourceInspectionPanel } from '@grasdouble/kitia-react-ui/source-inspection';
import { Box, Text, useInput, useWindowSize } from 'ink';
import { Children, cloneElement, createElement, useRef, useState } from 'react';

import { Panel, SectionTitle } from '../dashboard/chrome.js';
import { usePointer } from '../dashboard/pointer.js';
import { Text as SafeText, safeText } from '../dashboard/primitives.js';
import { DASHBOARD_THEME } from '../dashboard/theme.js';

function roleForPane(pane) {
  return pane === 'tree' ? 'source-files' : pane === 'history' ? 'revisions' : undefined;
}
const INSPECTION_PANE_BY_KEY = { s: 'source', a: 'audit', t: 'tree' };

function editSearch(input, key, setFileSearch, setEditing) {
  if (key.escape || key.return) return setEditing(false);
  setFileSearch((current) => (key.backspace ? current.slice(0, -1) : current + input));
}

function inspectionPanes(props) {
  const panes = ['tree', 'audit', 'source'];
  if (props.revisions?.length && !props.scope) panes.push('history');
  return panes;
}

function changeInspectionPane(input, key, props, pane, setPane, setEditing) {
  if (key.tab) {
    const panes = inspectionPanes(props);
    setPane(panes[(panes.indexOf(pane) + 1) % panes.length]);
    return true;
  }
  if (input === '/') {
    setPane('tree');
    setEditing(true);
    return true;
  }
  const targetPane = INSPECTION_PANE_BY_KEY[input];
  if (targetPane) {
    setPane(targetPane);
    return true;
  }
  if (input === 'v') {
    setPane(pane === 'tree' ? 'source' : 'tree');
    return true;
  }
  return false;
}

function navigateSourcePage(key, sourcePage, setSourcePage) {
  if (key.leftArrow || key.pageUp) {
    setSourcePage(Math.max(0, sourcePage - 1));
    return true;
  }
  if (key.rightArrow || key.pageDown) {
    setSourcePage(sourcePage + 1);
    return true;
  }
  return false;
}

function inspectionOptionIndex(activeIndex, down) {
  return activeIndex + (down ? 1 : -1);
}

function inspectionOptions(rows, pane) {
  const role = roleForPane(pane);
  return role ? (rows.current[role] ?? []) : [];
}

function selectNumberedInspectionOption(input, options) {
  const index = Number(input) - 1;
  if (Number.isInteger(index) && index >= 0) options[index]?.props.onSelect();
}

function navigateInspectionOptions(input, key, rows, pane, activeIndex, setActiveIndex) {
  const options = inspectionOptions(rows, pane);
  if (key.upArrow || key.downArrow) {
    if (!options.length) return true;
    setActiveIndex(Math.min(options.length - 1, Math.max(0, inspectionOptionIndex(activeIndex, key.downArrow))));
    return true;
  }
  if (key.return && options[activeIndex]) {
    options[activeIndex].props.onSelect();
    return true;
  }
  selectNumberedInspectionOption(input, options);
  return false;
}

function inspectionInput(
  input,
  key,
  props,
  rows,
  editing,
  setFileSearch,
  setEditing,
  pane,
  setPane,
  activeIndex,
  setActiveIndex,
  sourcePage,
  setSourcePage,
) {
  if (editing) return editSearch(input, key, setFileSearch, setEditing);
  if (key.escape || input === 'b') return props.onBack();
  if (changeInspectionPane(input, key, props, pane, setPane, setEditing)) return;
  if (navigateSourcePage(key, sourcePage, setSourcePage)) return;
  navigateInspectionOptions(input, key, rows, pane, activeIndex, setActiveIndex);
}

function PanelTitle({ children, focused }) {
  return createElement(SectionTitle, null, `${focused ? '› ' : ''}${children}`);
}

function FileTree({ children, focused, local }) {
  return createElement(
    Panel,
    { tone: focused ? 'primary' : 'panel', flexGrow: 1, flexShrink: 1 },
    createElement(PanelTitle, { focused }, local ? 'SOURCE TREE · local installations/' : 'SOURCE TREE'),
    children,
  );
}

function AuditReport({ children, focused }) {
  return createElement(
    Panel,
    { tone: focused ? 'primary' : 'panel', flexShrink: 1 },
    createElement(PanelTitle, { focused }, 'AUDIT REPORT'),
    children,
  );
}

function SourceFile({ path, contents, page, pageCount, focused, sideBySide }) {
  return createElement(
    Panel,
    { tone: focused ? 'primary' : 'panel', flexGrow: 1, flexBasis: sideBySide ? 0 : 'auto', flexShrink: 1 },
    createElement(PanelTitle, { focused }, `SOURCE · PAGE ${page}/${pageCount}`),
    createElement(SafeText, null, `FILE ${path}\n${'─'.repeat(48)}\n${contents}`),
  );
}

function inspectionOptionPrefix(kind, expanded) {
  if (kind === 'revision') return '[REV] ';
  if (kind === 'directory') return expanded ? '[DIR] ' : '[+] ';
  if (kind === 'file') return '[FILE] ';
  return '';
}

function InspectionOption({ label, onSelect, selected, focused, kind, expanded }) {
  const hit = usePointer(true, onSelect);
  const active = selected || focused;
  const prefix = inspectionOptionPrefix(kind, expanded);
  return createElement(
    Box,
    { ref: hit, alignSelf: 'flex-start' },
    createElement(
      Text,
      { color: active ? DASHBOARD_THEME.semantic.selected : undefined, bold: kind === 'revision' && active },
      `${active ? '› ' : '  '}${prefix}${safeText(label)}`,
    ),
  );
}

function InspectionLayout({ tree, audit, source, history, focusedPane, local }) {
  const columns = useWindowSize().columns;
  if (columns >= 100) {
    return createElement(
      Box,
      { flexDirection: 'row', gap: 1, flexGrow: 1 },
      createElement(
        Box,
        { flexDirection: 'column', width: '36%', flexShrink: 1 },
        createElement(FileTree, { focused: focusedPane === 'tree', local }, tree),
        createElement(AuditReport, { focused: focusedPane === 'audit' }, audit),
        history,
      ),
      createElement(SourceFile, { ...source.props, focused: focusedPane === 'source', sideBySide: true }),
    );
  }
  if (focusedPane === 'tree') return createElement(FileTree, { focused: true, local }, tree);
  if (focusedPane === 'audit') return createElement(AuditReport, { focused: true }, audit);
  if (focusedPane === 'history') return history;
  return createElement(SourceFile, { ...source.props, focused: true });
}

function ShortcutFooter() {
  return createElement(
    Panel,
    { tone: 'primary', marginTop: 1 },
    createElement(SectionTitle, null, 'SHORTCUTS'),
    createElement(SafeText, null, 'Display  S source · A audit · T tree · V tree/source'),
    createElement(
      SafeText,
      null,
      'Navigation  / find file · ↑/↓ move · ENTER open file · TAB panel · ←/→ PGUP/PGDN page · ESC close',
    ),
  );
}

function InspectionScreen(props) {
  const rows = useRef({});
  const [fileSearch, setFileSearch] = useState(props.fileSearch ?? '');
  const [editing, setEditing] = useState(false);
  const [selectedFile, setSelectedFile] = useState(props.selectedFile);
  const [pane, setPane] = useState(props.revisions?.length && !props.scope ? 'history' : 'source');
  const [activeIndex, setActiveIndex] = useState(0);
  const [sourcePage, setSourcePage] = useState(0);
  const { rows: terminalRows } = useWindowSize();
  const sourcePageSize = Math.max(1, terminalRows - 18);
  useInput((input, key) =>
    inspectionInput(
      input,
      key,
      props,
      rows,
      editing,
      setFileSearch,
      setEditing,
      pane,
      setPane,
      activeIndex,
      setActiveIndex,
      sourcePage,
      setSourcePage,
    ),
  );
  const Panel = createSourceInspectionPanel({
    Section: ({ children }) => createElement(Box, { flexDirection: 'column', flexGrow: 1 }, children),
    Heading: PanelTitle,
    Text: SafeText,
    Search: ({ label, value }) =>
      createElement(Text, null, `${label}: ${value || '(empty)'}${editing ? ' (Enter to finish)' : ' (/ to edit)'}`),
    Action: InspectionOption,
    File: SourceFile,
    InspectionLayout,
    Finding: ({ code, reason, path }) =>
      createElement(SafeText, null, `Finding ${code}${path ? ` (${path})` : ''}${reason ? `: ${reason}` : ''}`),
    List: ({ children, role }) => {
      const current = Children.toArray(children);
      if (role) rows.current[role] = current;
      return createElement(
        Box,
        { flexDirection: 'column' },
        ...current.map((row, index) =>
          cloneElement(row, {
            label: `${index + 1}. ${row.props.label}`,
            focused: role === roleForPane(pane) && index === activeIndex,
          }),
        ),
      );
    },
  });
  return createElement(
    Box,
    { flexDirection: 'column', flexGrow: 1 },
    createElement(Panel, {
      ...props,
      fileSearch,
      selectedFile,
      sourcePage,
      sourcePageSize,
      focusedPane: pane,
      onFileSelect: (path) => {
        setSelectedFile(path);
        setSourcePage(0);
        props.onFileSelect?.(path);
      },
      onFileSearchChange: (value) => {
        setFileSearch(value);
        setActiveIndex(0);
      },
    }),
    createElement(ShortcutFooter),
  );
}

export function renderSourceInspection(props) {
  return createElement(InspectionScreen, props);
}
