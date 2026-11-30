import type { PreviewTreeEntry } from '../core/inspection/model.js';

type Branch = Map<string, Branch | null>;

export function previewTreeRows(entries: PreviewTreeEntry[], filesFirst = false) {
  const tree: Branch = new Map();
  for (const { path, type } of entries) {
    let branch = tree;
    const parts = path.split('/');
    for (let index = 0; index < parts.length; index += 1) {
      const name = parts[index];
      if (index === parts.length - 1 && type === 'file') {
        if (!branch.has(name)) branch.set(name, null);
        break;
      }
      let children = branch.get(name);
      if (!children) {
        children = new Map();
        branch.set(name, children);
      }
      branch = children;
    }
  }

  const rows: { path: string; label: string; directory: boolean }[] = [];
  function append(branch: Branch, indent: string, prefix: string) {
    let remaining = branch.size;
    const entries = filesFirst
      ? [...branch].sort(([, left], [, right]) => Number(left !== null) - Number(right !== null))
      : branch;
    for (const [name, children] of entries) {
      const last = --remaining === 0;
      const path = `${prefix}${name}`;
      rows.push({
        path,
        directory: children !== null,
        label: `${indent}${last ? '└──' : '├──'} ${name}${children ? '/' : ''}`,
      });
      if (children?.size) append(children, `${indent}${last ? '    ' : '│   '}`, `${path}/`);
    }
  }
  append(tree, '', '');
  return rows;
}

export function fileSearch(query: string) {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return (path: string) => {
    const searchable = path.toLowerCase();
    return words.every((word) => searchable.includes(word));
  };
}

export function adjacentTreeFile(rows: { index?: number }[], selected: number, direction: -1 | 1) {
  const current = rows.findIndex(({ index }) => index === selected);
  let position = current < 0 && direction < 0 ? rows.length - 1 : current + direction;
  for (; position >= 0 && position < rows.length; position += direction) {
    const index = rows[position].index;
    if (index !== undefined) return index;
  }
}

export function treeWindowStart(
  rows: { index?: number }[],
  selected: number | undefined,
  height: number,
  offset?: number,
) {
  const position =
    offset ??
    (selected === undefined ? -1 : rows.findIndex(({ index }) => index === selected)) - Math.floor(height / 2);
  return Math.max(0, Math.min(position, rows.length - height));
}

export function treeWindow<T extends { index?: number }>(
  rows: T[],
  selected: number | undefined,
  height: number,
  offset?: number,
) {
  const start = treeWindowStart(rows, selected, height, offset);
  return rows.slice(start, start + height);
}
