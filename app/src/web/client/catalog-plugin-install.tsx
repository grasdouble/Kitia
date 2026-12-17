import { useState } from 'react';

import {
  pluginClients,
  pluginReviewLines,
  pluginScopes,
  type CatalogPlugin,
  type PluginReview,
  type PluginResult,
  type PluginScope,
} from '../../core/plugins/model.js';
import { postSessionJson } from './session-api.js';
import { SessionDialog } from './session-dialog.js';

type Review = { ticket: string; review: PluginReview };
type Outcome = PluginResult & { ticket?: string; nextReview?: PluginReview };

export function CatalogPluginInstallDialog({
  plugin,
  token,
  onClose,
  onInstalled,
}: {
  plugin: CatalogPlugin;
  token: string;
  onClose: () => void;
  onInstalled: () => void;
}) {
  const scopeOptions = pluginScopes(plugin.client, 'install');
  const [selectedScope, setSelectedScope] = useState<PluginScope | undefined>(scopeOptions[0]);
  const [review, setReview] = useState<Review>();
  const [result, setResult] = useState<Outcome>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function prepare() {
    setBusy(true);
    setError(undefined);
    try {
      setReview(
        await postSessionJson<Review>('/api/plugins/review', token, {
          catalog: plugin.catalog,
          client: plugin.client,
          id: plugin.id,
          marketplace: plugin.marketplace,
          ...(selectedScope ? { scope: selectedScope } : {}),
        }),
      );
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not review the catalog plugin.');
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
      if (outcome.ticket && outcome.nextReview) {
        setReview({ ticket: outcome.ticket, review: outcome.nextReview });
      } else if (!outcome.ticket) {
        setReview(undefined);
        if (outcome.ok) onInstalled();
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not complete the plugin operation.');
    } finally {
      setBusy(false);
    }
  }

  const operation = review?.review.operation;
  const registrationCompleted = Boolean(result?.ok && operation === 'install');
  const finalResult = result && !result.ticket;

  return (
    <SessionDialog
      title={plugin.id}
      subtitle={`${pluginClients[plugin.client]} · ${plugin.marketplace}`}
      closeLabel="Cancel"
      busy={busy}
      onClose={onClose}
    >
      <p>{plugin.description || 'No description available.'}</p>
      <p>
        Catalog provenance:{' '}
        <code>
          {plugin.catalog} · {plugin.repository}@{plugin.ref}
        </code>
      </p>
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
          {scopeOptions.length ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setReview(undefined);
                setResult(undefined);
              }}
            >
              Change scope
            </button>
          ) : null}
          {registrationCompleted ? (
            <p role="status">Marketplace registration is complete. Confirm separately to install the plugin.</p>
          ) : null}
          <button type="button" disabled={busy} onClick={() => void apply(review.ticket)}>
            Confirm{' '}
            {review.review.operation === 'marketplace-add'
              ? 'marketplace registration'
              : review.review.client === 'copilot' &&
                  review.review.operation === 'install' &&
                  review.review.scope === 'project'
                ? 'project activation'
                : 'plugin installation'}
          </button>
        </>
      ) : finalResult ? null : (
        <>
          {scopeOptions.length ? (
            <fieldset className="install-options">
              <legend>{plugin.client === 'copilot' ? 'Activation scope' : 'Native install scope'}</legend>
              {scopeOptions.map((value) => (
                <label key={value}>
                  <input
                    type="radio"
                    name="catalog-plugin-scope"
                    checked={selectedScope === value}
                    onChange={() => setSelectedScope(value)}
                  />
                  {plugin.client === 'copilot' && value === 'project'
                    ? 'Project (repository activation)'
                    : value[0].toUpperCase() + value.slice(1)}
                </label>
              ))}
            </fieldset>
          ) : (
            <p>This native client does not accept a selectable scope.</p>
          )}
          <button type="button" disabled={busy} onClick={() => void prepare()}>
            {plugin.client === 'copilot' && selectedScope === 'project'
              ? 'Review project activation'
              : 'Review plugin installation'}
          </button>
        </>
      )}
      {finalResult ? (
        <button type="button" onClick={onClose}>
          Close
        </button>
      ) : null}
    </SessionDialog>
  );
}
