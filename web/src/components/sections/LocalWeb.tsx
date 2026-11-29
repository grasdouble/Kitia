import React from 'react';

import catalogScreenshot from '../../../assets/local-web-catalog.webp';

import styles from './InterfacePreview.module.css';
import localStyles from './LocalWeb.module.css';

export function LocalWeb() {
  return (
    <section className={`shell ${styles.section}`} id="local-web" aria-labelledby="local-web-title">
      <div className={styles.heading}>
        <p className={styles.eyebrow}>02 · Local web</p>
        <h2 id="local-web-title">Prefer a browser? Open the same workspace there.</h2>
        <p>
          Search the same catalogs, explore a skill's source tree, and manage your installed resources with a mouse.
          This is Kitia running on your machine, not an account or a hosted service.
        </p>
        <div className={localStyles.launch}>
          <span>From your project directory</span>
          <code>kitia web</code>
          <span>
            Opens a private browser session. Press <kbd>Ctrl+C</kbd> in the terminal to stop it.
          </span>
        </div>
      </div>
      <figure className={styles.figure}>
        <div className={styles.captureLabel}>
          <span>Kitia local web</span>
          <span>Sample catalog</span>
        </div>
        <a
          className={styles.imageLink}
          href={catalogScreenshot}
          target="_blank"
          rel="noopener"
          aria-label="Open full-size screenshot of Kitia’s local web interface"
          data-ga-event="local_web_screenshot_open"
        >
          <img
            src={catalogScreenshot}
            width={1280}
            height={900}
            loading="lazy"
            alt="Kitia's local web interface showing a catalog of skills, agents, and instructions, with details and actions for the selected plan-review skill."
          />
        </a>
        <figcaption>Browse resources · demo data</figcaption>
      </figure>
    </section>
  );
}
