import { useCallback, useEffect, useRef, useState } from 'react';

import { sourceFailure } from '../source-inspection/preview.js';
import { blockedByAudit, progressText } from './texts.js';

// Runs a confirmed change. What is applied is the review made here, whose audit has been checked; nothing is written
// before that. No rendering here.

export async function reviewed({ actions, change, report }, force) {
  const { operation, payload } = change;
  const review = await actions.review({ ...payload, ...(force && { force }) }, report);
  if (!review.auditBlocked) return review;
  void actions.cancel({ token: review.token });
  throw blockedByAudit({ operation }, review.audit);
}

const apply = ({ actions, report }, { token }) => actions.apply({ token, confirmed: true }, report);

async function removeUnmanaged(run) {
  const review = await run.actions.confirmRemoval({ token: run.prepared, confirmed: true });
  await apply(run, review);
  return review;
}

async function perform(run) {
  if (run.change.operation === 'remove') return removeUnmanaged(run);
  const review = run.review ?? (await reviewed(run));
  await apply(run, review);
  return review;
}

function isLocalConflict({ change: { operation } }, { code, reviewConflict }) {
  return operation === 'update' && (reviewConflict || code === 'LOCAL_CONFLICT');
}

// A source that could not be read is named, as when it is previewed.
function readable({ resource, payload }, error) {
  if (!error.unreadSource) return error;
  return new Error(sourceFailure(resource, payload.ref, error), { cause: error });
}

// The step after a run: done, a conflict to decide on, or a failure. The review of a conflict holds the files as the
// user is told about them, so forcing it stops if one of them changes again.
async function runChange(run) {
  const failed = (error) => ({ phase: 'failed', error: readable(run.change, error) });
  const conflictOr = (error) => {
    if (!isLocalConflict(run, error)) return failed(error);
    return reviewed(run, true).then((review) => ({ phase: 'conflict', review }), failed);
  };
  return perform(run).then((review) => ({ phase: 'done', review }), conflictOr);
}

// The unmanaged files are reviewed before the first question: they are removed only if they are still the same after it.
// Leaving cancels the review, even one that has not ended. `settle` is only told of a review that is still wanted.
function usePreparedRemoval(actions, { operation, payload }, settle) {
  useEffect(() => {
    if (operation !== 'remove') return;
    let wanted = true;
    const tell = (result) => wanted && settle(result);
    const review = actions.reviewRemoval(payload);
    review.then(
      ({ token }) => tell({ token }),
      (error) => tell({ error }),
    );
    return () => {
      wanted = false;
      void review.then(actions.cancel).catch(() => {});
    };
  }, []);
}

// `step` is the check of the files, the question, the wait, the conflict or the failure to show. `confirm` goes on from
// a question.
export function useChange({ actions, change: requested, onDone, onFailed }) {
  const removes = requested.operation === 'remove';
  const [step, setStep] = useState({ phase: removes ? 'checking' : 'confirm' });
  const prepared = useRef(null);
  const show = (next) => {
    if (next.phase === 'failed') onFailed(next.error);
    setStep(next);
  };
  usePreparedRemoval(actions, requested, ({ token, error }) => {
    prepared.current = token;
    show(error ? { phase: 'failed', error } : { phase: 'confirm' });
  });
  const review = step.phase === 'conflict' ? step.review : undefined;
  const run = async () => {
    const report = (message) => setStep({ phase: 'running', message });
    report(progressText(requested));
    const next = await runChange({ actions, change: requested, review, prepared: prepared.current, report });
    if (next.phase === 'done') return onDone(next.review);
    show(next);
  };
  const confirm = () => {
    if (removes && step.phase === 'confirm') return setStep({ phase: 'final' });
    void run();
  };
  const abandon = useCallback(() => {
    if (review) void actions.cancel({ token: review.token });
  }, [actions, review]);
  return { step, confirm, abandon };
}
