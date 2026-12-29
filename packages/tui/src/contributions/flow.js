import { useEffect, useMemo, useRef, useState } from 'react';

import { exclusions, reviewState, sameProposal } from './model.js';
import { canReview, optionsOf } from './setup.js';

// The steps of a contribution, and what they ask the catalog and GitHub. No rendering here.

const nothing = { catalogs: [], copies: [] };
const unchosen = { catalog: 0, copy: -1, directory: -1 };
const only = (list) => (list.length === 1 ? 0 : -1);

function initialState() {
  return { options: nothing, directories: [], chosen: unchosen, field: 'catalog', message: '', waiting: undefined };
}

function optionsMessage({ copyWarning, copies, catalogs }, installed) {
  if (copyWarning) return copyWarning;
  if (installed && !copies.length) return 'No eligible local changes in any installed copy.';
  return catalogs.length ? '' : 'No contribution catalog is available.';
}

const messages = {
  'stale-review': 'The local source changed after review. Press Enter to review it again before retrying.',
  'no-local-changes': 'No eligible local changes to contribute. Check the selected copy and its exclusions.',
};

const messageOf = (error) => messages[error.code] ?? error.message;

async function readOptions(actions, request) {
  const installed = request.mode === 'installed';
  const options = await actions.options(request);
  const [catalog] = options.catalogs;
  const directories = options.sourcePath
    ? [options.sourcePath]
    : catalog
      ? await actions.directories(catalog.name, request.kind)
      : [];
  const copy = options.copyWarning ? -1 : only(options.copies);
  return {
    options,
    directories,
    chosen: { catalog: 0, copy, directory: only(directories) },
    message: optionsMessage(options, installed),
  };
}

function requestFor(request, { options, chosen, directories }, excluded) {
  const { mode, kind } = request;
  return {
    ...request,
    catalog: options.catalogs[chosen.catalog].name,
    copy: options.copies[chosen.copy],
    destination: directories[chosen.directory],
    ...(kind === 'skill' && excluded.size ? { exclude: [...excluded] } : {}),
    ...(mode === 'unmanaged' ? { keepProblems: true } : {}),
  };
}

async function readReview(actions, request, excluded) {
  // An agent or an instruction is its only file.
  if (request.kind !== 'skill' && excluded.size) throw Object.assign(new Error(), { code: 'no-local-changes' });
  const proposal = await actions.review(request, { keepBlocked: true });
  return { proposal: { ...proposal, request }, submission: proposal, details: await actions.describe(proposal) };
}

const changed = 'Files or destination changed. Review the updated proposal before continuing.';

// The state after a review. `confirm` is the second one, right before the last question.
function reviewed(review, { proposal, submission, details }, excluded, confirm) {
  const next = { ...reviewState(proposal, details, review, excluded), submission };
  if (!confirm) return { ...next, page: review?.page === 'excluded' ? 'excluded' : 'files' };
  const same = sameProposal(review, proposal);
  const ready = !proposal.review.findings.length;
  const kept = { page: review.page, textOffset: next.opened === review.opened ? review.textOffset : 0 };
  return { ...next, ...kept, confirming: ready && same, message: ready && !same ? changed : '' };
}

const merge = (before, next) => ({ ...before, ...(typeof next === 'function' ? next(before) : next) });

// Runs one question at a time. What an earlier one answers after the page moved on is ignored.
function createWait(set, fail) {
  let run = 0;
  const wait = async (waiting, work, settle) => {
    run += 1;
    const id = run;
    const finish = (apply, value) => {
      if (run !== id) return;
      set({ waiting: undefined });
      apply(value);
    };
    set({ waiting });
    try {
      finish(settle, await work());
    } catch (error) {
      finish(fail, error);
    }
  };
  const stop = () => {
    run += 1;
  };
  return { wait, stop };
}

function setupActions({ read, set, wait, actions, request }) {
  const chooseCatalog = (index) => {
    set(({ chosen }) => ({ directories: [], chosen: { ...chosen, directory: -1, catalog: index } }));
    wait(
      'Loading catalog directories…',
      () => actions.directories(read().options.catalogs[index].name, request.kind),
      (directories) => set(({ chosen }) => ({ directories, chosen: { ...chosen, directory: only(directories) } })),
    );
  };
  return {
    focus: (field) => set({ field, menu: undefined }),
    close: () => set({ menu: undefined }),
    toggle(field) {
      if (!optionsOf(read(), field).length) return;
      set(({ menu, chosen }) => ({
        field,
        menu: menu?.field === field ? undefined : { field, index: Math.max(0, chosen[field]) },
      }));
    },
    move: (step) =>
      set((state) => {
        const last = optionsOf(state, state.menu.field).length - 1;
        return { menu: { ...state.menu, index: Math.max(0, Math.min(last, state.menu.index + step)) } };
      }),
    choose(field, index) {
      const { chosen } = read();
      set({ menu: undefined });
      if (chosen[field] === index) return;
      // Another choice is another proposal.
      set({ chosen: { ...chosen, [field]: index }, left: undefined, message: '' });
      if (field === 'catalog') chooseCatalog(index);
    },
  };
}

function reviewActions({ read, set, setReview, wait, actions, request }) {
  const submitted = ({ submitted: sent, pullRequest, reason, message: problem }) => {
    if (sent) return set({ submittedUrl: pullRequest.url });
    const message = problem ?? messages[reason] ?? `The contribution was not submitted: ${reason}`;
    if (reason !== 'stale-review') return setReview({ message });
    set(({ review }) => ({ left: review, review: undefined, field: 'review', message }));
  };
  return {
    // Reads the files again. `confirm` then asks the last question, unless something changed.
    review(confirm) {
      const state = read();
      if (!canReview(state)) return;
      const before = state.review ?? state.left;
      const excluded = before?.excluded ?? new Set();
      wait(
        confirm ? 'Validating the proposal…' : 'Reviewing local files…',
        () => readReview(actions, requestFor(request, state, excluded), excluded),
        (result) => set({ message: '', review: reviewed(before, result, excluded, confirm) }),
      );
    },
    submit() {
      const { submission, title, body } = read().review;
      const sending = 'Submitting contribution…';
      setReview({ message: sending });
      wait({ sending }, () => actions.submit({ ...submission, title, body }, true), submitted);
    },
    back: () => set(({ review }) => ({ left: review, review: undefined, message: '' })),
  };
}

function createFlow({ read, setState, actions, request, onBack }) {
  const set = (next) => setState((before) => merge(before, next));
  const setReview = (next) => set(({ review }) => (review ? { review: merge(review, next) } : {}));
  const { wait, stop } = createWait(set, (error) => {
    set({ message: messageOf(error) });
    setReview({ message: messageOf(error) });
  });
  const context = { read, set, setReview, wait, actions, request };
  const load = () => {
    setState(initialState());
    wait('Loading contribution options…', () => readOptions(actions, request), set);
  };
  const review = reviewActions(context);
  const setup = { ...setupActions(context), leave: onBack, reload: load, review: () => review.review(false) };
  return { ...review, set: setReview, setup, load, stop };
}

export function useContribution({ actions, request, onBack }) {
  const [state, setState] = useState(initialState);
  const current = useRef(state);
  current.current = state;
  // Another function to leave with, which each render of the dashboard gives, is not another contribution.
  const leave = useRef(onBack);
  leave.current = onBack;
  const flow = useMemo(
    () => createFlow({ read: () => current.current, setState, actions, request, onBack: () => leave.current() }),
    [actions, request],
  );
  useEffect(() => {
    flow.load();
    return flow.stop;
  }, [flow]);
  return { state, flow };
}

// Leaves the opened file out of the proposal, or takes it back. A new artifact keeps its entry.
export function toggleFile(review, file) {
  const excluded = new Set(review.excluded);
  if (!excluded.delete(file.relative)) excluded.add(file.relative);
  return { excluded, message: '' };
}

// Takes back the marked exclusion, and opens its file.
export function includeFile(review) {
  const list = exclusions(review);
  const { relative, manual } = list[review.exclusion] ?? {};
  if (!manual) return {};
  const excluded = new Set(review.excluded);
  excluded.delete(relative);
  return {
    excluded,
    message: '',
    exclusion: Math.min(review.exclusion, Math.max(0, list.length - 2)),
    opened: relative,
    cursor: undefined,
    treeOffset: undefined,
    textOffset: 0,
  };
}
