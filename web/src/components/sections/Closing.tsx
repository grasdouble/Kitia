import { Link } from '@tanstack/react-router';
import React from 'react';

import styles from './Closing.module.css';

export function Closing() {
  return (
    <section className={styles.section} id="workflow" aria-labelledby="closing-title">
      <div className={`shell ${styles.inner}`}>
        <div>
          <p className={styles.eyebrow}>
            <span aria-hidden="true" />
            Get started
          </p>
          <h2 id="closing-title">One install. Pick how you work.</h2>
          <p className={styles.requirement}>Requires Node.js 26 or newer.</p>
        </div>
        <div className={styles.actions}>
          <code className={styles.install}>npm install --global @grasdouble/kitia</code>
          <Link className={styles.button} to="/docs" hash="install" data-ga-event="closing_get_started">
            Read the setup guide <span aria-hidden="true">→</span>
          </Link>
        </div>
      </div>
    </section>
  );
}
