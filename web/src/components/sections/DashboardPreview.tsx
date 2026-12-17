import { Link } from '@tanstack/react-router';
import React from 'react';

import catalogScreenshot from '../../../assets/catalog-browser-termless.webp';

import styles from './InterfacePreview.module.css';

export function DashboardPreview() {
  return (
    <section className={`shell ${styles.section}`} id="dashboard" aria-labelledby="screens-title">
      <div className={styles.heading}>
        <p className={styles.eyebrow}>01 · Interactive terminal (TUI)</p>
        <h2 id="screens-title">Start in the terminal.</h2>
        <p>
          Run <code>kitia</code> in your project to open the keyboard-driven dashboard. Use <kbd>I</kbd>, <kbd>B</kbd>,
          and
          <kbd>M</kbd> for Inventory, Catalog, and Marketplace; <kbd>G</kbd> opens contextual management. Try it here
          with sample data and no install.
        </p>
        <Link className={styles.demoLink} to="/demo" data-ga-event="dashboard_try_demo">
          Try the terminal demo <span aria-hidden="true">→</span>
        </Link>
      </div>
      <figure className={styles.figure}>
        <div className={styles.captureLabel}>
          <span>Kitia terminal dashboard</span>
          <span>Sample catalog</span>
        </div>
        <a
          className={styles.imageLink}
          href={catalogScreenshot}
          target="_blank"
          rel="noopener"
          aria-label="Open full-size Termless catalog browser screenshot with demo data"
          data-ga-event="catalog_screenshot_open"
        >
          <img
            src={catalogScreenshot}
            width={1036}
            height={788}
            alt="Catalog browser in Kitia's terminal dashboard, with search filters, resource results, and details for the selected skill."
            loading="lazy"
          />
        </a>
        <figcaption>
          <span>Catalog · demo data</span>
        </figcaption>
      </figure>
    </section>
  );
}
