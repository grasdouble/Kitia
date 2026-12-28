import { firstFile, nextFile, treeStart } from './file-tree.js';

// What the preview shows, and what each key and each use of the mouse changes in it. No rendering here.
//
// The state: the pane with the `focus`, the `file` shown, the `cursor` and the scrolled `offset` of the tree, the page of
// the source and of the audit, and the `search` for a file. The view is what the state gives on this terminal: the `panes`
// in the order of Tab, the `rows` of the tree and its `height`, and the number of `pages`.

const paneKeys = { s: 'source', a: 'audit', t: 'tree' };
const queryLimit = 256;
const wheelRows = 3;

export function openedAt(file) {
  return { focus: 'source', file, cursor: file, offset: undefined, pages: { source: 0, audit: 0 }, search: null };
}

// The file marked in the tree. A search starts from its first result.
export function markedFile({ search, cursor }, rows) {
  return search ? (search.cursor ?? firstFile(rows)) : cursor;
}

export function openFile(state, file, focus) {
  if (!file) return state;
  const pages = file === state.file ? state.pages : { ...state.pages, source: 0 };
  return { ...state, file, cursor: file, offset: undefined, pages, search: null, focus };
}

// A click in the tree leaves the focus there, except on the result of a search.
export function clickFile(state, file) {
  return openFile(state, file, state.search ? 'source' : 'tree');
}

export function focusPane(state, focus) {
  if (state.focus === focus) return state;
  return { ...state, focus, search: null, offset: state.search ? undefined : state.offset };
}

function moveFile(state, step, { rows }) {
  const cursor = nextFile(rows, markedFile(state, rows), step);
  if (state.search) return { ...state, offset: undefined, search: { ...state.search, cursor } };
  return { ...state, offset: undefined, cursor };
}

export function scrollTree(state, step, { rows, height }) {
  const start = treeStart(rows, markedFile(state, rows), height, state.offset);
  return { ...state, offset: Math.max(0, Math.min(start + step * wheelRows, rows.length - height)) };
}

export function turnPage(state, step, view) {
  if (state.focus === 'tree') return scrollTree(state, step, view);
  const count = view.pages[state.focus];
  if (!count) return state;
  const page = Math.max(0, Math.min(count - 1, state.pages[state.focus] + step));
  return { ...state, pages: { ...state.pages, [state.focus]: page } };
}

function typeQuery(state, change) {
  return {
    ...state,
    offset: undefined,
    search: { ...state.search, query: change(state.search.query), cursor: undefined },
  };
}

const withoutLast = (query) => Array.from(query).slice(0, -1).join('');
const withInput = (input) => (query) =>
  (query + input).replace(/[\u0000-\u001f\u007f-\u009f]/g, '').slice(0, queryLimit);

const arrowStep = (key) => Number(Boolean(key.downArrow)) - Number(Boolean(key.upArrow));

function editQuery(state, input, key) {
  if (key.backspace || key.delete) return typeQuery(state, withoutLast);
  const typed = input && !key.ctrl && !key.meta && !key.tab;
  return typed ? typeQuery(state, withInput(input)) : state;
}

function searchKey(state, input, key, view) {
  if (key.escape) return { ...state, search: null, offset: undefined, focus: state.search.from };
  if (key.return) return openFile(state, markedFile(state, view.rows), 'source');
  const step = arrowStep(key);
  return step ? moveFile(state, step, view) : editQuery(state, input, key);
}

function paneFor(state, input, key, { panes }) {
  if (key.tab) return panes[(panes.indexOf(state.focus) + (key.shift ? panes.length - 1 : 1)) % panes.length];
  if (input === 'v') return state.focus === 'tree' ? 'source' : 'tree';
  return panes.find((pane) => pane === paneKeys[input]);
}

function pageStep(input, key) {
  if (key.leftArrow || key.pageUp || input === '[') return -1;
  return key.rightArrow || key.pageDown || input === ']' ? 1 : 0;
}

function treeKey(state, key, view) {
  if (state.focus !== 'tree') return undefined;
  const step = arrowStep(key);
  if (step) return moveFile(state, step, view);
  return key.return ? openFile(state, state.cursor, 'source') : undefined;
}

function startSearch(state) {
  return {
    ...state,
    focus: 'tree',
    offset: undefined,
    search: { query: '', cursor: state.file, from: state.focus },
  };
}

function movedBy(state, input, key, view) {
  if (input === '/') return startSearch(state);
  const pane = paneFor(state, input.toLowerCase(), key, view);
  if (pane) return { ...state, focus: pane };
  const step = pageStep(input, key);
  return step ? turnPage(state, step, view) : treeKey(state, key, view);
}

// The state after a key, or null when the key closes the preview.
export function pressKey(state, input, key, view) {
  if (state.search) return searchKey(state, input, key, view);
  const next = movedBy(state, input, key, view);
  if (next) return next;
  return key.return || key.escape || input === ' ' ? null : state;
}
