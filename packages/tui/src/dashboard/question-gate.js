import { useContext, useLayoutEffect, useState } from 'react';

import { useKeyboardOwner } from './ownership.js';
import { useReceivedInput } from './pointer.js';
import { LoadingVisible } from './primitives.js';
import { DrawnFrames } from './settled-frames.js';

// Keeps a question that follows a wait or another question from being answered by what was typed or clicked before it was
// drawn. `question` names the one that is asked, and is undefined during a wait. A dialog that opens on its question takes
// its answers at once. What comes after the frame is an answer, however soon.
export function useQuestionGate(question) {
  const [opened, setOpened] = useState(question);
  const open = question !== undefined && opened === question;
  // Any LOADING hides the dialog.
  const covered = useContext(LoadingVisible);
  const frames = useContext(DrawnFrames);
  const received = useReceivedInput();
  useLayoutEffect(() => {
    // The same question can come back after a wait.
    if (question === undefined) return setOpened(undefined);
    if (open || covered) return;
    let left = false;
    const show = () => !left && setOpened(question);
    // What the terminal already holds is read in the turn after the frame, then waits behind what came before.
    const forget = frames.next(() => setImmediate(() => received(show)));
    return () => {
      left = true;
      forget();
    };
  }, [covered, frames, open, question, received]);
  // Escape still leaves the question: it never confirms anything.
  useKeyboardOwner(!open, { handlesEscape: false, blocksClicks: true });
}
