import { createContext } from 'react';

export const TitleMotion = createContext();

// Moves the colors of the title every `interval` milliseconds, until `rest` milliseconds pass without a `wake`. Each step
// is a whole frame to draw: a dashboard that nobody uses has no timer left here.
export function createTitleMotion({ interval = 60, rest = 5000 } = {}) {
  const steps = new Set();
  let moving;
  let resting;
  const move = () => steps.forEach((step) => step());
  function stop() {
    clearInterval(moving);
    clearTimeout(resting);
    moving = undefined;
  }
  return {
    wake() {
      clearTimeout(resting);
      resting = setTimeout(stop, rest);
      moving ??= setInterval(move, interval);
    },
    stop,
    // Calls `step` for each new color, until the returned function is called.
    follow(step) {
      steps.add(step);
      return () => {
        steps.delete(step);
      };
    },
  };
}
