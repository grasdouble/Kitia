import type { Key } from 'ink';
import { useMemo, useState } from 'react';

import type { SourceInspection } from '../../../application/catalog-preview.js';
import { formatAuditLines } from '../../../presentation/inspection-format.js';
import type { DashboardActionResult } from '../../action-result.js';
import { adjacentTreeFile, treeWindowStart } from '../../preview-tree.js';
import {
  inspectionContent,
  inspectionLayout,
  inspectionTree,
  type InspectionFocus,
  type InspectionResource,
} from '../../screens/inspection.mjs';

export function useInspection(columns: number, rows: number) {
  const [state, setState] = useState<{
    resource: InspectionResource;
    model: ReturnType<typeof inspectionContent>;
    focus: InspectionFocus;
    selectedFile: number;
    treeCursor: number;
    treeOffset?: number;
    page: number;
    auditPage: number;
    search: { query: string; index?: number; returnTo: InspectionFocus } | null;
  } | null>(null);
  const model = state?.model;
  const selectedFile = state?.selectedFile ?? 0;
  const query = state?.search?.query ?? '';
  const tree = useMemo(() => (model ? inspectionTree(model, query) : []), [model, query]);
  const layout = useMemo(
    () => (model ? inspectionLayout(model, columns, rows, selectedFile) : null),
    [model, columns, rows, selectedFile],
  );
  const search = state?.search;
  const searchIndex = search ? (search.index ?? adjacentTreeFile(tree, -1, 1) ?? -1) : -1;
  const inspection =
    state && layout ? { ...state, search: search ? { ...search, index: searchIndex } : null, layout, tree } : null;
  const open = (resource: InspectionResource, result: DashboardActionResult) => {
    setState({
      resource,
      model: inspectionContent(
        resource,
        result.messages?.filter(Boolean).join('\n') || 'Source content unavailable; no preview was returned.',
        result.previewFiles,
        result.previewTree,
        result.previewAuditLines,
      ),
      focus: 'source',
      selectedFile: 0,
      treeCursor: 0,
      page: 0,
      auditPage: 0,
      search: null,
    });
  };
  const openPlugin = (
    resource: Extract<InspectionResource, { kind: 'plugin' }>,
    result: SourceInspection,
    notices: string[] = [],
  ) =>
    open(resource, {
      code: 0,
      messages: [],
      resources: [],
      errors: [],
      previewFiles: result.files,
      previewTree: { root: result.root, entries: result.treeEntries },
      previewAuditLines: result.audit ? [...notices, ...formatAuditLines(result.audit)] : notices,
    });
  const select = (index: number, showSource: boolean) => {
    setState((current) =>
      !current?.model.files[index]
        ? current
        : {
            ...current,
            selectedFile: index,
            treeCursor: index,
            treeOffset: undefined,
            page: index === current.selectedFile ? current.page : 0,
            search: null,
            focus: showSource ? 'source' : 'tree',
          },
    );
  };
  const moveFile = (direction: -1 | 1) => {
    setState((current) => {
      if (!current) return current;
      const next = adjacentTreeFile(
        tree,
        current.search ? (current.search.index ?? searchIndex) : current.treeCursor,
        direction,
      );
      if (next === undefined) return current;
      return current.search
        ? { ...current, treeOffset: undefined, search: { ...current.search, index: next } }
        : { ...current, treeOffset: undefined, treeCursor: next };
    });
  };
  const scrollTree = (direction: -1 | 1) => {
    if (!inspection) return;
    const height = Math.max(1, inspection.layout.treeBodyRows - Number(Boolean(inspection.search)));
    setState((current) => {
      if (!current) return current;
      const cursor = current.search ? searchIndex : current.treeCursor;
      const start = treeWindowStart(tree, cursor, height, current.treeOffset);
      const treeOffset = treeWindowStart(tree, cursor, height, start + direction * 3);
      return treeOffset === start ? current : { ...current, treeOffset };
    });
  };
  const scroll = (direction: -1 | 1) => {
    if (!inspection) return;
    if (inspection.focus === 'tree') return scrollTree(direction);
    const field = inspection.focus === 'audit' ? 'auditPage' : 'page';
    const lastPage = inspection.layout.panels[inspection.focus].length - 1;
    setState(
      (current) => current && { ...current, [field]: Math.max(0, Math.min(lastPage, current[field] + direction)) },
    );
  };
  const handleInput = (input: string, key: Key) => {
    if (!inspection || !state) return;
    const character = input.toLowerCase();
    const { search } = inspection;
    if (search) {
      if (key.escape) setState({ ...state, search: null, treeOffset: undefined, focus: search.returnTo });
      else if (key.return) {
        if (search.index >= 0) select(search.index, true);
      } else if (key.upArrow || key.downArrow) moveFile(key.downArrow ? 1 : -1);
      else if (key.backspace || key.delete || (input && !key.ctrl && !key.meta && !key.tab)) {
        const query =
          key.backspace || key.delete
            ? Array.from(search.query).slice(0, -1).join('')
            : (search.query + input).replace(/[\u0000-\u001f\u007f-\u009f]/g, '').slice(0, 256);
        setState({ ...state, treeOffset: undefined, search: { ...search, query, index: undefined } });
      }
      return;
    }
    if (input === '/') {
      setState({
        ...state,
        focus: 'tree',
        treeOffset: undefined,
        search: { query: '', index: state.selectedFile, returnTo: state.focus },
      });
    } else if (key.tab || ['s', 'a', 't', 'v'].includes(character)) {
      const panels = ['source', 'audit', 'tree'] as const;
      const focus = key.tab
        ? panels[(panels.indexOf(inspection.focus) + (key.shift ? 2 : 1)) % panels.length]
        : character === 'a'
          ? 'audit'
          : character === 't' || (character === 'v' && inspection.focus !== 'tree')
            ? 'tree'
            : 'source';
      setState({ ...state, focus });
    } else if (inspection.focus === 'tree' && (key.upArrow || key.downArrow)) {
      moveFile(key.downArrow ? 1 : -1);
    } else if (key.leftArrow || key.pageUp || input === '[' || key.rightArrow || key.pageDown || input === ']') {
      scroll(key.leftArrow || key.pageUp || input === '[' ? -1 : 1);
    } else if (inspection.focus === 'tree' && key.return) {
      select(inspection.treeCursor, true);
    } else if (key.return || key.escape || input === ' ') {
      setState(null);
    }
  };
  return {
    inspection,
    open,
    openPlugin,
    handleInput,
    scroll,
    scrollTree,
    select: (index: number) => select(index, !layout?.split || Boolean(state?.search)),
    focusPane: (focus: 'source' | 'audit') =>
      setState((current) =>
        current && current.focus !== focus
          ? { ...current, focus, treeOffset: current.search ? undefined : current.treeOffset, search: null }
          : current,
      ),
  };
}
