import { AnimatedMascot } from '@grasdouble/kitia/src/presentation/animated-mascot.js';
import { Link } from '@tanstack/react-router';
import React from 'react';

import styles from './Brand.module.css';

export function Brand({ footer = false }: { footer?: boolean }) {
  return (
    <Link
      className={`${styles.brand}${footer ? ` ${styles.footerBrand}` : ''}`}
      to="/"
      hash="top"
      aria-label="Kitia home"
      data-ga-event={footer ? 'footer_home' : 'header_home'}
    >
      <AnimatedMascot src="/kitia-mascot.svg" />
      <span className={styles.wordmark}>
        kitia<span className={styles.period}>.</span>
      </span>
    </Link>
  );
}
