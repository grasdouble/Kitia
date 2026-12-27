import { createSourceInspectionPanel } from '@grasdouble/kitia-react-ui/source-inspection';
import { Box, Text, useInput } from 'ink';
import { Children, cloneElement, createElement, useRef, useState } from 'react';

import { Panel, SectionTitle } from '../dashboard/chrome.js';
import { useKeyboardOwner } from '../dashboard/ownership.js';
import { usePointer } from '../dashboard/pointer.js';
import { Text as SafeText, safeText } from '../dashboard/primitives.js';
import { useTerminalSize } from '../dashboard/size-gate.js';
import { DASHBOARD_THEME } from '../dashboard/theme.js';
import { wrappedIndex } from '../dashboard/workspace.js';

function roleForPane(pane) {
  return pane === 'tree' ? 'source-files' : pane === 'history' ? 'revisions' : undefined;
}
const INSPECTION_PANE_BY_KEY = { s: 'source', a: 'audit', t: 'tree' };

// Escape abandons the search, so every file comes back and focus returns where `/` was pressed.
function editSearch(input, key, search) {
  if (key.escape) return search.cancel();
  if (key.return) return search.finish();
  search.type((current) => (key.backspace ? current.slice(0, -1) : current + input));
}

// The legacy order, which Tab follows and Shift+Tab reverses, with the commits after it when they are listed.
function inspectionPanes(props) {
  const panes = ['source', 'audit', 'tree'];
  if (props.revisions?.length && !props.scope) panes.push('history');
  return panes;
}

function changeInspectionPane(input, key, props, pane, setPane, search) {
  if (key.tab) {
    const panes = inspectionPanes(props);
    setPane(panes[wrappedIndex(panes.indexOf(pane), key.shift ? -1 : 1, panes.length)]);
    return true;
  }
  if (input === '/') {
    search.start(pane);
    setPane('tree');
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
  search,
  pane,
  setPane,
  activeIndex,
  setActiveIndex,
  sourcePage,
  setSourcePage,
) {
  if (search.editing) return editSearch(input, key, search);
  if (key.escape || input === 'b') return props.onBack();
  if (changeInspectionPane(input, key, props, pane, setPane, search)) return;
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

// wrapSource wraps source lines and optionally adds a line-number gutter.
function wrapSource(content, width, numbered = false) {
  const lines = [];
  const digits = String(content.length).length;
  const gutter = numbered && width > digits + 3 ? { digits, numbers: [] } : undefined;
  const textWidth = gutter ? width - digits - 3 : width;
  for (let index = 0; index < content.length; index += 1) {
    const row = Array.from(content[index]);
    let offset = 0;
    while (offset < row.length) {
      const end = Math.min(offset + textWidth, row.length);
      const chunk = row.slice(offset, end).join('');
      lines.push(chunk);
      gutter?.numbers.push(offset === 0 ? index + 1 : undefined);
      offset = end;
    }
  }
  return { lines, gutter };
}

function SourceFile({ path, contents, page, pageCount, focused, sourcePath }) {
  const rows = contents ? contents.split('\n') : [];
  const numbered = page > 0;
  const { lines, gutter } = wrapSource(rows, 60, numbered);
  const gutterDigits = gutter ? gutter.digits : 0;
  const gutterColumn = `│ `.padStart(gutterDigits).slice(0, gutterDigits);
  const fileHeader = `FILE ${path}${sourcePath ? `  ·  ${sourcePath}` : ''}`;
  return createElement(
    Panel,
    { tone: focused ? 'primary' : 'panel', flexGrow: 1, flexBasis: 0, flexShrink: 1 },
    createElement(PanelTitle, { focused }, `SOURCE · PAGE ${page}/${pageCount}`),
    createElement(SafeText, null, fileHeader),
    createElement(SafeText, null, `─`.repeat(48)),
    lines.slice(0, 15).map((line, index) => {
      const number = gutter
        ? gutter.numbers[index] !== undefined
          ? String(gutter.numbers[index]).padStart(gutterDigits)
          : ''
        : '';
      return createElement(SafeText, { key: index }, gutter ? `${number}${gutterColumn}${line}` : line);
    }),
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
    createElement(SourceFile, { ...source.props, focused: focusedPane === 'source' }),
  );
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
  // Set while the file search is edited: the pane to return to if the search is abandoned.
  const [returnPane, setReturnPane] = useState();
  const editing = returnPane !== undefined;
  const [selectedFile, setSelectedFile] = useState(props.selectedFile);
  const [pane, setPane] = useState(props.revisions?.length && !props.scope ? 'history' : 'source');
  const [activeIndex, setActiveIndex] = useState(0);
  const [sourcePage, setSourcePage] = useState(0);
  const { rows: terminalRows } = useTerminalSize();
  const sourcePageSize = Math.max(1, terminalRows - 18);
  const search = {
    editing,
    start: setReturnPane,
    type: setFileSearch,
    finish: () => setReturnPane(),
    cancel: () => {
      setFileSearch('');
      setPane(returnPane);
      setReturnPane();
    },
  };
  useKeyboardOwner(editing, { close: search.finish });
  useInput((input, key) =>
    inspectionInput(
      input,
      key,
      props,
      rows,
      search,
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
      onRevisionSelect: props.onRevisionSelect,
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
