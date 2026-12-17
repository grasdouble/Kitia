import { useEffect, useState } from 'react';

import type { ResourceRevision } from '../../application/snapshot.js';
import { PageLoader } from './page-loader.js';
import { readSessionJson } from './session-api.js';

export function RevisionHistory({
  endpoint,
  catalogPin,
  token,
  onSelect,
  showVersions = false,
  actionLabel = 'Use revision',
}: {
  endpoint: string;
  catalogPin: string;
  token: string;
  onSelect: (sha: string) => void;
  showVersions?: boolean;
  actionLabel?: string;
}) {
  const [history, setHistory] = useState<(ResourceRevision & { versions?: string[] })[]>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    const controller = new AbortController();
    void readSessionJson<(ResourceRevision & { versions?: string[] })[]>(endpoint, token, controller.signal).then(
      setHistory,
      (failure: unknown) => {
        if (!controller.signal.aborted)
          setError(failure instanceof Error ? failure.message : 'Could not load revisions.');
      },
    );
    return () => controller.abort();
  }, [endpoint, token]);
  if (error) return <p role="alert">{error}</p>;
  if (!history) return <PageLoader label="Loading commit history…" variant="dialog" />;
  if (!history.length) return <p>No commits found for this resource path.</p>;
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th scope="col">Commit</th>
            <th scope="col">Date</th>
            <th scope="col">Subject</th>
            {showVersions ? <th scope="col">Declared versions</th> : null}
            <th scope="col">Action</th>
          </tr>
        </thead>
        <tbody>
          {history.map(({ sha, prefix, date, subject, versions }) => (
            <tr key={sha}>
              <th scope="row">
                <details>
                  <summary>
                    <code>{prefix}</code>
                    {sha === catalogPin ? ' · Catalog pin' : ''}
                  </summary>
                  <code>{sha}</code>
                </details>
              </th>
              <td>
                <time dateTime={date}>{date.slice(0, 10)}</time>
              </td>
              <td>{subject}</td>
              {showVersions ? <td>{versions?.join(' · ') || '—'}</td> : null}
              <td>
                <button type="button" aria-label={`${actionLabel} ${prefix}`} onClick={() => onSelect(sha)}>
                  {actionLabel}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
