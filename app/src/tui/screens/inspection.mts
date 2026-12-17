'use strict';

import { Box, Text, measureElement, type DOMElement } from 'ink';
import React, { useLayoutEffect, useRef } from 'react';

import type { PreviewTreeEntry } from '../../core/inspection/model.js';
import { decodeSourcePreview } from '../../core/inspection/source-preview.js';
import type { CatalogResource } from '../../core/resources/model.js';
import { safeContributionTerminalText } from '../../presentation/contribution-format.js';
import { highlightSource, type SyntaxLine } from '../../presentation/source-highlighting.mjs';
import type { DashboardActionResult } from '../action-result.js';
import { DASHBOARD_THEME } from '../colors.js';
import { FileTreePane, type FileTreeRow } from '../components/file-tree-pane.mjs';
import { Panel } from '../components/panel.mjs';
import { categorizedShortcutLines, wrappedShortcutLines } from '../components/shortcuts/shortcut-lines.mjs';
import { ShortcutsPanel } from '../components/shortcuts/shortcuts-panel.mjs';
import { SourcePane, wrapSource } from '../components/source-pane.mjs';
import { fitText, wrapText } from '../helpers.mjs';
import type { DashboardMouseRegions } from '../input-transport.mjs';
import { fileSearch, previewTreeRows, treeWindow } from '../preview-tree.js';
import { DASHBOARD_HEADER_ROWS } from '../sections/header.mjs';
import { DashboardHeader } from '../sections/header.mjs';

const h = React.createElement;
export type InspectionFocus = 'source' | 'audit' | 'tree';
type InspectionOptions = {
  resource: CatalogResource;
  content: string;
  focus?: Exclude<InspectionFocus, 'tree'>;
  localFiles?: DashboardActionResult['previewFiles'];
  localTree?: DashboardActionResult['previewTree'];
  localAuditLines?: string[];
  selectedPath?: string;
  columns: number;
  rows: number;
};

const inspectionShortcuts = categorizedShortcutLines({
  Display: ['S source', 'A audit', 'T tree', 'V tree/source'],
  Navigation: ['/ find file', '↑/↓ move · ENTER open file', 'TAB panel', '←/→ PGUP/PGDN page', 'ESC close'],
});

type InspectionPage = ReturnType<typeof wrapSource> & { title: string };

function chunkInspectionLines(
  title: string,
  lines: string[],
  pageSize: number,
  syntax?: SyntaxLine[],
  gutter?: InspectionPage['gutter'],
): InspectionPage[] {
  const chunks = [];
  for (let offset = 0; offset < lines.length; offset += pageSize) {
    chunks.push(lines.slice(offset, offset + pageSize));
  }
  if (!chunks.length) chunks.push(['']);
  return chunks.map((chunk, index) => ({
    title: chunks.length > 1 ? `${title} · PART ${index + 1}/${chunks.length}` : title,
    lines: chunk,
    ...(syntax ? { syntax: syntax.slice(index * pageSize, (index + 1) * pageSize) } : {}),
    ...(gutter
      ? { gutter: { digits: gutter.digits, numbers: gutter.numbers.slice(index * pageSize, (index + 1) * pageSize) } }
      : {}),
  }));
}

export type InspectionResource = CatalogResource | { catalog: string; kind: 'plugin'; id: string };
type InspectionFile = { path: string; content?: string };
type InspectionContent = { auditLines: string[]; root: string; entries: PreviewTreeEntry[]; files: InspectionFile[] };

function inspectionFiles(entries: PreviewTreeEntry[], files: InspectionFile[]) {
  const known = new Set(files.map(({ path }) => path));
  return [...files, ...entries.flatMap(({ path, type }) => (type === 'file' && !known.has(path) ? [{ path }] : []))];
}

export function inspectionContent(
  resource: InspectionResource,
  content: string,
  localFiles?: DashboardActionResult['previewFiles'],
  localTree?: DashboardActionResult['previewTree'],
  localAuditLines?: string[],
): InspectionContent {
  if (resource.kind === 'plugin') {
    const safe = safeContributionTerminalText;
    const root = safe(localTree?.root ?? resource.id);
    const entries = (localTree?.entries ?? localFiles?.map(({ path }) => ({ path, type: 'file' as const })) ?? []).map(
      (entry) => ({ ...entry, path: safe(entry.path) }),
    );
    const files = (localFiles ?? []).map(({ path, content: fileContent }) => ({
      path: safe(path),
      content: safe(fileContent),
    }));
    return {
      auditLines: localAuditLines?.length
        ? localAuditLines.map(safe)
        : ['Audit report unavailable; no result was returned.'],
      root,
      entries,
      files: inspectionFiles(entries, files),
    };
  }
  if (localFiles?.length) {
    const root = localTree?.root ?? resource.id;
    const entries = localTree?.entries ?? localFiles.map(({ path }) => ({ path, type: 'file' as const }));
    return {
      auditLines: localAuditLines?.length ? localAuditLines : ['Audit report unavailable; no result was returned.'],
      root,
      entries,
      files: inspectionFiles(entries, localFiles),
    };
  }
  const lines = content.split(/\r?\n/);
  const auditStart = lines.findIndex((line) => line.startsWith('Audit coverage:'));
  const auditLines: string[] = [];
  let previewContent = content;
  if (auditStart >= 0) {
    let previewStart = auditStart;
    while (previewStart < lines.length && (previewStart === auditStart || lines[previewStart].startsWith('  '))) {
      auditLines.push(lines[previewStart]);
      previewStart += 1;
    }
    previewContent = [...lines.slice(0, auditStart), ...lines.slice(previewStart)].join('\n');
  }
  if (!auditLines.length) auditLines.push('Audit report unavailable; no result was returned.');
  const { root, treeEntries, files } = decodeSourcePreview(resource, previewContent);
  return { auditLines, root, entries: treeEntries, files: inspectionFiles(treeEntries, files) };
}

export function inspectionLayout(model: InspectionContent, columns: number, rows: number, selectedFile: number) {
  const width = Math.max(1, columns - 2);
  const shortcutOnly = rows < 12;
  const compact = rows < 24;
  const headerRows = shortcutOnly ? 0 : compact ? 1 : DASHBOARD_HEADER_ROWS + 1;
  const shortcutRows = wrappedShortcutLines(inspectionShortcuts, width).length + 4;
  const bodyMarginTop = compact && rows >= 18 ? 1 : 0;
  const shortcutsMarginTop = rows >= 18 ? 1 : 0;
  const bodyRows = shortcutOnly
    ? 0
    : Math.max(3, rows - headerRows - shortcutRows - bodyMarginTop - shortcutsMarginTop);
  const split = columns >= 100 && bodyRows >= 12;
  const sidebarWidth = split ? Math.min(48, Math.floor(width * 0.38)) : width;
  const sourceWidth = split ? width - sidebarWidth - 1 : width;
  const auditRows = split ? Math.max(5, Math.floor((bodyRows - 1) * 0.4)) : bodyRows;
  const treeRows = split ? bodyRows - auditRows - 1 : bodyRows;
  const sourceBorder = bodyRows >= 6;
  // Title, filename and divider form a header; none consume source-body rows.
  const sourceBodyRows = Math.max(1, bodyRows - (sourceBorder ? 2 : 0) - 3);
  const auditBorder = auditRows >= 5;
  const treeBorder = treeRows >= 5;
  const auditBodyRows = Math.max(1, auditRows - (auditBorder ? 2 : 0) - 2);
  const treeBodyRows = Math.max(1, treeRows - (treeBorder ? 2 : 0) - 2);
  const sourceContentWidth = Math.max(1, sourceWidth - 4);
  const sidebarContentWidth = Math.max(1, sidebarWidth - 4);
  const file = model.files[selectedFile];
  const lines =
    file?.content === undefined
      ? ['Source content unavailable; no preview was returned.']
      : file.content
        ? file.content.split(/\r?\n/)
        : ['(empty file)'];
  const wrapped = wrapSource(
    { lines, syntax: file ? highlightSource(file.path, lines) : undefined },
    sourceContentWidth,
    file?.content !== undefined,
  );
  const panels = {
    source: chunkInspectionLines(
      `FILE ${file?.path ?? ''}`,
      wrapped.lines,
      sourceBodyRows,
      wrapped.syntax,
      wrapped.gutter,
    ),
    audit: chunkInspectionLines(
      'AUDIT REPORT',
      model.auditLines.flatMap((line) => wrapText(line, sidebarContentWidth)),
      auditBodyRows,
    ),
  };
  return {
    treeTitle: `SOURCE TREE · ${model.root}/`,
    compact,
    shortcutOnly,
    shortcuts: inspectionShortcuts,
    bodyMarginTop,
    shortcutsMarginTop,
    bodyRows,
    split,
    sourceWidth,
    sidebarWidth,
    sourceBorder,
    auditBorder,
    treeBorder,
    sourceBodyRows,
    auditBodyRows,
    treeBodyRows,
    panels,
  };
}

export function inspectionPageView(options: InspectionOptions & { page: number }) {
  const { resource, content, localFiles, localTree, localAuditLines, columns, rows, selectedPath } = options;
  const model = inspectionContent(resource, content, localFiles, localTree, localAuditLines);
  const index = Math.max(
    0,
    model.files.findIndex(({ path }) => path === selectedPath),
  );
  const pages = inspectionLayout(model, columns, rows, index).panels[options.focus ?? 'source'];
  const page = Math.max(0, Math.min(pages.length - 1, options.page));
  return { ...pages[page], page, pageCount: pages.length };
}

export function inspectionTree(model: InspectionContent, query: string): FileTreeRow[] {
  const fileIndices = new Map(model.files.map(({ path }, index) => [path, index]));
  const matches = fileSearch(query);
  const entries = query.trim()
    ? model.entries.filter(({ path, type }) => type === 'file' && matches(path))
    : model.entries;
  return previewTreeRows(entries, true).map(({ path, label, directory }) => ({
    label: label.replace(/[\u0000-\u001f\u007f-\u009f]/g, '\uFFFD'),
    directory,
    index: directory ? undefined : fileIndices.get(path),
  }));
}

export function InspectionScreen({
  resource,
  page,
  auditPage,
  focus,
  selectedFile,
  treeCursor,
  treeOffset,
  scrollTree,
  scrollPane,
  search,
  tree,
  layout,
  versionLabel,
  columns,
  rows,
  mouse,
}: {
  resource: InspectionResource;
  page: number;
  auditPage: number;
  focus: InspectionFocus;
  selectedFile: number;
  treeCursor: number;
  treeOffset?: number;
  scrollTree: (direction: -1 | 1) => void;
  scrollPane: (direction: -1 | 1) => void;
  search: { query: string; index: number } | null;
  tree: FileTreeRow[];
  layout: ReturnType<typeof inspectionLayout>;
  versionLabel: string;
  columns: number;
  rows: number;
  mouse?: DashboardMouseRegions;
}) {
  const sourceRef = useRef<DOMElement>(null);
  const auditRef = useRef<DOMElement>(null);
  const treeRef = useRef<DOMElement>(null);
  useLayoutEffect(() => {
    if (!mouse) return;
    const node = treeRef.current;
    const treeRegion = node ? measureElement(node) : undefined;
    mouse.setScrollRegions([
      ...(treeRegion
        ? [
            {
              left: treeRegion.x + 1,
              right: treeRegion.x + treeRegion.clientWidth,
              top: treeRegion.y + 1,
              bottom: treeRegion.y + treeRegion.clientHeight,
              move: scrollTree,
            },
          ]
        : []),
      { left: 1, right: columns, top: 1, bottom: rows, move: scrollPane },
    ]);
    return () => mouse.setScrollRegions([]);
  });
  useLayoutEffect(() => {
    if (!mouse || !layout.split) return;
    const panes = [
      ['source', sourceRef.current],
      ['audit', auditRef.current],
    ] as const;
    mouse.replace(
      'preview-panes',
      panes.flatMap(([pane, node]) => {
        if (!node) return [];
        const { x, y, clientWidth, clientHeight } = measureElement(node);
        return [
          {
            left: x + 1,
            right: x + clientWidth,
            top: y + 1,
            bottom: y + clientHeight,
            target: { type: 'preview-pane', pane },
          },
        ];
      }),
    );
    return () => mouse.replace('preview-panes', []);
  });
  if (layout.shortcutOnly) {
    return h(
      Box,
      { flexDirection: 'column', paddingX: 1, height: rows, flexShrink: 0 },
      ShortcutsPanel({ lines: layout.shortcuts, width: columns - 2 }),
    );
  }
  const panel = (name: Exclude<InspectionFocus, 'tree'>, selectedPage: number, width: number, bodyRows: number) => {
    const pages = layout.panels[name];
    const currentPage = Math.max(0, Math.min(pages.length - 1, selectedPage));
    const current = pages[currentPage];
    const contentWidth = Math.max(1, width - 4);
    const label = name === 'source' ? 'SOURCE' : 'AUDIT REPORT';
    const pageLabel = `PAGE ${currentPage + 1}/${pages.length}`;
    const title = contentWidth < 28 ? `${pageLabel} · ${label}` : `${label} · ${pageLabel}`;
    const color = focus === name ? DASHBOARD_THEME.semantic.selected : DASHBOARD_THEME.semantic.accents.muted;
    if (name === 'source') {
      const sourceTitle = `${focus === name ? '› ' : ''}${title}`;
      const compactHeader = layout.bodyRows <= 3;
      return h(SourcePane, {
        title: compactHeader ? `${sourceTitle} · ${current.title}` : sourceTitle,
        filename: compactHeader ? undefined : current.title,
        width,
        bodyRows,
        bordered: layout.sourceBorder,
        color,
        lines: current.lines,
        syntax: current.syntax,
        gutter: current.gutter,
      });
    }
    return h(
      Panel,
      {
        title: fitText(`${focus === name ? '› ' : ''}${title}`, contentWidth),
        width,
        color,
        separateHeader: true,
        bordered: layout.auditBorder,
      },
      ...Array.from({ length: bodyRows }, (_, index) =>
        h(Text, { key: `${name}-${currentPage}-${index}`, wrap: 'truncate-end' }, current.lines[index] || ' '),
      ),
    );
  };
  const sourcePanel =
    layout.split || focus === 'source'
      ? h(Box, { ref: sourceRef, flexShrink: 0 }, panel('source', page, layout.sourceWidth, layout.sourceBodyRows))
      : null;
  const auditPanel =
    layout.split || focus === 'audit'
      ? h(Box, { ref: auditRef, flexShrink: 0 }, panel('audit', auditPage, layout.sidebarWidth, layout.auditBodyRows))
      : null;
  const treeBodyRows = Math.max(1, layout.treeBodyRows - Number(Boolean(search)));
  const treeSelection = search ? search.index : treeCursor;
  const treePanel =
    (layout.split || focus === 'tree') &&
    h(
      Box,
      { ref: treeRef, flexShrink: 0 },
      h(FileTreePane, {
        title: fitText(`${focus === 'tree' ? '› ' : ''}${layout.treeTitle}`, Math.max(1, layout.sidebarWidth - 4)),
        width: layout.sidebarWidth,
        bodyRows: treeBodyRows,
        bordered: layout.treeBorder,
        color: focus === 'tree' ? DASHBOARD_THEME.semantic.selected : DASHBOARD_THEME.semantic.accents.muted,
        rows: treeWindow(tree, treeSelection, treeBodyRows, treeOffset),
        selectedIndex: treeSelection,
        openIndex: selectedFile,
        search: search ? `Find a file: ${search.query}▏` : undefined,
        mouse,
      }),
    );
  return h(
    Box,
    { flexDirection: 'column', paddingX: 1, height: rows, flexShrink: 0 },
    layout.compact ? null : h(DashboardHeader, { versionLabel, columns }),
    h(
      Text,
      { bold: true, wrap: 'truncate-end' },
      fitText(
        `SOURCE PREVIEW · ${safeContributionTerminalText(resource.catalog || 'source')} / ${safeContributionTerminalText(resource.kind)}:${safeContributionTerminalText(resource.id)}`,
        columns - 2,
      ),
    ),
    h(
      Box,
      { marginTop: layout.bodyMarginTop, height: layout.bodyRows, flexShrink: 0 },
      layout.split
        ? h(
            React.Fragment,
            null,
            h(Box, { flexDirection: 'column', marginRight: 1 }, treePanel, h(Box, { marginTop: 1 }, auditPanel)),
            sourcePanel,
          )
        : focus === 'source'
          ? sourcePanel
          : focus === 'audit'
            ? auditPanel
            : treePanel,
    ),
    ShortcutsPanel({
      lines: layout.shortcuts,
      width: columns - 2,
      marginTop: layout.shortcutsMarginTop,
    }),
  );
}
