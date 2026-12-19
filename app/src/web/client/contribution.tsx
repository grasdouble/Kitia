import { useEffect, useState, type ReactNode } from 'react';

import type {
  ContributionOptions,
  ContributionRequest,
  ContributionReview,
  ContributionSelector,
  ContributionSubmission,
} from '../../application/contribution.js';
import { postSessionJson, readSessionJson } from './session-api.js';
import { SessionDialog } from './session-dialog.js';

export function ContributionFiles({
  review,
  fileActions,
}: {
  review: ContributionReview;
  fileActions?: (file: ContributionReview['files'][number]) => ReactNode;
}) {
  return (
    <>
      <h3>Files</h3>
      <ul>
        {review.files.map((file) => (
          <li key={file.source}>
            {file.change ? `${file.change.toUpperCase()} ` : ''}
            {file.source} → {file.path}
            {file.change !== 'delete'
              ? ` (${file.size} bytes${file.executable ? ', executable' : ''}${file.sha256 ? ` · SHA-256 ${file.sha256}` : ''})`
              : ''}
            {file.patch !== undefined || file.text !== null ? (
              <details>
                <summary>{file.patch !== undefined ? 'Inspect change' : 'Inspect file'}</summary>
                <pre>{file.patch ?? file.text}</pre>
              </details>
            ) : review.blocked.includes(file.source) ? (
              <p>Text withheld because a potential secret was detected.</p>
            ) : (
              <p>
                {fileActions
                  ? 'Binary file; inspect size and hash above.'
                  : 'Text preview unavailable; inspect the file metadata above.'}
              </p>
            )}
            {fileActions?.(file)}
          </li>
        ))}
      </ul>
    </>
  );
}

function selectorParams({ scope, kind, id, installed, catalog }: ContributionSelector) {
  const params = new URLSearchParams({ scope, kind, id });
  if (installed) params.set('installed', 'true');
  if (catalog) params.set('catalog', catalog);
  return params;
}

type State =
  | { step: 'loading' }
  | { step: 'form'; options: ContributionOptions; destinations: string[] }
  | { step: 'review'; options: ContributionOptions; review: ContributionReview; destinations: string[] }
  | { step: 'stale'; options: ContributionOptions; message: string; destinations: string[] }
  | { step: 'sent'; url: string }
  | { step: 'error'; message: string };

export function ContributionDialog({
  selector,
  token,
  onClose,
}: {
  selector: ContributionSelector;
  token: string;
  onClose: () => void;
}) {
  const [state, setState] = useState<State>({ step: 'loading' });
  const [catalog, setCatalog] = useState('');
  const [copy, setCopy] = useState('');
  const [destination, setDestination] = useState('');
  const [exclude, setExclude] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [scan, setScan] = useState(0);
  const [error, setError] = useState<string>();

  useEffect(() => {
    const controller = new AbortController();
    readSessionJson<ContributionOptions>(
      `/api/contribution/options?${selectorParams(selector)}`,
      token,
      controller.signal,
    )
      .then((options) => {
        if (controller.signal.aborted) return;
        const initialCatalog = options.catalogs.length === 1 ? options.catalogs[0].name : '';
        const initialCopy = options.copies.length === 1 && !options.copyWarning ? options.copies[0] : '';
        setCatalog(initialCatalog);
        setCopy(initialCopy);
        if (options.sourcePath) {
          setDestination(options.sourcePath);
          setState({ step: 'form', options, destinations: [options.sourcePath] });
        } else if (initialCatalog && options.copies.length) void loadDestinations(initialCatalog, options);
        else setState({ step: 'form', options, destinations: [] });
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setState({ step: 'error', message: message(cause) });
      });
    return () => controller.abort();
  }, [selector.scope, selector.kind, selector.id, selector.installed, selector.catalog, token, scan]);

  function message(cause: unknown) {
    return cause instanceof Error ? cause.message : 'Could not prepare this contribution.';
  }

  async function loadDestinations(name: string, options: ContributionOptions) {
    setCatalog(name);
    setDestination('');
    setExclude([]);
    setError(undefined);
    if (!name) {
      setState({ step: 'form', options, destinations: [] });
      return;
    }
    setState({ step: 'loading' });
    try {
      const destinations = await readSessionJson<string[]>(
        `/api/contribution/destinations?${new URLSearchParams({ catalog: name, kind: selector.kind })}`,
        token,
        AbortSignal.timeout(90_000),
      );
      setDestination(destinations.length === 1 ? destinations[0] : '');
      setState({ step: 'form', options, destinations });
    } catch (cause) {
      setError(message(cause));
      setState({ step: 'form', options, destinations: [] });
    }
  }

  function makeRequest(exclusions = exclude): ContributionRequest {
    return { selector, catalog, copy, destination, exclude: exclusions };
  }

  async function review(exclusions = exclude) {
    setBusy(true);
    setError(undefined);
    try {
      const result = await postSessionJson<ContributionReview>('/api/contribution/review', token, {
        request: makeRequest(exclusions),
      });
      if (state.step === 'form') {
        setTitle(result.title);
        setBody(result.body);
      }
      setExclude(exclusions);
      const options =
        state.step === 'form' || state.step === 'review' || state.step === 'stale' ? state.options : undefined;
      if (!options) throw new Error('Contribution options are no longer available. Start a new review.');
      setState({ step: 'review', options, review: result, destinations });
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (state.step !== 'review' || state.review.blocked.length || state.review.problem) return;
    setBusy(true);
    setError(undefined);
    const submission: ContributionSubmission = { request: makeRequest(), stamp: state.review.stamp, title, body };
    try {
      const result = await postSessionJson<{ url: string }>('/api/contribution/submit', token, { submission });
      setState({ step: 'sent', url: result.url });
    } catch (cause) {
      const text = message(cause);
      if (text.startsWith('This review is stale.'))
        setState({ step: 'stale', options: state.options, message: text, destinations: state.destinations });
      else setError(text);
    } finally {
      setBusy(false);
    }
  }

  const options =
    state.step === 'form' || state.step === 'review' || state.step === 'stale' ? state.options : undefined;
  const destinations =
    state.step === 'form' || state.step === 'review' || state.step === 'stale' ? state.destinations : [];
  const titleText =
    state.step === 'sent'
      ? 'Contribution submitted'
      : selector.installed
        ? 'Propose local changes'
        : 'Contribute unmanaged resource';
  return (
    <SessionDialog
      title={titleText}
      subtitle={`${selector.scope} · ${selector.kind} · ${selector.id}`}
      closeLabel="Close"
      busy={busy}
      onClose={onClose}
    >
      {state.step === 'loading' ? <p role="status">Loading contribution options…</p> : null}
      {state.step === 'error' ? <p role="alert">{state.message}</p> : null}
      {selector.installed && (state.step === 'form' || state.step === 'error' || state.step === 'stale') ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setExclude([]);
            setError(undefined);
            setState({ step: 'loading' });
            setScan((attempt) => attempt + 1);
          }}
        >
          Scan installed copies again
        </button>
      ) : null}
      {error && state.step !== 'review' ? <p role="alert">{error}</p> : null}
      {state.step === 'sent' ? (
        <p role="status">
          Pull request created:{' '}
          <a href={state.url} target="_blank" rel="noreferrer">
            {state.url}
          </a>
        </p>
      ) : null}
      {options ? (
        <div className="catalog-form">
          {!options.catalogs.length ? <p>No GitHub catalog is available for contributions.</p> : null}
          {options.copyWarning ? <p role="alert">{options.copyWarning}</p> : null}
          {!options.copies.length && !options.copyWarning ? (
            <p>
              {options.sourcePath
                ? 'No eligible local changes in any installed copy.'
                : 'No contribution files are available for this resource.'}
            </p>
          ) : null}
          {options.catalogs.length && options.copies.length ? (
            <>
              <label>
                Catalog
                <select
                  disabled={busy || Boolean(options.sourcePath)}
                  value={catalog}
                  onChange={(event) => void loadDestinations(event.target.value, options)}
                >
                  <option value="">Select a catalog</option>
                  {options.catalogs.map((item) => (
                    <option key={item.name} value={item.name}>
                      {item.name} · {item.repository}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {options.sourcePath ? 'Changed local copy' : 'File to contribute'}
                <select
                  disabled={busy}
                  value={copy}
                  onChange={(event) => {
                    setCopy(event.target.value);
                    setExclude([]);
                    setError(undefined);
                    setState({ step: 'form', options, destinations });
                  }}
                >
                  <option value="">{options.sourcePath ? 'Select one changed copy' : 'Select a local copy'}</option>
                  {options.copies.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {options.sourcePath ? 'Recorded source path' : 'Repository directory'}
                <select
                  disabled={busy || !catalog || Boolean(options.sourcePath)}
                  value={destination}
                  onChange={(event) => {
                    setDestination(event.target.value);
                    setExclude([]);
                    setError(undefined);
                    setState({ step: 'form', options, destinations });
                  }}
                >
                  <option value="">Select a directory</option>
                  {destinations.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>
              {catalog && !destinations.length && !error ? (
                <p>No contribution destination is available in this catalog.</p>
              ) : null}
              <button type="button" disabled={busy || !catalog || !copy || !destination} onClick={() => void review()}>
                Review files
              </button>
            </>
          ) : null}
        </div>
      ) : null}
      {state.step === 'review' ? (
        <div className="catalog-form contribution-review">
          <p>
            <strong>Local resource:</strong> {selector.scope} · {selector.id}
          </p>
          <p>
            <strong>Published catalog:</strong> {state.review.id} · {state.review.repository}
          </p>
          <p>
            <strong>Base:</strong> {state.review.baseBranch} at <code>{state.review.baseCommit}</code>
          </p>
          <p>
            <strong>Push repository:</strong> {state.review.pushRepository} · {state.review.visibility}
            {state.review.createFork ? ' · fork will be created' : ''}
          </p>
          {state.review.sourcePath ? (
            <p>
              <strong>Source path:</strong> <code>{state.review.sourcePath}</code>
            </p>
          ) : null}
          <ContributionFiles
            review={state.review}
            fileActions={(file) =>
              options?.sourcePath || file.source !== copy ? (
                <button type="button" disabled={busy} onClick={() => void review([...exclude, file.source])}>
                  Exclude this optional file
                </button>
              ) : (
                <p>Required entry file</p>
              )
            }
          />
          {state.review.excluded.length ? <p>Excluded files: {state.review.excluded.join(', ')}</p> : null}
          {exclude.length ? (
            <ul>
              {exclude.map((source) => (
                <li key={source}>
                  {source}{' '}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void review(exclude.filter((item) => item !== source))}
                  >
                    Include again
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {state.review.blocked.length ? (
            <p role="alert">
              Submission blocked: potential secrets detected in {state.review.blocked.join(', ')}. Exclude optional
              files or remove the secret locally, then review again.
            </p>
          ) : null}
          {state.review.problem ? (
            <p role="alert">Catalog validation blocked submission: {state.review.problem}</p>
          ) : null}
          <label>
            Pull request title
            <input disabled={busy} maxLength={256} value={title} onChange={(event) => setTitle(event.target.value)} />
          </label>
          <label>
            Pull request description
            <textarea
              disabled={busy}
              rows={6}
              maxLength={65_536}
              value={body}
              onChange={(event) => setBody(event.target.value)}
            />
          </label>
          {error ? <p role="alert">{error}</p> : null}
          <button
            type="button"
            disabled={busy || !title.trim() || Boolean(state.review.blocked.length || state.review.problem)}
            onClick={() => void submit()}
          >
            Create pull request
          </button>
          <button type="button" disabled={busy} onClick={() => void review()}>
            Refresh review
          </button>
        </div>
      ) : null}
      {state.step === 'stale' ? (
        <div>
          <p role="alert">{state.message}</p>
          <button type="button" disabled={busy} onClick={() => void review()}>
            Refresh review before submitting
          </button>
        </div>
      ) : null}
    </SessionDialog>
  );
}
