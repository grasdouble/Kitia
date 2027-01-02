import { Link, useRouterState } from '@tanstack/react-router';
import React from 'react';

import { Brand } from './Brand';
import { repo } from './siteConstants';

import styles from './Header.module.css';

const links = [
  ['Home', '/', 'Go to the home page'],
  ['Try demo', '/demo', 'Try the interactive dashboard demo'],
  ['Docs', '/docs', 'Read the Kitia documentation'],
  ['Changelog', '/changelog', 'Read the Kitia changelog'],
] as const;

export function Header() {
  const currentPath = useRouterState({
    select: (state) => state.location.pathname.replace(/\/+$/, '') || '/',
  });
  const [menuOpen, setMenuOpen] = React.useState(false);
  return (
    <header className={styles.header}>
      <nav className={`shell ${styles.nav}`} aria-label="Main navigation">
        <Brand />
        <div className={`${styles.links}${menuOpen ? ` ${styles.open}` : ''}`} id="primary-navigation">
          {links.map(([label, href, description]) => (
            <Link
              key={href}
              to={href}
              activeOptions={{ exact: true }}
              aria-label={description}
              aria-current={href === currentPath ? 'page' : undefined}
              onClick={() => setMenuOpen(false)}
            >
              {label}
            </Link>
          ))}
        </div>
        <a className={styles.github} href={repo} aria-label="Visit Kitia on GitHub">
          GitHub <span aria-hidden="true">↗</span>
        </a>
        <button
          className={styles.toggle}
          type="button"
          aria-controls="primary-navigation"
          aria-expanded={menuOpen}
          aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          onClick={() => setMenuOpen((open) => !open)}
        >
          <span />
          <span />
          <span />
        </button>
      </nav>
    </header>
  );
}
