import { isAltKey, verticalStep } from '../dashboard/dialog-keys.js';
import { nextFile } from '../source-inspection/file-tree.js';
import { includeFile, toggleFile } from './flow.js';
import { canContinue, editText, exclusions, moveInTree, openedFile } from './model.js';

// The keys of the review, and what they and the buttons change.

const pages = ['files', 'details', 'excluded'];

export const showPage = (page) => (review) => ({
  page,
  editor: undefined,
  picker: undefined,
  confirming: false,
  textOffset: 0,
  exclusion: 0,
  message: '',
});

export const openFile = (relative) => (review) => ({
  opened: relative,
  cursor: undefined,
  treeOffset: undefined,
  picker: undefined,
  textOffset: relative === review.opened ? review.textOffset : 0,
});

export function turnPage(review, view, step) {
  if (review.page === 'excluded') {
    const last = exclusions(review).length - 1;
    return { exclusion: Math.max(0, Math.min(last, review.exclusion + step * view.height)) };
  }
  const last = Math.max(0, view.text.length - view.height);
  return { textOffset: Math.max(0, Math.min(last, review.textOffset + step * view.height)) };
}

export const togglePicker = (review) => ({
  picker: review.picker ? undefined : { query: '', index: Math.max(0, review.pool.indexOf(openedFile(review))) },
});

const paged = (input, key) =>
  Number(Boolean(key.pageDown || input === ']')) - Number(Boolean(key.pageUp || input === '['));
const typedText = (input, key) => (key.ctrl || key.meta || key.tab ? '' : input);
const isClear = (input, key) => input === '\u0015' || (key.ctrl && input.toLowerCase() === 'u');

function queryKey({ picker }, input, key) {
  if (key.backspace || key.delete) return { query: [...picker.query].slice(0, -1).join(''), index: 0 };
  if (isClear(input, key)) return { query: '', index: 0 };
  const text = typedText(input, key).replace(/[\u0000-\u001f\u007f-\u009f]/g, '');
  return text ? { query: (picker.query + text).slice(0, 256), index: 0 } : picker;
}

const listStep = (key) => verticalStep(key) + 8 * (Number(Boolean(key.pageDown)) - Number(Boolean(key.pageUp)));

function pickerKey(review, view, input, key) {
  const { picker } = review;
  if (key.escape) return { picker: undefined };
  const marked = view.found[picker.index];
  if (key.return) return marked ? openFile(marked.key)(review) : {};
  const step = listStep(key);
  if (!step) return { picker: queryKey(review, input, key) };
  return { picker: { ...picker, index: Math.max(0, Math.min(view.found.length - 1, picker.index + step)) } };
}

function finishesEditor(key, title) {
  return key.escape || (key.return && title);
}

function editorKey(review, input, key) {
  const title = review.editor === 'title';
  if (key.tab) return { editor: title ? 'body' : undefined };
  if (finishesEditor(key, title)) return { editor: undefined };
  if (key.backspace || key.delete) return editText(review, (text) => [...text].slice(0, -1).join(''));
  if (isClear(input, key)) return editText(review, () => '');
  const text = key.return ? '\n' : typedText(input, key);
  return editText(review, (current) => current + (title ? text.replace(/[\r\n]/g, '') : text));
}

function filesKey(review, view, input, key) {
  if (input === '/') return togglePicker(review);
  if (key.return) return openFile(review.cursor ?? review.opened)(review);
  if (input === ' ') return view.excludable ? toggleFile(review, openedFile(review)) : {};
  return verticalStep(key) ? moveInTree(review, view.rows, verticalStep(key)) : {};
}

function exclusionsKey(review, input, key) {
  if (key.return || input === ' ') return includeFile(review);
  const last = Math.max(0, exclusions(review).length - 1);
  return { exclusion: Math.max(0, Math.min(last, review.exclusion + verticalStep(key))) };
}

const pageKeys = { files: filesKey, excluded: (review, _view, input, key) => exclusionsKey(review, input, key) };

const letters = {
  f: showPage('files'),
  x: showPage('excluded'),
  t: (review) => ({ ...showPage('details')(review), editor: 'title' }),
  b: (review) => ({ ...showPage('details')(review), editor: 'body' }),
};

function reviewChange(review, view, input, key) {
  if (key.tab) return showPage(pages[(pages.indexOf(review.page) + 1) % pages.length])(review);
  const letter = letters[input.toLowerCase()];
  if (letter) return letter(review);
  if (paged(input, key)) return turnPage(review, view, paged(input, key));
  return pageKeys[review.page]?.(review, view, input, key) ?? {};
}

function questionKey(key, flow) {
  if (key.escape) flow.set({ confirming: false, message: '' });
  else if (key.return && !isAltKey(key)) flow.submit();
}

function pageKey(input, key, { review, view, flow }) {
  if (isAltKey(key)) return;
  const letter = input.toLowerCase();
  if (key.escape) return flow.back();
  if (letter === 'r') return flow.review(false);
  if (letter !== 's') return flow.set((now) => reviewChange(now, view, input, key));
  if (canContinue(review)) flow.review(true);
}

// Whether the keys write in a field: the title, the body, or the search of a file.
export const writesText = ({ confirming, picker, editor }) => !confirming && Boolean(picker || editor);

// What one key does on the page: a change of the review, or a step of the contribution.
export function reviewKey(input, key, page) {
  const { review, view, flow } = page;
  if (review.confirming) return questionKey(key, flow);
  if (review.picker) return flow.set((now) => (now.picker ? pickerKey(now, view, input, key) : {}));
  if (review.editor) return flow.set((now) => (now.editor ? editorKey(now, input, key) : {}));
  pageKey(input, key, page);
}
