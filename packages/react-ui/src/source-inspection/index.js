import { createElement, Fragment, useState } from 'react';

function revisionLabel(revision) {
  return `${revision.ref} · ${revision.message}`;
}

function visibleFiles(files, search) {
  const normalized = search.toLowerCase();
  return files
    .filter(({ path }) => path.toLowerCase().includes(normalized))
    .sort((left, right) => left.path.localeCompare(right.path));
}

function addDirectoryRow(rows, directories, path, depth, collapsed) {
  if (!directories.has(path)) {
    directories.add(path);
    rows.push({ kind: 'directory', path, depth, expanded: !collapsed.has(path) });
  }
  return collapsed.has(path);
}

function appendDirectoryRows(rows, directories, parts, collapsed) {
  for (let depth = 0; depth < parts.length - 1; depth += 1) {
    const path = parts.slice(0, depth + 1).join('/');
    if (addDirectoryRow(rows, directories, path, depth, collapsed)) return true;
  }
  return false;
}

function sourceTree(files, search, collapsed) {
  const rows = [];
  const directories = new Set();
  for (const file of visibleFiles(files, search)) {
    const parts = file.path.split('/');
    const hidden = appendDirectoryRows(rows, directories, parts, collapsed);
    if (!hidden) rows.push({ kind: 'file', path: file.path, file, depth: parts.length - 1 });
  }
  return rows;
}

function numberedContents(contents) {
  return contents
    .split(/\r?\n/)
    .map((line, index) => `${index + 1} | ${line}`)
    .join('\n');
}

function auditContent({ audit, Heading, Text, Finding, List }) {
  if (!audit)
    return [createElement(Text, { key: 'audit-unavailable' }, 'Audit report unavailable; no result was returned.')];
  return [
    createElement(Text, { key: 'audit-status' }, audit.complete ? 'Audit complete' : 'Audit incomplete'),
    createElement(Heading, { key: 'audit-heading', children: 'Audit findings' }),
    createElement(
      List,
      { key: 'audit-findings' },
      audit.findings.map((finding, index) => createElement(Finding, { key: `${finding.code}-${index}`, ...finding })),
    ),
  ];
}

function sourceFiles({
  files,
  selectedFile,
  fileSearch,
  collapsed,
  toggleDirectory,
  onFileSelect,
  onFileSearchChange,
  local,
  Heading,
  Text,
  Search,
  Action,
  File,
  List,
  FileLayout,
  FileTree,
}) {
  const matchingFiles = visibleFiles(files, fileSearch);
  const tree = sourceTree(files, fileSearch, collapsed);
  const visible = tree.filter(({ kind }) => kind === 'file').map(({ file }) => file);
  const selected = visible.find(({ path }) => path === selectedFile) ?? visible[0];

  const navigation = [
    createElement(Heading, { key: 'source-files-heading', children: local ? 'Installed files' : 'Source files' }),
    createElement(Search, {
      key: 'installed-files-search',
      label: 'Search files',
      value: fileSearch,
      onChange: onFileSearchChange,
    }),
    createElement(
      List,
      { key: 'source-files-tree', role: 'source-files' },
      tree.map((entry) =>
        createElement(Action, {
          key: entry.path,
          label: entry.kind === 'directory' ? `${entry.path}/` : entry.path,
          path: entry.path,
          kind: entry.kind,
          expanded: entry.expanded,
          selected: entry.path === selected?.path,
          onSelect: () => (entry.kind === 'directory' ? toggleDirectory(entry.path) : onFileSelect(entry.path)),
        }),
      ),
    ),
  ];
  const body = selected
    ? createElement(File, { path: selected.path, contents: numberedContents(selected.contents) })
    : createElement(
        Text,
        null,
        matchingFiles.length ? 'No files visible; expand a directory.' : 'No files match this search.',
      );
  return createElement(FileLayout, { key: 'source' }, createElement(FileTree, null, navigation), body);
}

export function createSourceInspectionPanel(primitives) {
  const {
    Section,
    Heading,
    Text,
    Action,
    File,
    Finding,
    List,
    Search,
    FileLayout = Fragment,
    FileTree = Fragment,
  } = primitives;

  return function SourceInspectionPanel({
    title,
    ref,
    scope,
    files,
    audit,
    revisions,
    fileSearch = '',
    selectedFile,
    onFileSelect = () => {},
    onFileSearchChange = () => {},
    onRevisionSelect,
    onBack,
  }) {
    const [collapsed, setCollapsed] = useState(() => new Set());
    function toggleDirectory(path) {
      setCollapsed((current) => {
        const next = new Set(current);
        if (next.has(path)) next.delete(path);
        else next.add(path);
        return next;
      });
    }
    const sourceDetails = scope
      ? createElement(Text, null, `Scope: ${scope === 'user' ? 'User' : 'Project'}`)
      : createElement(Text, null, `Revision: ${ref}`);
    const content = sourceFiles({
      files,
      selectedFile,
      fileSearch,
      collapsed,
      toggleDirectory,
      onFileSelect,
      onFileSearchChange,
      local: Boolean(scope),
      Heading,
      Text,
      Search,
      Action,
      File,
      List,
      FileLayout,
      FileTree,
    });
    const history =
      scope || !revisions
        ? []
        : [
            createElement(Heading, { key: 'revision-heading', children: 'Revision history' }),
            createElement(
              List,
              { key: 'revision-list', role: 'revisions' },
              revisions.map((revision) =>
                createElement(Action, {
                  key: revision.ref,
                  label: revisionLabel(revision),
                  onSelect: () => onRevisionSelect(revision.ref),
                }),
              ),
            ),
          ];

    return createElement(
      Section,
      null,
      createElement(Heading, { children: title }),
      sourceDetails,
      ...auditContent({ audit, Heading, Text, Finding, List }),
      content,
      ...history,
      createElement(Action, { label: 'Back', onSelect: onBack }),
    );
  };
}
