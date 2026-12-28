import { createElement as h } from 'react';

import { ActionFlow, withRefresh } from './flow.js';
import { commandApproval, confirmation, failureText, registeredText, reportedText } from './texts.js';

// The registration the user has read before the installation needs no other question. One that is needed since does.
function questionFor(prompt, reviews, wording) {
  if (prompt.approval) return commandApproval(prompt, wording);
  const reviewed = reviews.some(({ operation, id, client }) => {
    const { source } = prompt;
    return (
      operation === 'marketplace-add' && prompt.operation === operation && id === source && client === prompt.client
    );
  });
  if (reviewed || prompt.operation !== 'marketplace-add') return undefined;
  return confirmation({ ...prompt, id: prompt.source, provenance: prompt.source });
}

function failed(wording, error) {
  return { title: wording.failed, lines: [failureText(error)], ok: false };
}

// The result dialog of a change.
function outcomeOf(outcome = {}, reviews, wording) {
  const registered = outcome.registeredMarketplace ? [registeredText(outcome)] : [];
  // The marketplace stays registered when the command of the client is refused afterwards.
  if (outcome.cancelled) return { title: wording.failed, lines: ['Installation cancelled.', ...registered] };
  if (outcome.error) {
    const { title, lines } = failed(wording, outcome.error);
    return { title, lines: [...lines, ...registered] };
  }
  return { title: wording.done(reviews.at(-1)), lines: [reportedText(outcome.result ?? outcome)], ok: true };
}

async function accepted(reviews, ask) {
  for (const [index, review] of reviews.entries()) if (!(await ask(confirmation(review, index > 0)))) return false;
  return true;
}

// Reviews a change, asks for each part of it, then applies it. Nothing changes before every question is accepted.
async function perform({ review, apply, onApplied }, wording, { ask, wait }) {
  wait(wording.preparing);
  const reviews = await review();
  if (!(await accepted(reviews, ask))) return undefined;
  wait(wording.applying);
  const confirm = async (prompt) => {
    const question = questionFor(prompt, reviews, wording);
    if (!question) return true;
    const answer = await ask(question);
    if (answer) wait(wording.applying);
    return answer;
  };
  const outcome = await apply(confirm).catch((error) => ({ error }));
  if (outcome?.cancelled && !outcome.registeredMarketplace) return undefined;
  return withRefresh(outcomeOf(outcome, reviews, wording), onApplied, wording.failed);
}

// `change` reads its own `review`, a list of what it does in order, and applies it with `apply`, which is given what
// answers the client meanwhile. `onApplied` follows, and gives the error of what it could not read again.
export function NativeChange({ change, wording, onCancel, onClose }) {
  return h(ActionFlow, { run: (host) => perform(change, wording, host), wording, onCancel, onClose });
}
