import { useContext, useLayoutEffect, useState } from 'react';

import { useKeyboardOwner } from './ownership.js';
import { LoadingVisible } from './primitives.js';
import { ShownFrames } from './shown-frames.js';
import { TooSmall } from './size-gate.js';

// Keeps a question from being answered by what was typed or clicked before the user could see it. The buttons of every
// question use it: a new question mounts its own. What is sent once it is shown is an answer, however soon.
export function useQuestionGate() {
  const [open, setOpen] = useState(false);
  const tooSmall = useContext(TooSmall);
  // Any LOADING hides the dialog.
  const covered = useContext(LoadingVisible) || tooSmall;
  const frames = useContext(ShownFrames);
  useLayoutEffect(() => {
    if (open || covered) return;
    return frames.next(() => setOpen(true));
  }, [covered, frames, open]);
  // Escape still leaves the question: it never confirms anything.
  useKeyboardOwner(!open, { handlesEscape: false, blocksClicks: true, unseen: true });
}

// The same for a dialog whose keys and buttons are its own. One for each step, which its key names.
export function QuestionGate() {
  useQuestionGate();
  return null;
}
