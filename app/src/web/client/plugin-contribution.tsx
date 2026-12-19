import { useState } from 'react';

import type { ContributionReview } from '../../application/contribution.js';
import type { PluginContributionRequest } from '../../core/plugins/contribution.js';
import { pluginClients, type NativeMarketplace } from '../../core/plugins/model.js';
import { ContributionFiles } from './contribution.js';
import { postSessionJson } from './session-api.js';
import { SessionDialog } from './session-dialog.js';

type Review = { ticket: string; review: ContributionReview };

export function PluginContributionDialog({
  token,
  marketplace,
  onClose,
}: {
  token: string;
  marketplace: NativeMarketplace;
  onClose: () => void;
}) {
  const [action, setAction] = useState<'add' | 'update'>('add');
  const [source, setSource] = useState('');
  const [destination, setDestination] = useState('');
  const [plugin, setPlugin] = useState('');
  const [proposal, setProposal] = useState<Review>();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [url, setUrl] = useState<string>();

  async function handle(operation: () => Promise<void>) {
    setBusy(true);
    setError(undefined);
    try {
      await operation();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not complete the plugin contribution.');
    } finally {
      setBusy(false);
    }
  }

  async function reviewFiles() {
    const request: PluginContributionRequest = {
      client: marketplace.client,
      marketplace: marketplace.name,
      source: source.trim(),
      ...(action === 'add' ? { action, destination: destination.trim() } : { action, plugin: plugin.trim() }),
    };
    const next = await postSessionJson<Review>('/api/plugins/contribution/review', token, request);
    setProposal(next);
    setTitle(next.review.title);
    setBody(next.review.body);
  }

  async function submit(ticket: string) {
    setProposal(undefined);
    const result = await postSessionJson<{ url: string }>('/api/plugins/contribution/submit', token, {
      ticket,
      title,
      body,
    });
    setUrl(result.url);
  }

  const review = proposal?.review;
  return (
    <SessionDialog
      title={url ? 'Contribution submitted' : 'Contribute plugin'}
      subtitle={`${marketplace.name} · ${pluginClients[marketplace.client]}`}
      closeLabel="Close"
      onClose={onClose}
      busy={busy}
    >
      {error ? <p role="alert">{error}</p> : null}
      {busy ? <p role="status">Preparing plugin contribution…</p> : null}
      {url ? (
        <p>
          <a href={url} target="_blank" rel="noreferrer">
            Open pull request
          </a>
        </p>
      ) : review && proposal ? (
        <div className="catalog-form contribution-review">
          <p>
            <strong>Editable package:</strong> {source}
          </p>
          <p>
            <strong>Package path:</strong> <code>{review.sourcePath}</code>
          </p>
          <p>
            <strong>Base:</strong> {review.repository} · {review.baseBranch} at <code>{review.baseCommit}</code>
          </p>
          <p>
            <strong>Push repository:</strong> {review.pushRepository} · {review.visibility}
            {review.createFork ? ' · fork will be created' : ''}
          </p>
          <ContributionFiles review={review} />
          {review.blocked.length ? (
            <p role="alert">
              Submission blocked: potential secrets detected in {review.blocked.join(', ')}. Remove them locally, then
              review again.
            </p>
          ) : null}
          <label>
            Pull request title{' '}
            <input disabled={busy} maxLength={256} value={title} onChange={(event) => setTitle(event.target.value)} />
          </label>
          <label>
            Pull request description{' '}
            <textarea
              disabled={busy}
              rows={6}
              maxLength={65_536}
              value={body}
              onChange={(event) => setBody(event.target.value)}
            />
          </label>
          <button
            type="button"
            disabled={busy || !title.trim() || Boolean(review.blocked.length)}
            onClick={() => void handle(() => submit(proposal.ticket))}
          >
            Create pull request
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setProposal(undefined);
              void handle(reviewFiles);
            }}
          >
            Refresh review
          </button>
          <button type="button" disabled={busy} onClick={() => setProposal(undefined)}>
            Edit proposal
          </button>
        </div>
      ) : (
        <form
          className="catalog-form"
          onSubmit={(event) => {
            event.preventDefault();
            void handle(reviewFiles);
          }}
        >
          <p>
            Review an intact editable package for the marketplace source repository. This does not install or activate
            anything.
          </p>
          <label>
            Proposal type{' '}
            <select
              disabled={busy}
              value={action}
              onChange={(event) => setAction(event.target.value === 'update' ? 'update' : 'add')}
            >
              <option value="add">Add a new plugin</option>
              <option value="update">Update an existing plugin</option>
            </select>
          </label>
          <label>
            Editable plugin directory{' '}
            <input
              required
              disabled={busy}
              maxLength={4096}
              placeholder="./my-plugin"
              value={source}
              onChange={(event) => setSource(event.target.value)}
            />
          </label>
          {action === 'add' ? (
            <label>
              New repository package path{' '}
              <input
                required
                disabled={busy}
                maxLength={512}
                placeholder="plugins/my-plugin"
                value={destination}
                onChange={(event) => setDestination(event.target.value)}
              />
            </label>
          ) : (
            <label>
              Existing marketplace plugin name{' '}
              <input
                required
                disabled={busy}
                maxLength={64}
                value={plugin}
                onChange={(event) => setPlugin(event.target.value)}
              />
            </label>
          )}
          <button type="submit" disabled={busy}>
            Review files
          </button>
        </form>
      )}
    </SessionDialog>
  );
}
