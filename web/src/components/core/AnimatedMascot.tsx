import React, { useEffect, useState } from 'react';

import { scheduleMascot } from './mascot';

export function AnimatedMascot() {
  const [drawing, show] = useState('idle');
  useEffect(() => {
    const preference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!preference) return;
    let stop: (() => void) | undefined;
    const update = () => {
      stop?.();
      stop = preference.matches ? undefined : scheduleMascot(show);
      if (preference.matches) show('idle');
    };
    update();
    preference.addEventListener('change', update);
    return () => {
      preference.removeEventListener('change', update);
      stop?.();
    };
  }, []);
  return (
    <svg width={40} height={40} viewBox="0 0 64 64" aria-hidden="true">
      <use href={`/kitia-mascot.svg#${drawing}`} />
    </svg>
  );
}
