import { Link } from '@tanstack/react-router';
import React from 'react';

import workspaceScreenshot from '../../../assets/workspace-inventory-termless.webp';

import styles from './Hero.module.css';

export function Hero() {
  return (
    <section className={`shell ${styles.hero}`} id="top" aria-labelledby="hero-title">
      <div className={styles.copy}>
        <p className={styles.eyebrow}>
          <span className={styles.statusDot} aria-hidden="true" />
          An open-source resource manager
        </p>
        <h1 id="hero-title">
          Manage your AI resources <em>in the browser or terminal.</em>
        </h1>
        <p className={styles.intro}>
          Browse catalogs, inspect skills, agents, and instructions, and manage what is installed. Choose Kitia's local
          browser interface or terminal dashboard, and use the CLI for scripts and CI.
        </p>
        <div className={styles.actions}>
          <Link className={styles.primary} to="/" hash="local-web" data-ga-event="hero_explore_local_web">
            Explore the local web UI <span aria-hidden="true">↓</span>
          </Link>
          <Link className={styles.textLink} to="/" hash="dashboard" data-ga-event="hero_explore_dashboard">
            Terminal dashboard <span aria-hidden="true">↓</span>
          </Link>
        </div>
        <div className={styles.note}>
          <span aria-hidden="true">01</span>Metadata stays local. Resource bodies stay upstream.
        </div>
      </div>
      <figure className={styles.preview}>
        <div className={styles.productBar}>
          <span>
            <i aria-hidden="true" />
            kitia · workspace inventory
          </span>
          <span>demo data</span>
        </div>
        <a
          className={styles.imageLink}
          href={workspaceScreenshot}
          target="_blank"
          rel="noopener"
          aria-label="Open full-size Termless workspace inventory screenshot with demo data"
          data-ga-event="workspace_screenshot_open"
        >
          <img
            src={workspaceScreenshot}
            width={1036}
            height={788}
            alt="Termless xterm.js rendering of Kitia's actual Ink dashboard, showing project ask-matt selected beside the inventory rows for user grill-me and unmanaged herdr."
            fetchPriority="high"
          />
        </a>
        <figcaption>Interactive local terminal interface · demo inventory</figcaption>
      </figure>
    </section>
  );
}
