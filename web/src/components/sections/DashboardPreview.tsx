import { Link } from '@tanstack/react-router';
import React from 'react';

import catalogScreenshot from '../../../assets/terminal-add.webp';

import styles from './InterfacePreview.module.css';

export function DashboardPreview() {
  return (
    <section className={`shell ${styles.section}`} id="dashboard" aria-labelledby="screens-title">
      <div className={styles.heading}>
        <p className={styles.eyebrow}>01 · Interactive terminal (TUI)</p>
        <h2 id="screens-title">Start in the terminal.</h2>
        <p>
          Run <code>kitia</code> in your project to open the dashboard, and use your keyboard or your mouse.{' '}
          <kbd>I</kbd> and <kbd>M</kbd> switch between Catalog and Marketplace, <kbd>A</kbd> adds a resource, and{' '}
          <kbd>G</kbd> manages your sources. It needs 140 columns by 50 rows. Try it here with sample data and no
          install.
        </p>
        <Link className={styles.demoLink} to="/demo" data-ga-event="dashboard_try_demo">
          Try the terminal demo <span aria-hidden="true">→</span>
        </Link>
      </div>
      <figure className={styles.figure}>
        <div className={styles.captureLabel}>
          <span>Kitia terminal dashboard</span>
          <span>Sample data</span>
        </div>
        <a
          className={styles.imageLink}
          href={catalogScreenshot}
          target="_blank"
          rel="noopener"
          aria-label="Open the full-size screenshot of the Add page"
          data-ga-event="catalog_screenshot_open"
        >
          <img
            src={catalogScreenshot}
            width={1200}
            height={940}
            alt="The Add page of Kitia's terminal dashboard: search and filters over the resources of two catalogs, where each one is installed, and the details of the selected skill."
            loading="lazy"
          />
        </a>
        <figcaption>
          <span>Add from your catalogs</span>
        </figcaption>
      </figure>
    </section>
  );
}
