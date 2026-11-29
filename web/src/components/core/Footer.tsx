import { Link } from '@tanstack/react-router';
import React from 'react';

import { Brand } from './Brand';
import { repo } from './siteConstants';

import styles from './Footer.module.css';

export function Footer() {
  return (
    <footer className={`shell ${styles.footer}`}>
      <Brand footer />
      <p>Interactive dashboard with CLI automation.</p>
      <div className={styles.links}>
        <a href="https://grasdouble.fr" aria-label="Visit grasdouble.fr" data-ga-event="footer_grasdouble">
          grasdouble.fr
        </a>
        <a href={repo} aria-label="Visit the Kitia GitHub repository" data-ga-event="footer_repository">
          Repository
        </a>
        <Link to="/docs" aria-label="Read the Kitia documentation" data-ga-event="footer_docs">
          Documentation
        </Link>
        <Link to="/changelog" aria-label="Read the Kitia changelog" data-ga-event="footer_changelog">
          Changelog
        </Link>
      </div>
      <span className={styles.copyright}>© {new Date().getFullYear()} Kitia</span>
    </footer>
  );
}
