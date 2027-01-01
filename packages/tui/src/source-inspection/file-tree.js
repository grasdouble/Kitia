import { Box } from 'ink';
import { createElement as h } from 'react';

import { usePointer } from '../dashboard/pointer.js';
import { DASHBOARD_THEME } from '../dashboard/theme.js';
import { Pane, PaneLine } from './pane.js';

const { semantic } = DASHBOARD_THEME;

function directoryIn(branch, name) {
  if (!branch.get(name)) branch.set(name, new Map());
  return branch.get(name);
}

function branchesOf(paths) {
  const root = new Map();
  for (const path of paths) {
    const names = path.split('/');
    const file = names.pop();
    names.reduce(directoryIn, root).set(file, null);
  }
  return root;
}

function appendBranch(rows, branch, indent, prefix) {
  // The files of a directory come before its directories.
  const entries = [...branch].sort(([, left], [, right]) => Number(Boolean(left)) - Number(Boolean(right)));
  for (const [index, [name, children]] of entries.entries()) {
    const last = index === entries.length - 1;
    const directory = Boolean(children);
    const label = `${indent}${last ? '└── ' : '├── '}${name}${directory ? '/' : ''}`;
    rows.push({ path: `${prefix}${name}`, label: label.replace(/[\u0000-\u001f\u007f-\u009f]/g, '\uFFFD'), directory });
    if (directory) appendBranch(rows, children, `${indent}${last ? '    ' : '│   '}`, `${prefix}${name}/`);
  }
  return rows;
}

// The rows of the tree of these files: `{ path, label, directory }`. A search keeps the paths with all its words.
export function treeRows(paths, query = '') {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matching = paths.filter((path) => words.every((word) => path.toLowerCase().includes(word)));
  return appendBranch([], branchesOf(matching), '', '');
}

const filesOf = (rows) => rows.filter(({ directory }) => !directory).map(({ path }) => path);

export function firstFile(rows) {
  return filesOf(rows)[0];
}

// The file `step` files away. Directories are never selected.
export function nextFile(rows, selected, step) {
  const files = filesOf(rows);
  const current = files.indexOf(selected);
  return files[current < 0 && step < 0 ? files.length - 1 : current + step] ?? selected;
}

// The first row shown: the one scrolled to, or the one that leaves the selected file in the middle.
export function treeStart(rows, selected, height, offset) {
  const start = offset ?? rows.findIndex(({ path }) => path === selected) - Math.floor(height / 2);
  return Math.max(0, Math.min(start, rows.length - height));
}

function TreeRow({ row, status, selected, open, onOpen }) {
  const hit = usePointer(!row.directory, onOpen);
  const color = row.directory ? 'primary' : 'label';
  const mark = selected ? '›' : open ? '•' : ' ';
  return h(
    Box,
    { ref: hit },
    h(
      PaneLine,
      { bold: selected || row.directory, color: semantic[selected ? 'selected' : color] },
      `${mark} ${status}${row.label}`,
    ),
  );
}

// `statusOf` gives the sign of each file, in a column of its own.
export function FileTreePane({ rows, selected, opened, offset, bodyRows, search, statusOf, onOpen, ...pane }) {
  const height = bodyRows - Number(search !== undefined);
  const start = treeStart(rows, selected, height, offset);
  const shown = rows.slice(start, start + height);
  const blank = Math.max(0, height - Math.max(1, shown.length));
  return h(
    Pane,
    {
      ...pane,
      header: search === undefined ? null : h(PaneLine, { color: semantic.selected }, `Find a file: ${search}▏`),
    },
    rows.length ? null : h(PaneLine, { color: semantic.label }, 'No matching files'),
    shown.map((row) =>
      h(TreeRow, {
        key: `${row.path}${row.directory ? '/' : ''}`,
        row,
        status: statusOf ? `${row.directory ? ' ' : statusOf(row.path)} ` : '',
        selected: !row.directory && row.path === selected,
        open: !row.directory && row.path === opened,
        onOpen: () => onOpen(row.path),
      }),
    ),
    Array.from({ length: blank }, (_value, index) => h(PaneLine, { key: index })),
  );
}
