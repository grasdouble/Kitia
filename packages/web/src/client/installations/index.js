import { createInstallationReview } from '@grasdouble/kitia-react-ui/installations';
import { createElement, useEffect, useState } from 'react';

const routePath = '/api/installations';
const InstallationReview = createInstallationReview({
  Section: 'section',
  Heading: 'h2',
  Detail: ({ label, value }) => createElement('p', null, `${label}: ${value}`),
  List: ({ label, children }) => createElement('ul', { 'aria-label': label }, children),
  File: ({ path }) => createElement('li', null, path),
  Finding: ({ finding }) => createElement('li', null, `${finding.path}:${finding.line} ${finding.message}`),
  Outcome: ({ outcome }) =>
    createElement(
      'li',
      null,
      `${outcome.client} ${outcome.effectiveScope ?? outcome.scope}: ${outcome.ok ? 'Complete' : typeof outcome.error === 'string' ? outcome.error : outcome.error.message}`,
    ),
  Notice: ({ role, children }) => createElement('p', { role }, children),
  Actions: ({ children }) => createElement('nav', { 'aria-label': 'Installation actions' }, children),
  Action: ({ label, onActivate }) => createElement('button', { type: 'button', onClick: onActivate }, label),
  State: () => null,
});

async function post(fetcher, body) {
  const response = await fetcher(routePath, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), { status: response.status });
  return result;
}

export async function reviewInstallation(request, fetcher = globalThis.fetch) {
  return post(fetcher, request);
}

export async function applyInstallation(token, fetcher = globalThis.fetch) {
  return post(fetcher, { phase: 'apply', token, consent: true });
}

export async function cancelInstallation(token, fetcher = globalThis.fetch) {
  const response = await fetcher(routePath, {
    method: 'DELETE',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token }),
  });
  return response.ok;
}

export function createInstallationFlow({ request, fetcher = globalThis.fetch, onComplete, onError }) {
  let currentToken;
  return {
    async review() {
      const reviewed = await reviewInstallation(request, fetcher);
      currentToken = reviewed.token;
      return { ...reviewed, phase: 'ready', onConfirm: this.confirm, onCancel: this.cancel };
    },
    async confirm() {
      try {
        const result = await applyInstallation(currentToken, fetcher);
        currentToken = undefined;
        onComplete?.(result);
        return result;
      } catch (error) {
        onError?.(error);
        throw error;
      }
    },
    async cancel() {
      if (currentToken) await cancelInstallation(currentToken, fetcher);
      currentToken = undefined;
    },
  };
}

async function reviewLifecycle(request, fetcher, setState) {
  setState({ phase: 'reviewing' });
  try {
    const review = await reviewInstallation(request, fetcher);
    setState({ phase: 'ready', review, token: review.token });
  } catch (error) {
    setState({ phase: 'failed', message: error.message, recoverable: true });
  }
}

async function confirmLifecycle(state, fetcher, setState, onComplete, onError) {
  setState({ ...state, phase: 'applying' });
  try {
    const result = await applyInstallation(state.token, fetcher);
    const outcomes = Array.isArray(result.result) ? result.result : undefined;
    const retryTargets =
      outcomes?.filter((outcome) => !outcome.ok).map(({ client, scope }) => ({ client, scope })) ?? [];
    const failed = retryTargets.length > 0;
    const next = {
      phase: failed ? 'failed' : 'complete',
      review: state.review,
      outcomes,
      retryTargets,
      recoverable: failed,
      message: failed ? 'One or more native client operations failed.' : undefined,
    };
    setState(next);
    onComplete?.(result);
  } catch (error) {
    setState({ ...state, phase: 'failed', message: error.message, recoverable: error.status === 409 });
    onError?.(error);
  }
}

function retryInstallation(request, state, fetcher, setState) {
  const retryRequest = state.retryTargets ? { ...request, targets: state.retryTargets } : request;
  return reviewLifecycle(retryRequest, fetcher, setState);
}

async function cancelLifecycle(token, fetcher, onClose, onError) {
  try {
    if (token) await cancelInstallation(token, fetcher);
  } catch (error) {
    onError?.(error);
  } finally {
    onClose?.();
  }
}

function CatalogInstallationAction({ request, fetcher, onComplete, onError, onClose }) {
  const [state, setState] = useState({ phase: 'reviewing' });
  useEffect(() => {
    reviewLifecycle(request, fetcher, setState);
  }, [request, fetcher]);

  return createElement(InstallationReview, {
    ...request,
    ...state.review,
    operation: request.operation,
    resource: state.review?.resource ?? request.resource,
    scope: state.review?.scope ?? request.scope,
    paths: state.review?.paths ?? [],
    outcomes: state.outcomes,
    phase: state.phase,
    message: state.message,
    recoverable: state.recoverable,
    onConfirm: () => confirmLifecycle(state, fetcher, setState, onComplete, onError),
    onRetry: () => retryInstallation(request, state, fetcher, setState),
    onCancel: () => cancelLifecycle(state.token, fetcher, onClose, onError),
    onClose,
  });
}

export function renderCatalogInstallationAction(props) {
  return createElement(CatalogInstallationAction, props);
}

export function renderInstallationReview(props) {
  return createElement(InstallationReview, props);
}
