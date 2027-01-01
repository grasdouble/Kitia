import { Link } from '@tanstack/react-router';
import React from 'react';

import { contract } from './components/core/siteConstants';

import styles from './Documentation.module.css';

const groups = [
  {
    id: 'catalogs',
    title: 'Manage catalogs',
    intro: 'Catalogs index skills, agents, and instructions from GitHub repositories you choose.',
    commands: [
      [
        'kitia catalog add <name> <github-url>',
        'Add a repository as a catalog. For a preset, use anthropics, matt-pocock, blender-skills or github-awesome-copilot instead of a name and URL.',
      ],
      ['kitia catalog list', 'List configured catalogs.'],
      [
        'kitia catalog refresh <name>',
        'Rebuild one catalog index. Use --all in place of the name to refresh every catalog. This does not update your installed files.',
      ],
      [
        'kitia catalog import <file>',
        'Merge catalog definitions from a JSON file. Existing name and repository conflicts are skipped.',
      ],
      ['kitia catalog export <file>', 'Write catalog definitions to a JSON file that teammates or CI can import.'],
      ['kitia catalog remove <name>', 'Remove a catalog from discovery without removing installed resources.'],
    ],
  },
  {
    id: 'discovery',
    title: 'Find and inspect resources',
    intro:
      'List and search support --catalog, --kind, --tag, --status, --license, and --json. Resource kinds are skill, agent, instruction, and plugin.',
    commands: [
      ['kitia list --kind skill', 'List available skills, without a search query.'],
      [
        'kitia search "documentation" --catalog ai-kit',
        'Search a configured catalog. Use --json to get an array of results for scripts.',
      ],
      [
        'kitia show skill create-readme --catalog ai-kit',
        'Read metadata such as the description, license, and source.',
      ],
      [
        'kitia preview skill create-readme --catalog ai-kit',
        'Open the pinned source before installing. Add --audit for a pattern-based review; a clean result is not a guarantee of safety.',
      ],
      [
        'kitia versions skill create-readme --catalog ai-kit',
        'View recent commits that changed the resource entry file. Pass a commit SHA or prefix with --ref on a targeted install or update.',
      ],
    ],
  },
  {
    id: 'resources',
    title: 'Install, update, and uninstall',
    intro:
      'Run these commands from the project you want to manage. Select another project with --target <dir>, or use --scope user for skills and agents. Instructions are project-only. In a terminal, each command shows a review and asks for confirmation. Use --yes or -y to print the review and apply the change without asking; a script without a terminal needs it. Native plugins do not accept it: their changes are always confirmed in a terminal.',
    commands: [
      [
        'kitia install skill create-readme --catalog ai-kit',
        'Install the selected resource. Use --destination to choose where it goes; repeat the option to install to more than one destination.',
      ],
      [
        'kitia update skill create-readme --catalog ai-kit',
        'Update the selected installation. Run kitia update without an ID to update eligible resources in the selected scope.',
      ],
      [
        'kitia uninstall skill create-readme --catalog ai-kit',
        'Remove the selected installation. Review the paths first with --dry-run.',
      ],
      [
        'kitia install skill create-readme --catalog ai-kit --dry-run --json',
        'Get the proposed file changes in JSON without writing resource files. Update and uninstall support the same dry-run flags.',
      ],
    ],
  },
  {
    id: 'automation',
    title: 'Checks, CI, and sharing',
    intro:
      'In CI, install Kitia, import your catalog definitions, then run validation. Give the runner access to any private repositories you use. Read JSON fields and exit codes rather than terminal wording.',
    commands: [
      ['kitia validate', 'Run strict validation of all configured catalogs. A nonzero exit status can fail a CI job.'],
      [
        'kitia check --json',
        'Report installation health, including missing files and local changes. Exit status 0 means OK, 2 means attention is needed, and 1 means execution or arguments failed.',
      ],
      [
        'kitia doctor --json',
        'Diagnose the local environment without changing files. Add --network to include GitHub probes. JSON exit statuses match check.',
      ],
      [
        'kitia collection export team.json ai-kit:skill:create-readme',
        'Share pinned references to selected resources, without sharing their contents. Use --signing-key to sign the export when needed.',
      ],
      [
        'kitia collection import team.json',
        'Read and validate a collection without installing it. Use --trusted-key to verify a signed collection against an approved public key.',
      ],
    ],
  },
  {
    id: 'maintenance',
    title: 'Interfaces and maintenance',
    intro: 'Use the same Kitia installation for the dashboard, in a terminal or in a browser, and for scripts.',
    commands: [
      [
        'kitia dashboard',
        'Open the interactive terminal dashboard. Running kitia with no arguments does the same thing. It needs a terminal of at least 140 columns by 50 rows.',
      ],
      [
        'kitia web',
        'Show the same dashboard in a private browser page for the current project. Use --no-open to print the URL without opening it. Press Ctrl+C in the launch terminal to stop the session.',
      ],
      [
        'kitia self-update',
        'Update an eligible global npm or pnpm installation. It asks for confirmation unless you pass --yes.',
      ],
      [
        'kitia migrate',
        'Check inventory migration status without writing files. Use --apply to apply available migrations after reviewing the plan. Current inventories are skipped.',
      ],
      ['kitia --help', 'Print command syntax and available options.'],
    ],
  },
] as const;

const topics = [{ id: 'install', title: 'Install' }, { id: 'quick-start', title: 'Quick start' }, ...groups];

export function Documentation() {
  return (
    <main id="main" className={`shell ${styles.layout}`}>
      <header className={styles.hero}>
        <p>Kitia guides &amp; reference</p>
        <h1>Documentation</h1>
        <p>Install Kitia, try it with your first catalog, and find the commands you need for your project or CI.</p>
      </header>
      <nav className={styles.contents} aria-label="Documentation topics">
        <p>On this page</p>
        <ul>
          {topics.map(({ id, title }) => (
            <li key={id}>
              <Link to="/docs" hash={id}>
                {title}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className={styles.body}>
        <section id="install" aria-labelledby="install-title">
          <h2 id="install-title">Install Kitia</h2>
          <p>
            Use Node.js 26 or newer. Install globally with npm to make <code>kitia</code> available in your shell:
          </p>
          <pre>
            <code>{'npm install --global @grasdouble/kitia\nkitia --help'}</code>
          </pre>
          <p>
            For a one-off run without a global install, use <code>npx --yes @grasdouble/kitia --help</code> and replace{' '}
            <code>--help</code> with your command.
          </p>
          <p>
            Kitia reads catalogs and resources with Git. To contribute to a catalog, also install{' '}
            <a href="https://cli.github.com/">GitHub CLI</a> and sign in with <code>gh auth login</code>.
          </p>
        </section>
        <section id="quick-start" aria-labelledby="quick-start-title">
          <h2 id="quick-start-title">Try it in a project</h2>
          <p>
            In your project directory, connect the AI-Kit catalog, search for a skill, then preview its source and plan
            the install:
          </p>
          <pre>
            <code>
              {[
                'kitia catalog add ai-kit https://github.com/grasdouble/AI-Kit',
                'kitia search "documentation" --catalog ai-kit',
                'kitia preview skill create-readme --catalog ai-kit',
                'kitia install skill create-readme --catalog ai-kit --dry-run',
              ].join('\n')}
            </code>
          </pre>
          <p>
            Remove <code>--dry-run</code> when ready: Kitia shows a review and asks before it installs. To explore
            interactively, run <code>kitia</code> for the terminal dashboard or <code>kitia web</code> for the same
            dashboard in your browser.
          </p>
        </section>
        <section id="cli" aria-labelledby="cli-title">
          <h2 id="cli-title">CLI reference</h2>
          {groups.map(({ id, title, intro, commands }) => (
            <section className={styles.group} id={id} key={id} aria-labelledby={`${id}-title`}>
              <h3 id={`${id}-title`}>{title}</h3>
              <p>{intro}</p>
              <dl>
                {commands.map(([command, description]) => (
                  <div key={command}>
                    <dt>
                      <code>{command}</code>
                    </dt>
                    <dd>{description}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
          <p>
            For JSON schemas and compatibility guarantees, see the <a href={contract}>CLI compatibility contract</a>.
          </p>
        </section>
      </div>
    </main>
  );
}
