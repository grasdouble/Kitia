import { installCatalogPlugin, removeCatalogPlugin, updateCatalogPlugin } from '@grasdouble/kitia-application/plugins';
import { inspectSource } from '@grasdouble/kitia-application/source-inspection';
import { createStandaloneInstallations } from '@grasdouble/kitia-node-adapters/installations';
import { createInstallationReview } from '@grasdouble/kitia-react-ui/installations';
import { Box, Text, useInput } from 'ink';
import { createElement, useEffect, useState } from 'react';

const InstallationReview = createInstallationReview({
  Section: ({ children }) => createElement(Box, { flexDirection: 'column' }, children),
  Heading: ({ children }) => createElement(Text, { bold: true }, children),
  Detail: ({ label, value }) => createElement(Text, null, `${label}: ${value}`),
  List: ({ label, children }) =>
    createElement(Box, { flexDirection: 'column' }, createElement(Text, null, label), children),
  File: ({ path }) => createElement(Text, null, `  ${path}`),
  Finding: ({ finding }) => createElement(Text, null, `  ${finding.path}:${finding.line} ${finding.message}`),
  Outcome: ({ outcome }) =>
    createElement(
      Text,
      null,
      `  ${outcome.client} ${outcome.effectiveScope ?? outcome.scope}: ${outcome.ok ? 'Complete' : outcome.error.message}`,
    ),
  Notice: ({ children }) => createElement(Text, null, children),
  Actions: ({ children }) => createElement(Box, { gap: 2 }, children),
  Action: ({ label }) => createElement(Text, { inverse: true }, `[${label === 'Cancel' ? 'Cancel (q/Esc)' : label}]`),
  State: () => null,
});

function activationForPhase(props) {
  if (props.phase === 'ready') return props.onConfirm;
  if (props.phase === 'complete') return props.onClose;
  if (props.phase !== 'failed') return undefined;
  return props.recoverable ? props.onRetry : props.onClose;
}

function activate(props) {
  activationForPhase(props)?.();
}

function handleReviewInput(props, input, key) {
  if (key.escape || input === 'q') return (props.onCancel ?? props.onClose)?.();
  if (key.return) activate(props);
}

function InstallationReviewScreen(props) {
  useInput((input, key) => handleReviewInput(props, input, key));
  return createElement(InstallationReview, props);
}

export function renderInstallationReview(props) {
  return createElement(InstallationReviewScreen, props);
}

function CatalogInstallationAction({ lifecycle, request, onClose }) {
  const [state, setState] = useState({ phase: 'reviewing' });
  useEffect(() => {
    reviewInstallation(lifecycle, request, setState);
  }, [lifecycle, request]);

  const review = state.review;
  const props = {
    ...request,
    ...review,
    operation: request.operation,
    resource: request.resource,
    scope: review?.scope ?? request.scope,
    paths: review?.paths ?? review?.files?.map(({ path }) => path),
    outcomes: state.outcomes,
    phase: state.phase,
    message: state.message,
    recoverable: state.recoverable,
    onConfirm: () => applyInstallation(lifecycle, review, setState),
    onRetry: () =>
      reviewInstallation(
        lifecycle,
        state.retryTargets ? { ...request, targets: state.retryTargets } : request,
        setState,
      ),
    onCancel: onClose,
    onClose,
  };
  return createElement(InstallationReviewScreen, props);
}

async function reviewInstallation(lifecycle, request, setState) {
  setState({ phase: 'reviewing' });
  try {
    const review = await lifecycle.review({ ...request, audit: true });
    setState({ phase: 'ready', review });
  } catch (error) {
    setState({ phase: 'failed', message: error.message });
  }
}

async function applyInstallation(lifecycle, review, setState) {
  setState({ phase: 'applying', review });
  try {
    const outcomes = await lifecycle.applyReview(review);
    const retryTargets = Array.isArray(outcomes)
      ? outcomes.filter((outcome) => !outcome.ok).map(({ client, scope }) => ({ client, scope }))
      : [];
    const failed = retryTargets.length > 0;
    setState({
      phase: failed ? 'failed' : 'complete',
      review,
      outcomes,
      retryTargets,
      recoverable: failed,
      message: failed ? 'One or more native client operations failed.' : undefined,
    });
  } catch (error) {
    const recoverable = /changed since review/i.test(error.message);
    setState({ phase: 'failed', review, message: error.message, recoverable });
  }
}

export function renderCatalogInstallationAction({ lifecycle, request, onClose }) {
  return createElement(CatalogInstallationAction, { lifecycle, request, onClose });
}

export function createCatalogInstallationAction({ source }) {
  return createStandaloneInstallations({ source });
}

const pluginOperations = {
  install: installCatalogPlugin,
  update: updateCatalogPlugin,
  uninstall: removeCatalogPlugin,
};

export function createNativePluginInstallationAction({ sourceInspection, marketplaceClients }) {
  return {
    async review(request) {
      const review = await inspectSource(request.resource, {
        ref: request.resource.sourceRef,
        sourceInspection,
      });
      return {
        ...review,
        operation: request.operation,
        targets: request.targets,
        scope: request.targets.map(({ scope }) => scope).join(', '),
      };
    },
    applyReview(review) {
      const apply = pluginOperations[review.operation];
      if (!apply) throw new Error(`Unsupported native plugin operation: ${review.operation}`);
      return apply(review.resource, review, review.targets, {
        marketplaceClients,
        consent: true,
      });
    },
  };
}
