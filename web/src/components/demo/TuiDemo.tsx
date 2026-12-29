import { Link } from '@tanstack/react-router';
import React, { useEffect, useRef, useState } from 'react';

import workspaceScreenshot from '../../../assets/terminal-inventory.webp';
import type { DemoTerminal } from './browserTerminal';

import styles from './TuiDemo.module.css';

type Phase = 'loading' | 'ready' | 'ended' | 'failed';

// The narrowest page that holds the 140 columns of the dashboard in the smallest legible font, beside a scrollbar.
const roomy = '(min-width: 768px)';

// For a tablet, whose keyboard has none of these keys.
const keys = [
  ['↑', '\u001b[A', 'Up arrow'],
  ['↓', '\u001b[B', 'Down arrow'],
  ['←', '\u001b[D', 'Left arrow'],
  ['→', '\u001b[C', 'Right arrow'],
  ['Enter', '\r', 'Enter'],
  ['Esc', '\u001b', 'Escape'],
  ['Tab', '\t', 'Tab'],
  ['PgUp', '\u001b[5~', 'Page Up'],
  ['PgDn', '\u001b[6~', 'Page Down'],
] as const;

function useRoomyPage() {
  const [matches, setMatches] = useState(() => window.matchMedia(roomy).matches);
  useEffect(() => {
    const query = window.matchMedia(roomy);
    const update = () => setMatches(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return matches;
}

function SmallScreen() {
  return (
    <figure className={styles.fallback}>
      <figcaption>
        <strong>This screen is too small for the live demo.</strong> The dashboard needs a terminal of 140 columns by 50
        rows. Open this page in a window at least 768 pixels wide to try it. Here is what it shows.
      </figcaption>
      <a href={workspaceScreenshot} target="_blank" rel="noopener" aria-label="Open the full-size dashboard screenshot">
        <img
          src={workspaceScreenshot}
          width={1200}
          height={940}
          alt="Kitia's terminal dashboard listing the resources installed for a user, with the details and the actions of a skill that has an update."
        />
      </a>
    </figure>
  );
}

function Overlay({ phase, error, onRestart }: { phase: Phase; error: string; onRestart: () => void }) {
  if (phase === 'ready') return null;
  if (phase === 'loading')
    return (
      <div className={styles.overlay} role="status">
        <p>Starting terminal…</p>
      </div>
    );
  const failed = phase === 'failed';
  return (
    <div className={styles.overlay} role={failed ? 'alert' : 'status'}>
      <h2>{failed ? 'The terminal stopped.' : 'Session ended.'}</h2>
      <p>{failed ? error : 'Restart to explore a fresh sample workspace.'}</p>
      <button type="button" onClick={onRestart}>
        {failed ? 'Try again' : 'Restart terminal'}
      </button>
    </div>
  );
}

function Playground({ hidden }: { hidden: boolean }) {
  const container = useRef<HTMLDivElement>(null);
  const terminal = useRef<DemoTerminal | null>(null);
  const [session, setSession] = useState(0);
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const settle = (next: Phase, cause?: unknown) => {
      if (signal.aborted) return;
      terminal.current = null;
      setError(cause instanceof Error ? cause.message : String(cause));
      setPhase(next);
    };
    setPhase('loading');
    import('./browserTerminal')
      .then(({ openDemo }) => {
        signal.throwIfAborted();
        return openDemo(container.current!, signal);
      })
      .then((opened) => {
        if (signal.aborted) return opened.ended;
        terminal.current = opened;
        setPhase('ready');
        return opened.ended;
      })
      .then(
        () => settle('ended'),
        (cause: unknown) => settle('failed', cause),
      );
    return () => {
      controller.abort();
      terminal.current = null;
    };
  }, [session]);

  const restart = () => setSession((value) => value + 1);
  const press = (value: string) => {
    terminal.current?.type(value);
    terminal.current?.focus();
  };

  return (
    <section className={styles.workspace} aria-label="Terminal dashboard playground" hidden={hidden}>
      <header className={styles.toolbar}>
        <span>
          kitia dashboard <span className={styles.demoLabel}>DEMO · SIMULATED DATA</span>
        </span>
        <div>
          <button type="button" disabled={phase !== 'ready'} onClick={() => terminal.current?.focus()}>
            Focus terminal
          </button>
          <button type="button" onClick={restart}>
            {phase === 'ended' ? 'Restart demo' : 'Reset demo'}
          </button>
        </div>
      </header>
      <div className={styles.screen}>
        <div
          ref={container}
          className={styles.terminal}
          role="group"
          aria-label="Kitia terminal"
          aria-describedby="terminal-instructions"
        />
        <Overlay phase={phase} error={error} onRestart={restart} />
      </div>
      <div className={styles.keyboard} role="group" aria-label="Terminal keyboard controls">
        {keys.map(([label, value, name]) => (
          <button
            key={name}
            type="button"
            aria-label={`Send ${name} to terminal`}
            disabled={phase !== 'ready'}
            onClick={() => press(value)}
          >
            {label}
          </button>
        ))}
      </div>
      <p id="terminal-instructions" className={styles.instructions}>
        Click in the terminal, then use your mouse or your keyboard: the shortcuts of each page are at its bottom. Press{' '}
        <kbd>?</kbd> for the guide and <kbd>q</kbd> to quit.
      </p>
    </section>
  );
}

export function TuiDemo() {
  const fits = useRoomyPage();
  // Nothing is loaded for a screen that never has room. A session survives a window that is narrow for a moment.
  const [started, setStarted] = useState(fits);
  if (fits && !started) setStarted(true);
  return (
    <main id="main" className={`shell ${styles.page}`}>
      <div className={styles.intro}>
        <div>
          <p className={styles.eyebrow}>The terminal dashboard · in your browser</p>
          <h1>Try the real interface.</h1>
          <p>This is the dashboard that kitia opens in a terminal, with the same screens, keys, and mouse.</p>
        </div>
        <Link to="/" hash="commands" data-ga-event="demo_install_cli">
          Get the CLI <span aria-hidden="true">↗</span>
        </Link>
      </div>
      <p className={styles.notice}>
        <strong>Nothing real happens here.</strong> The interface is real; the catalogs, files, plugin clients, and pull
        requests are samples in the memory of this page. Only copying is real: it writes to your clipboard. No security
        audit runs: Kitia blocks an installation without one, the demo does not. Reset or reload to start again.
      </p>
      {!fits && <SmallScreen />}
      {started && <Playground hidden={!fits} />}
    </main>
  );
}
