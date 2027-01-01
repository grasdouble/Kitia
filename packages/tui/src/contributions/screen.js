import { useInput } from 'ink';
import { createElement as h, Fragment } from 'react';

import { usePastedText } from '../dashboard/dialog-keys.js';
import { Busy, useDialogCancel } from '../dashboard/dialog.js';
import { useBlockNavigation, usePageTopChange } from '../dashboard/primitives.js';
import { useTerminalSize } from '../dashboard/size-gate.js';
import { useContribution } from './flow.js';
import { titleRows } from './model.js';
import { reviewKey, writesText } from './review-keys.js';
import { ReviewScreen, SendingScreen, SubmittedScreen, useReviewView } from './review.js';
import { setupKey, SetupScreen } from './setup.js';

function ReviewStep({ request, state, flow }) {
  const { review } = state;
  const view = useReviewView(review, useTerminalSize());
  useInput((input, key) => reviewKey(input, key, { review, view, flow }), { isActive: !state.waiting });
  usePastedText((text) => reviewKey(text, {}, { review, view, flow }), {
    isActive: !state.waiting && writesText(review),
  });
  const sending = state.waiting?.sending;
  return sending ? h(SendingScreen, { review, sending }) : h(ReviewScreen, { request, review, view, flow });
}

function SetupStep({ request, state, flow }) {
  useInput((input, key) => setupKey(input, key, state, flow.setup), { isActive: !state.waiting });
  return h(SetupScreen, { request, state, act: flow.setup });
}

function SubmittedStep({ request, state, onBack }) {
  useInput((_input, key) => {
    if (key.return || key.escape) onBack();
  });
  return h(SubmittedScreen, { request, url: state.submittedUrl, onClose: onBack });
}

function stepOf({ submittedUrl, review }) {
  if (submittedUrl) return SubmittedStep;
  return review ? ReviewStep : SetupStep;
}

// Proposes a local artifact, or the changes of an installed one, to the repository of a catalog.
export function ContributionScreen({ actions, request, onBack }) {
  useBlockNavigation(true);
  usePageTopChange(titleRows);
  const { state, flow } = useContribution({ actions, request, onBack });
  const { waiting } = state;
  // A contribution that is being sent cannot be left.
  const leave = waiting?.sending ? undefined : onBack;
  useDialogCancel(leave);
  useInput(
    (_input, key) => {
      if (key.escape) leave?.();
    },
    { isActive: Boolean(waiting) },
  );
  return h(
    Fragment,
    null,
    h(stepOf(state), { request, state, flow, onBack }),
    // The last question tells itself that it is sending.
    waiting && !waiting.sending ? h(Busy, { centered: true }, waiting) : null,
  );
}
