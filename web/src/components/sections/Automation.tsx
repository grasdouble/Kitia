import { Link } from '@tanstack/react-router';
import React from 'react';

import styles from './Automation.module.css';

const commands = [
  [
    'Find resources from a script',
    'kitia search "documentation" --kind skill --json',
    'Get a JSON array of matching skills from your configured catalogs. Filter further by catalog, tag, or license.',
  ],
  [
    'Plan an install before writing files',
    'kitia install skill <id> --dry-run --json',
    'Review the planned paths and actions. Run without --dry-run when you are ready to install.',
  ],
  [
    'Validate catalogs in CI',
    'kitia validate',
    'Validate every configured catalog. A failed validation returns a nonzero exit status, so it can block a CI job.',
  ],
  [
    'Check what is installed',
    'kitia check --json',
    'Detect issues such as missing or locally modified files. Exit status 2 means attention is needed; 1 means the check failed to run successfully.',
  ],
];

export function Automation() {
  return (
    <section className={`shell ${styles.section}`} id="commands" aria-labelledby="commands-title">
      <div className={styles.heading}>
        <div>
          <p className={styles.eyebrow}>03 · Command line (CLI)</p>
          <h2 id="commands-title">Automate what you do twice.</h2>
        </div>
        <p>
          Run Kitia commands without opening a dashboard. Use exit codes to make CI decisions and JSON to work with
          results instead of parsing terminal output.
        </p>
      </div>
      <div className={styles.cards}>
        {commands.map(([label, command, description]) => (
          <article className={styles.card} key={label}>
            <h3>{label}</h3>
            <code>{command}</code>
            <p>{description}</p>
          </article>
        ))}
      </div>
      <p className={styles.ciNote}>
        On a fresh runner, install Kitia and load your sources first with{' '}
        <code>kitia catalog import catalogs.json</code>. Run validation before your project checks, and make sure the
        runner can access any private catalog repositories.
      </p>
      <Link className={styles.contract} to="/docs" hash="cli" data-ga-event="automation_cli_reference">
        Read the CLI reference <span aria-hidden="true">→</span>
      </Link>
    </section>
  );
}
