import { fitText } from '../dashboard/layout.js';
import { nextFile, treeRows, treeStart } from '../source-inspection/file-tree.js';
import { repositoryLabel } from './labels.js';

// A contribution under review, as the page shows it. No rendering here.

const directoryOf = (path) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '');

// The files of a skill are known by their path in it. An agent or an instruction is its only file.
function relativePath({ kind, mode }, { repositoryPath }, path) {
  const prefix = `${repositoryPath}/`;
  const whole = (mode === 'installed' && kind !== 'skill') || !path.startsWith(prefix);
  return whole ? path : path.slice(prefix.length);
}

function reviewedFiles({ request, review }, patches) {
  const { kind, mode, copy } = request;
  return review.files.map((file) => {
    const relative = relativePath(request, review, file.path);
    return {
      ...file,
      relative,
      source: kind === 'skill' ? `${directoryOf(copy)}${relative}` : copy,
      change: mode === 'installed' ? file.change : undefined,
      patch: mode === 'installed' ? patches.get(file.path) : undefined,
    };
  });
}

const blocks = (review, code) =>
  new Set(review.findings.filter((entry) => entry.code === code).map(({ path }) => path));

// The state of the review of a proposal. A file that the user left out stays in the list, so `previous` keeps it.
export function reviewState(proposal, { patches, excluded: automatic }, previous, excluded) {
  const { request, review } = proposal;
  const kept = (previous?.pool ?? []).filter(({ relative }) => excluded.has(relative));
  const files = new Map([...kept, ...reviewedFiles(proposal, patches)].map((file) => [file.relative, file]));
  const pool = [...files.values()].sort((left, right) => left.source.localeCompare(right.source));
  const opened = files.has(previous?.opened) ? previous.opened : pool[0]?.relative;
  const root = directoryOf(request.copy);
  return {
    page: 'files',
    exclusion: 0,
    ...previous,
    proposal,
    automatic: automatic.map((relative) => ({ relative, source: `${root}${relative}` })),
    secrets: blocks(review, 'secret'),
    links: blocks(review, 'link'),
    problem: review.findings.find(({ code }) => code === 'destination')?.message,
    pool,
    opened,
    textOffset: 0,
    cursor: undefined,
    treeOffset: undefined,
    excluded,
    reviewed: excluded,
    title: previous?.title ?? proposal.title,
    body: previous?.body ?? proposal.body,
    editor: undefined,
    confirming: false,
    message: '',
  };
}

export const openedFile = ({ pool, opened }) => pool.find(({ relative }) => relative === opened);

// Everything that stays out of the proposal: what the user left out first, then what the rules did.
export function exclusions({ pool, excluded, automatic }) {
  const manual = pool.filter(({ relative }) => excluded.has(relative)).map((file) => ({ ...file, manual: true }));
  return [...manual, ...automatic.filter(({ relative }) => !excluded.has(relative))];
}

function blockedIn({ pool, excluded }, paths) {
  return pool.filter(({ relative, path }) => paths.has(path) && !excluded.has(relative)).length;
}

// Why the proposal cannot be sent.
export function blockedLines(state) {
  const secrets = blockedIn(state, state.secrets);
  const links = blockedIn(state, state.links);
  return [
    secrets && `Publication blocked: ${secrets} file(s) may contain secrets.`,
    links && `Publication blocked: ${links} file(s) contain external links.`,
  ].filter(Boolean);
}

// What is wrong with the whole proposal is only known for the files that were reviewed.
export const problemOf = ({ problem, excluded, reviewed }) => (excluded === reviewed ? problem : undefined);

export const canContinue = (state) => !blockedLines(state).length && !problemOf(state);

const changeSigns = { add: '+', modify: '~', delete: '−' };

export function fileSign({ secrets, links, excluded }, { relative, path, change }) {
  if (excluded.has(relative)) return '○';
  if (secrets.has(path) || links.has(path)) return '!';
  return changeSigns[change] ?? '✓';
}

const identity = ({ repository, baseBranch, base, pushRepository, visibility, plannedFork }) =>
  JSON.stringify([repository, baseBranch, base, pushRepository, visibility, plannedFork]);
const filesIdentity = (files) =>
  JSON.stringify(
    files.map(({ path, digest, executable, change }) => [path, digest, Boolean(executable), change]).sort(),
  );

// Whether a new review is about what the user read: the same destination, and the same files but the ones left out since.
export function sameProposal({ pool, excluded, proposal }, next) {
  const read = pool.filter(({ relative }) => !excluded.has(relative)).map(({ path }) => path);
  const before = proposal.review.files.filter(({ path }) => read.includes(path));
  return (
    before.length === read.length &&
    identity(proposal.review) === identity(next.review) &&
    filesIdentity(before) === filesIdentity(next.review.files)
  );
}

// The files that match a search, as lines of a list.
export function foundFiles(state, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = ({ path, source }) => words.every((word) => `${path}\n${source}`.toLowerCase().includes(word));
  return state.pool.filter(matches).map((file) => {
    const { relative, change } = file;
    const directory = directoryOf(relative);
    return {
      key: relative,
      label: `${fileSign(state, file)} ${change ? `${change.toUpperCase()} ` : ''}${relative.slice(directory.length)}`,
      detail: directory.slice(0, -1) || undefined,
    };
  });
}

export const treeOf = (files) => treeRows(files.map(({ relative }) => relative));

export function moveInTree(state, rows, step) {
  return { cursor: nextFile(rows, state.cursor ?? state.opened, step), treeOffset: undefined };
}

export function scrollTree(state, rows, height, step) {
  const start = treeStart(rows, state.cursor ?? state.opened, height, state.treeOffset);
  return { treeOffset: Math.max(0, Math.min(start + step * 3, Math.max(0, rows.length - height))) };
}

export function targetLines({ proposal, message }) {
  const { request, review } = proposal;
  const { catalog, push } = repositoryLabel(review);
  return {
    published: `Published: ${request.id} · ${catalog}`,
    source: request.mode === 'installed' ? `Source path: ${request.destination}` : undefined,
    base: `Base: ${review.baseBranch} @ ${review.base}`,
    push: `Push: ${push} · ${review.visibility}${review.plannedFork ? ' · creates fork' : ''}`,
    message,
  };
}

const counted = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

// What the last question tells about the proposal.
export function publicationLines({ proposal, title }) {
  const { request, review } = proposal;
  const { catalog } = repositoryLabel(review);
  const deletions = review.files.filter(({ change }) => change === 'delete').length;
  const count =
    request.mode === 'installed'
      ? [
          `Source: ${request.destination}`,
          `${counted(review.files.length, 'file change')} · ${counted(deletions, 'deletion')}`,
        ]
      : [`${review.files.length} files will be sent to GitHub.`];
  return [`Catalog: ${catalog} · ${review.baseBranch}`, targetLines({ proposal }).push, title, ...count];
}

const longest = { title: 256, body: 65_536 };

export function editText(state, transform) {
  const field = state.editor;
  return { [field]: transform(state[field]).slice(0, longest[field]) };
}

export function shownFile(state, file, width) {
  const change = file.change ? `${file.change.toUpperCase()} ` : '';
  const sign = state.excluded.has(file.relative) ? '○' : fileSign(state, { ...file, change: undefined });
  return `${fitText(`${sign} ${change}${file.path}`, width)} ▾`;
}

// The rows of the title of the dashboard, above the page.
export const titleRows = 5;

// The columns and rows of the text of each part.
export function reviewSizes({ columns, rows }, state) {
  const width = columns - 6;
  const notes =
    Number(state.secrets.size + state.links.size > 0) +
    2 * Number(Boolean(state.problem)) +
    2 * Number(Boolean(state.message));
  const tree = Math.floor(width * 0.38);
  return {
    width,
    files: rows - titleRows - 26 - Math.max(0, notes - 1),
    details: 7,
    excluded: rows - titleRows - 17,
    tree,
    source: width - tree - 1,
  };
}
