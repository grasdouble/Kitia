import { useEffect, useState } from 'react';

const sitting = ['       /\\_/\\', '      (=o.o=)', '      /:>^<:\\    )', '     / .| |. \\  /', '     \\__|_|__/_/'];
const licking = (paw) => ['       /\\_/\\', '      (=-.-=)', `      /: ${paw}( )   )`, '     / .| . \\  /', sitting[4]];
const poses = {
  idle: [sitting],
  wink: [[sitting[0], '      (=o.-=)', ...sitting.slice(2)]],
  lick: [licking('v'), licking('-')],
  scratch: [
    ['       /\\_/\\', '      (=o.-=)()', '      /:>^< /   )', '     / .| ./ \\ /', sitting[4]],
    ['       /\\_/\\ ()', '      (=o.-=) /', '      /:>^< /   )', '     / .| ./ \\ /', sitting[4]],
  ],
};
const activities = ['lick', 'scratch', 'wink'];
const winkTime = 180;
const frameTime = 300;

const between = (least, most) => least + Math.random() * (most - least);

// Calls `show` with the pose of the cat: it sits, and does something for a moment every ten to twenty seconds. Its timers
// never keep a process running, and a browser has none to release.
export function scheduleMascot(show) {
  let next;
  let frames;
  const wait = () => {
    next = setTimeout(act, between(10_000, 20_000));
    next.unref?.();
  };
  const act = () => {
    const activity = activities[Math.floor(Math.random() * activities.length)];
    let frame = 0;
    show(poses[activity][frame]);
    if (activity !== 'wink') {
      frames = setInterval(() => {
        frame = 1 - frame;
        show(poses[activity][frame]);
      }, frameTime);
      frames.unref?.();
    }
    next = setTimeout(rest, activity === 'wink' ? winkTime : between(2000, 4000));
    next.unref?.();
  };
  const rest = () => {
    clearInterval(frames);
    show(sitting);
    wait();
  };
  wait();
  return () => {
    clearTimeout(next);
    clearInterval(frames);
  };
}

export function useMascot() {
  const [pose, show] = useState(sitting);
  useEffect(() => scheduleMascot(show), []);
  return pose;
}
