import { Link } from '@tanstack/react-router';
import React from 'react';

import workspaceScreenshot from '../../../assets/terminal-inventory.webp';

import styles from './Hero.module.css';

export function Hero() {
  return (
    <section className={`shell ${styles.hero}`} id="top" aria-labelledby="hero-title">
      <div className={styles.copy}>
        <p className={styles.eyebrow}>
          <span className={styles.statusDot} aria-hidden="true" />
          Open-source package manager for AI resources
        </p>
        <h1 id="hero-title">
          Find and manage <em>skills, agents, and instructions.</em>
        </h1>
        <p className={styles.intro}>
          Kitia lets you browse the repositories you trust, preview what they publish, and install the resources you
          choose for tools like Claude Code and GitHub Copilot.
        </p>
        <div className={styles.actions}>
          <Link className={styles.primary} to="/demo" data-ga-event="hero_try_demo">
            Try the terminal demo <span aria-hidden="true">→</span>
          </Link>
          <Link className={styles.textLink} to="/" hash="workflow" data-ga-event="hero_get_started">
            Get started <span aria-hidden="true">↓</span>
          </Link>
        </div>
      </div>
      <figure className={styles.preview}>
        <div className={styles.productBar}>
          <span>
            <i aria-hidden="true" />
            kitia · installed resources
          </span>
          <span>sample data</span>
        </div>
        <a
          className={styles.imageLink}
          href={workspaceScreenshot}
          target="_blank"
          rel="noopener"
          aria-label="Open the full-size screenshot of the installed resources"
          data-ga-event="workspace_screenshot_open"
        >
          <img
            src={workspaceScreenshot}
            width={1200}
            height={940}
            alt="Kitia's terminal dashboard listing the resources installed for a user, with the details and the actions of a skill that has an update."
            fetchPriority="high"
          />
        </a>
        <figcaption>Terminal dashboard · installed resources</figcaption>
      </figure>
    </section>
  );
}
