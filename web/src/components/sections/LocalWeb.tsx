import React from 'react';

import pageScreenshot from '../../../assets/local-web.webp';

import styles from './InterfacePreview.module.css';
import localStyles from './LocalWeb.module.css';

export function LocalWeb() {
  return (
    <section className={`shell ${styles.section}`} id="local-web" aria-labelledby="local-web-title">
      <div className={styles.heading}>
        <p className={styles.eyebrow}>02 · Local web</p>
        <h2 id="local-web-title">Prefer a browser? Open the same dashboard there.</h2>
        <p>
          <code>kitia web</code> shows the terminal dashboard itself in a page: the same screens, keys, and mouse, over
          the same project. This is Kitia running on your machine, not an account or a hosted service.
        </p>
        <div className={localStyles.launch}>
          <span>From your project directory</span>
          <code>kitia web</code>
          <span>
            Opens a private page, best in a full-size window. Press <kbd>Ctrl+C</kbd> in the terminal to stop it.
          </span>
        </div>
      </div>
      <figure className={styles.figure}>
        <div className={styles.captureLabel}>
          <span>Kitia local web</span>
          <span>Sample data</span>
        </div>
        <a
          className={styles.imageLink}
          href={pageScreenshot}
          target="_blank"
          rel="noopener"
          aria-label="Open the full-size screenshot of the dashboard in a browser"
          data-ga-event="local_web_screenshot_open"
        >
          <img
            src={pageScreenshot}
            width={1200}
            height={940}
            loading="lazy"
            alt="Kitia's dashboard in a browser page, previewing an installed skill: its file tree, its audit report, and its numbered source."
          />
        </a>
        <figcaption>Preview and audit of an installed skill</figcaption>
      </figure>
    </section>
  );
}
