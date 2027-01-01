import { createElement as h, useEffect, useState } from 'react';

import { Busy } from '../dashboard/dialog.js';
import { PluginReview } from './review.js';
import { failureText } from './texts.js';

function useFlow(run, wording, onCancel) {
  const [step, setStep] = useState({ message: wording.preparing });
  useEffect(() => {
    let open = true;
    const show = (next) => {
      if (open) setStep(next);
    };
    let asked = 0;
    const host = {
      wait: (message) => show({ message }),
      ask(question) {
        asked += 1;
        return new Promise((answer) => show({ question, answer, asked }));
      },
    };
    void Promise.resolve(run(host))
      .catch((error) => ({ title: wording.failed, lines: [failureText(error)], ok: false }))
      .then((result) => (result ? show({ result }) : open && onCancel()));
    return () => {
      open = false;
    };
    // One flow for the life of the component.
  }, []);
  return step;
}

// Runs a change from its preparation to its result. `run` gets what shows a wait and what asks a question, and gives
// the result dialog, or nothing when a question was refused. `onCancel` follows a refusal, and `onClose` the result.
export function ActionFlow({ run, wording, onCancel, onClose }) {
  const { message, question, answer, asked, result } = useFlow(run, wording, onCancel);
  const { panel, exits, interval } = wording;
  if (message) return h(Busy, { interval }, message);
  if (result) {
    const { title, lines, ok } = result;
    return h(PluginReview, { title, lines, tone: ok ? 'success' : 'danger', panel, exits, onClose });
  }
  return h(PluginReview, {
    // Another question, even with the same title. Its buttons change sides, and the first one has them away from those of
    // the options before it: the second click of a double click must not find one there.
    key: asked,
    right: asked % 2 === 0,
    tone: 'warning',
    ...question,
    panel,
    exits,
    onAccept: () => answer(true),
    onClose: () => answer(false),
  });
}

// Reads the lists again after a change, and tells in its result when that fails.
export async function withRefresh(result, onApplied, failedTitle) {
  const problem = await onApplied?.();
  if (!problem) return result;
  const lines = [...result.lines, `Could not refresh inventory: ${problem.message}`];
  return { title: failedTitle, lines, ok: false };
}
