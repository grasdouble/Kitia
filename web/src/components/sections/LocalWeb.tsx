import React from 'react';

import styles from './LocalWeb.module.css';

export function LocalWeb() {
  return (
    <section className={`shell ${styles.section}`} id="local-web" aria-labelledby="local-web-title">
      <div className={styles.heading}>
        <div>
          <p className={styles.eyebrow}>Local web interface</p>
          <h2 id="local-web-title">Manage resources in your browser.</h2>
          <p>
            Run this command from your project directory. Kitia starts a private session on your machine and opens it in
            your browser. If it doesn't open, use the URL printed in your terminal. Press <kbd>Ctrl+C</kbd> to stop.
          </p>
        </div>
        <div className={styles.launch}>
          <span>From your project directory</span>
          <code>kitia web</code>
        </div>
      </div>
      <div className={styles.features}>
        <article>
          <h3>Inventory</h3>
          <p>
            Start in User inventory or switch to Project. Search and filter installed resources, inspect their files and
            audit results, and update or uninstall tracked resources.
          </p>
        </article>
        <article>
          <h3>Browse resources</h3>
          <p>
            Search configured catalogs, explore pinned source files in a collapsible tree, and review available
            revisions before installing a skill, agent, or instruction.
          </p>
        </article>
        <article>
          <h3>Catalogs</h3>
          <p>
            Add a repository or preset, edit discovery rules, refresh indexes, and import or export catalog definitions.
          </p>
        </article>
      </div>
    </section>
  );
}
