import { Box, Text, useInput } from 'ink';
import { createElement as h, useCallback, useMemo, useRef, useState } from 'react';

import { onOneLine, usePastedText } from '../dashboard/dialog-keys.js';
import { Busy, useDialogCancel } from '../dashboard/dialog.js';
import { FailureDialog } from '../dashboard/failure.js';
import { fitText } from '../dashboard/layout.js';
import { usePointer } from '../dashboard/pointer.js';
import { safeText } from '../dashboard/safe-text.js';
import { ShortcutsPanel, wrapHints } from '../dashboard/shortcuts.js';
import { useTerminalSize } from '../dashboard/size-gate.js';
import { AuditPane, auditLines, wrapAudit } from './audit-pane.js';
import { FileTreePane, treeRows } from './file-tree.js';
import { clickFile, focusPane, markedFile, openedAt, pressKey, scrollTree, turnPage } from './navigation.js';
import { paneColumns, paneRows } from './pane.js';
import { sourceFailure, previewModel, previewTitle } from './preview.js';
import { SourcePane, sourceRows } from './source-pane.js';

const maximumSidebar = 48;
// The title of the dashboard, the title of the preview, and the blank row over the shortcuts.
const chromeRows = 7;

const shortcuts = [
  'Display',
  'S source · A audit · T tree · V tree/source',
  'Navigation',
  '/ find file · ↑/↓ move · ENTER open file · TAB panel · ←/→ PGUP/PGDN page · ESC close',
];

// The width and the rows of the text of each pane, in a terminal of this size.
function paneSizes({ columns, rows }) {
  const height = rows - chromeRows - wrapHints(shortcuts, columns - paneColumns).length - 4;
  const sidebar = Math.min(maximumSidebar, Math.floor(columns * 0.38));
  const audit = Math.max(5, Math.floor((height - 1) * 0.4));
  return {
    sidebar,
    height,
    source: { width: columns - sidebar - 1, bodyRows: height - paneRows - 1 },
    audit: { width: sidebar, bodyRows: audit - paneRows },
    tree: { width: sidebar, bodyRows: height - audit - 1 - paneRows },
  };
}

function pagesOf(rows, height) {
  return Math.max(1, Math.ceil(rows.length / height));
}

// What the state gives on this terminal, which the keys need too.
function usePreviewView({ resource, inspection, sizes }, state) {
  const { root, files } = useMemo(() => previewModel(resource, inspection), [resource, inspection]);
  const opened = state?.file;
  const query = state?.search?.query;
  const file = files.find(({ path }) => path === opened) ?? { path: '' };
  const source = useMemo(() => sourceRows(file, sizes.source.width - paneColumns), [file.path, files, sizes]);
  const audit = useMemo(
    () => wrapAudit([...(inspection.notices ?? []), ...auditLines(inspection.audit)], sizes.audit.width - paneColumns),
    [inspection, sizes],
  );
  const rows = useMemo(
    () =>
      treeRows(
        files.map(({ path }) => path),
        query,
      ),
    [files, query],
  );
  return {
    root,
    source,
    audit,
    rows,
    height: sizes.tree.bodyRows - Number(query !== undefined),
    panes: ['source', 'audit', 'tree'],
    pages: { source: pagesOf(source.rows, sizes.source.bodyRows), audit: pagesOf(audit, sizes.audit.bodyRows) },
  };
}

// Keeps one handler for the life of the preview, which acts on what is on screen when it is called.
function useLatest(action) {
  const latest = useRef(action);
  latest.current = action;
  return useCallback((...values) => latest.current(...values), []);
}

function usePreviewKeys(state, setState, view, onBack) {
  useDialogCancel(onBack);
  useInput((input, key) => {
    if (key.ctrl && input === 'c') return;
    const next = pressKey(state, input, key, view);
    if (next) setState(next);
    else onBack();
  });
  usePastedText((text) => setState(pressKey(state, onOneLine(text), {}, view)), { isActive: Boolean(state.search) });
}

function Sidebar({ state, view, sizes, act }) {
  const page = Math.min(state.pages.audit, view.pages.audit - 1);
  return h(
    Box,
    { flexDirection: 'column', width: sizes.sidebar, flexShrink: 0, gap: 1 },
    h(FileTreePane, {
      ...sizes.tree,
      title: `SOURCE TREE · ${view.root}/`,
      focused: state.focus === 'tree',
      rows: view.rows,
      selected: markedFile(state, view.rows),
      opened: state.file,
      offset: state.offset,
      search: state.search?.query,
      onOpen: (path) => act(clickFile, path),
      onWheel: (step) => act(scrollTree, step),
    }),
    h(AuditPane, {
      ...sizes.audit,
      lines: view.audit,
      page,
      pageCount: view.pages.audit,
      focused: state.focus === 'audit',
      onClick: () => act(focusPane, 'audit'),
    }),
  );
}

function PreviewScreen({ resource, inspection, onBack }) {
  const size = useTerminalSize();
  const sizes = useMemo(() => paneSizes(size), [size.columns, size.rows]);
  const main = useMemo(() => previewModel(resource, inspection).main, [resource, inspection]);
  const [state, setState] = useState(() => openedAt(main));
  const view = usePreviewView({ resource, inspection, sizes }, state);
  usePreviewKeys(state, setState, view, onBack);
  const act = useLatest((change, value) => setState(change(state, value, view)));
  const turn = useCallback((step) => act(turnPage, step), [act]);
  const wheel = usePointer(true, turn, true);
  return h(
    Box,
    { ref: wheel, flexDirection: 'column', height: size.rows - 5, flexShrink: 0 },
    h(Text, { bold: true, wrap: 'truncate-end' }, fitText(safeText(previewTitle(resource)), size.columns)),
    h(
      Box,
      { height: sizes.height, flexShrink: 0, gap: 1 },
      h(Sidebar, { state, view, sizes, act }),
      h(SourcePane, {
        ...sizes.source,
        path: state.file ?? '',
        source: view.source,
        page: Math.min(state.pages.source, view.pages.source - 1),
        pageCount: view.pages.source,
        focused: state.focus === 'source',
        onClick: () => act(focusPane, 'source'),
      }),
    ),
    h(Box, { marginTop: 1, flexShrink: 0 }, h(ShortcutsPanel, { lines: shortcuts, width: size.columns })),
  );
}

// Nothing to show: the source could not be read, and the audit says why.
function unreadable({ files, audit }) {
  return files.length ? undefined : auditLines(audit).slice(1, -1).join('\n') || 'No source file was returned.';
}

// A plugin of a catalog is a group of offers, known by the name they share.
function previewed(resource) {
  if (!resource.offers) return resource;
  return { kind: 'plugin', catalog: resource.offers[0].catalog, id: resource.name };
}

// An installed copy is read from its own files.
function failureOf({ mode, resource, ref, error }) {
  return mode === 'local' ? error.message : sourceFailure(resource, ref, error);
}

// The preview of a resource: a wait over the page, why it failed, or the files with their audit.
export function SourcePreview({ dialog, onBack }) {
  const { loading, error, inspection } = dialog;
  const resource = useMemo(() => previewed(dialog.resource), [dialog.resource]);
  const plugin = resource.kind === 'plugin';
  if (loading)
    return h(Busy, null, plugin ? 'Loading plugin source...' : `Previewing ${resource.kind}:${resource.id}...`);
  const message = error ? failureOf(dialog) : unreadable(inspection);
  if (message) return h(FailureDialog, { title: `${plugin ? 'PLUGIN ' : ''}PREVIEW FAILED`, message, onClose: onBack });
  return h(PreviewScreen, { key: inspection.ref, resource, inspection, onBack });
}
