import { useEffect, useState } from 'react';

// Only the changed lines are stored; each pose keeps the same layout footprint.
const poses = [
  { wait: 4500 },
  { wait: 200, face: '=o.-=' },
  { wait: 6000 },
  { wait: 300, face: '=-.-=', paws: ' /: v( ):\\  )' },
  { wait: 300, face: '=-.-=', paws: ' /: -( ):\\  )' },
  { wait: 300, face: '=-.-=', paws: ' /: v( ):\\  )' },
  { wait: 6000 },
  { wait: 300, face: '=o.-=', paws: ' /:>^< /    )' },
  { wait: 300, face: '=o.-=', paws: ' /:>^</     )' },
  { wait: 300, face: '=o.-=', paws: ' /:>^< /    )' },
];

export function useMascot(enabled) {
  const [pose, setPose] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const timer = setTimeout(() => setPose((index) => (index + 1) % poses.length), poses[pose].wait);
    timer.unref();
    return () => clearTimeout(timer);
  }, [enabled, pose]);
  return poses[enabled ? pose : 0];
}
