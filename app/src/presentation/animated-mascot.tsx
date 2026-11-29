import React, { useEffect, useState } from 'react';

import { idleMascotPose, scheduleMascotAnimation } from './mascot.js';

export function AnimatedMascot({ src }: { src: string }) {
  const [{ activity, frame }, setPose] = useState(idleMascotPose);
  useEffect(() => {
    const preference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!preference) return;
    let stop: (() => void) | undefined;
    const update = () => {
      stop?.();
      if (preference.matches) {
        stop = undefined;
        setPose(idleMascotPose);
      } else {
        stop = scheduleMascotAnimation(setPose);
      }
    };
    update();
    preference.addEventListener('change', update);
    return () => {
      preference.removeEventListener('change', update);
      stop?.();
    };
  }, []);

  const drawing = activity === 'lick' || activity === 'scratch' ? `${activity}-${frame}` : activity;
  return (
    <svg width={40} height={40} viewBox="0 0 64 64" aria-hidden="true">
      <use href={`${src}#${drawing}`} />
    </svg>
  );
}
