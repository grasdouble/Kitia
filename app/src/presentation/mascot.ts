export const sittingCat = ['  /\\_/\\', ' (=o.o=)', ' /:>^<:\\    )', '/ .| |. \\  /', '\\__|_|__/_/'] as const;

const activities = ['lick', 'scratch', 'wink'] as const;
export type MascotActivity = 'idle' | (typeof activities)[number];
type MascotPose = { activity: MascotActivity; frame: number };

export const idleMascotPose: MascotPose = { activity: 'idle', frame: 0 };

export function scheduleMascotAnimation(onPose: (pose: MascotPose) => void): () => void {
  let activityTimer: ReturnType<typeof setTimeout>;
  let frameTimer: ReturnType<typeof setInterval> | undefined;
  function schedule() {
    activityTimer = setTimeout(
      () => {
        const activity = activities[Math.floor(Math.random() * activities.length)];
        onPose({ activity, frame: 0 });
        if (activity !== 'wink') {
          let frame = 0;
          frameTimer = setInterval(() => {
            frame = 1 - frame;
            onPose({ activity, frame });
          }, 300);
        }
        activityTimer = setTimeout(
          () => {
            clearInterval(frameTimer);
            frameTimer = undefined;
            onPose(idleMascotPose);
            schedule();
          },
          activity === 'wink' ? 180 : 2000 + Math.random() * 2000,
        );
      },
      10_000 + Math.random() * 10_000,
    );
  }
  schedule();
  return () => {
    clearTimeout(activityTimer);
    clearInterval(frameTimer);
  };
}
