const activities = ['lick', 'scratch', 'wink'] as const;

const between = (least: number, most: number) => least + Math.random() * (most - least);

/**
 * Calls `show` with the drawing of the cat, a symbol of kitia-mascot.svg: it sits, and does something for a moment every
 * ten to twenty seconds. Returns what stops it.
 */
export function scheduleMascot(show: (drawing: string) => void): () => void {
  let next: ReturnType<typeof setTimeout>;
  let frames: ReturnType<typeof setInterval> | undefined;
  const rest = () => {
    clearInterval(frames);
    show('idle');
    next = setTimeout(act, between(10_000, 20_000));
  };
  const act = () => {
    const activity = activities[Math.floor(Math.random() * activities.length)];
    if (activity === 'wink') {
      show(activity);
      next = setTimeout(rest, 180);
      return;
    }
    let frame = 0;
    show(`${activity}-${frame}`);
    frames = setInterval(() => {
      frame = 1 - frame;
      show(`${activity}-${frame}`);
    }, 300);
    next = setTimeout(rest, between(2000, 4000));
  };
  rest();
  return () => {
    clearTimeout(next);
    clearInterval(frames);
  };
}
