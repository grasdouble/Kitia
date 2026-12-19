import { useState } from 'react';

import {
  pluginReviewLines,
  type PluginRequest,
  type PluginReview,
  type PluginResult,
} from '../../core/plugins/model.js';
import { postSessionJson } from './session-api.js';
import { SessionDialog } from './session-dialog.js';

type Review = { ticket: string; review: PluginReview };
type Outcome = PluginResult & { ticket?: string };

export function PluginActionDialog({
  request,
  token,
  onClose,
  onChanged,
}: {
  request: PluginRequest;
  token: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [review, setReview] = useState<Review>();
  const [result, setResult] = useState<Outcome>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function prepare() {
    setBusy(true);
    setError(undefined);
    try {
      setReview(await postSessionJson<Review>('/api/plugins/review', token, request));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not review the plugin action.');
    } finally {
      setBusy(false);
    }
  }

  async function apply(ticket: string) {
    setBusy(true);
    setError(undefined);
    try {
      const outcome = await postSessionJson<Outcome>('/api/plugins/apply', token, { ticket });
      setResult(outcome);
      if (!outcome.ticket) {
        setReview(undefined);
        if (outcome.ok) onChanged();
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not complete the plugin operation.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <SessionDialog
      title={`${request.operation}: ${request.target}`}
      subtitle={`${request.client} plugin management`}
      closeLabel="Cancel"
      busy={busy}
      onClose={onClose}
    >
      {error ? <p role="alert">{error}</p> : null}
      {result ? <p role={result.ok ? 'status' : 'alert'}>{result.message}</p> : null}
      {result?.approval && result.ticket ? (
        <>
          <p>Claude requested a separate approval for this exact command.</p>
          <pre className="plugin-native-command">{result.approval.command}</pre>
          <button type="button" disabled={busy} onClick={() => void apply(result.ticket!)}>
            Accept exact native command
          </button>
        </>
      ) : review ? (
        <>
          {pluginReviewLines(review.review).map((line, index) => (
            <p key={index}>{line}</p>
          ))}
          <button type="button" disabled={busy} onClick={() => void apply(review.ticket)}>
            Confirm {request.operation}
          </button>
        </>
      ) : result ? null : (
        <button type="button" disabled={busy} onClick={() => void prepare()}>
          Review action
        </button>
      )}
      {result && !result.ticket ? (
        <button type="button" onClick={onClose}>
          Close
        </button>
      ) : null}
    </SessionDialog>
  );
}
