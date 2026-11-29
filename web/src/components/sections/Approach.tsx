import React from 'react';

import styles from './Approach.module.css';

const points = [
  ['Find it', 'Add a GitHub repository as a catalog and search what it publishes.'],
  ['Review it', 'Open the source files before installing. Catalog entries point to a specific commit.'],
  [
    'Keep track of it',
    'Install to the right project or user scope where supported, then see what is installed and manage it from your inventory.',
  ],
];

export function Approach() {
  return (
    <section className={styles.section} id="approach" aria-labelledby="approach-title">
      <div className={`shell ${styles.panel}`}>
        <div className={styles.copy}>
          <p className={styles.eyebrow}>
            <span aria-hidden="true" />
            How Kitia works
          </p>
          <h2 id="approach-title">
            From a GitHub repo <em>to your project.</em>
          </h2>
          <p className={styles.lede}>
            Say you find a skill that helps review pull requests. Instead of copying files by hand, use Kitia to check
            what the skill does, install it, and find it again when you need to update it.
          </p>
        </div>
        <dl className={styles.details}>
          {points.map(([term, detail]) => (
            <div key={term}>
              <dt>{term}</dt>
              <dd>{detail}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
