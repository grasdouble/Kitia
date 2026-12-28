import { useLayoutEffect } from 'react';

// A step such as LOADING, a dialog or the rows of a page is only drawn by the effects of the render that opens it. Ink
// draws the first render at once and the next one 34 ms later, so each change would show the bare page in between.

// How long a frame can wait for the effects that complete it.
const longest = 25;

// Calls `draw` once nothing has asked for a frame for a turn of the event loop, where React runs the pending effects.
export function settledFrames(draw) {
  let asked = false;
  let deadline;
  const settle = () => {
    if (asked && performance.now() < deadline) {
      asked = false;
      return void setImmediate(settle);
    }
    deadline = undefined;
    draw();
  };
  return () => {
    asked = true;
    if (deadline !== undefined) return;
    deadline = performance.now() + longest;
    setImmediate(settle);
  };
}

function rootOf(element) {
  return element.parentNode ? rootOf(element.parentNode) : element;
}

// Makes the Ink tree that holds `element` draw settled frames only.
export function useSettledFrames(element) {
  useLayoutEffect(() => {
    const root = rootOf(element.current);
    const draw = root.onRender;
    root.onRender = settledFrames(draw);
    return () => {
      root.onRender = draw;
    };
  }, [element]);
}
