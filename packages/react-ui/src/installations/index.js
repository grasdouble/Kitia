import { createElement, useId } from 'react';

const operationLabels = { install: 'Install', update: 'Update', remove: 'Remove', uninstall: 'Remove' };
const phaseMessages = {
  ready: 'Review the details and confirm to continue.',
  reviewing: 'Preparing review…',
  applying: 'Applying reviewed changes…',
  complete: 'Operation completed.',
};

function renderFiles(List, File, paths) {
  return createElement(
    List,
    { label: 'Files in this operation' },
    paths.map((path) => createElement(File, { key: path, path })),
  );
}

function renderAudit(Detail, List, Finding, audit) {
  if (!audit) return null;
  const findings = audit.findings ?? [];
  return [
    createElement(Detail, {
      key: 'coverage',
      label: 'Audit coverage',
      value: audit.complete ? 'Complete' : 'Incomplete',
    }),
    createElement(Detail, { key: 'finding-count', label: 'Audit findings', value: String(findings.length) }),
    createElement(
      List,
      { key: 'findings', label: 'Audit finding details' },
      findings.map((finding, index) =>
        createElement(Finding, { key: `${finding.path}-${finding.line}-${index}`, finding }),
      ),
    ),
  ];
}

function renderOutcomes(List, Outcome, outcomes) {
  if (!outcomes?.length) return null;
  return createElement(
    List,
    { label: 'Client outcomes' },
    outcomes.map((outcome, index) =>
      createElement(Outcome, { key: `${outcome.client}-${outcome.scope}-${index}`, outcome }),
    ),
  );
}

function renderActions(Action, { phase, operation, recoverable, onConfirm, onRetry, onCancel, onClose }) {
  if (phase === 'ready') {
    return [
      createElement(Action, { key: 'confirm', label: operationLabels[operation], onActivate: onConfirm }),
      createElement(Action, { key: 'cancel', label: 'Cancel', onActivate: onCancel }),
    ];
  }
  if (phase === 'failed' && recoverable) {
    return [
      createElement(Action, { key: 'retry', label: 'Retry reviewed operation', onActivate: onRetry }),
      createElement(Action, { key: 'cancel', label: 'Cancel', onActivate: onCancel }),
    ];
  }
  if (phase === 'complete') return [createElement(Action, { key: 'close', label: 'Done', onActivate: onClose })];
  if (phase === 'failed') return [createElement(Action, { key: 'cancel', label: 'Close', onActivate: onClose })];
  return [];
}

function scopeLabel(operation, client, scope) {
  return operation === 'update' && client === 'copilot' ? 'Client-wide (shared Copilot profile)' : scope;
}

function renderClientDetail(Detail, resource, client) {
  if (resource.kind !== 'plugin') return null;
  return createElement(Detail, { label: 'Client', value: client });
}

function noticeRole(phase) {
  return phase === 'failed' ? 'alert' : 'status';
}

export function createInstallationReview(primitives) {
  const {
    Section,
    Heading,
    Detail,
    List,
    File,
    Finding = File,
    Outcome = Finding,
    Notice,
    Actions,
    Action,
    State,
  } = primitives;

  return function InstallationReview(props) {
    const headingId = `${useId()}-installation-review`;
    const { operation, resource, scope, paths = [], phase = 'ready', message, recoverable = false } = props;
    const label = operationLabels[operation];
    const title = `${label} ${resource.kind}: ${resource.id}`;
    const sourceRef = props.sourceRef ?? resource.sourceRef;
    const client = props.client ?? resource.client;
    const selectedScope = scopeLabel(operation, client, scope);
    const stateMessage = message ?? phaseMessages[phase] ?? 'Operation failed.';
    const actions = renderActions(Action, { ...props, operation });

    return createElement(
      Section,
      { 'aria-labelledby': headingId },
      createElement(Heading, { id: headingId }, `Review ${title}`),
      createElement(Detail, { label: 'Catalog', value: resource.catalog }),
      createElement(Detail, { label: 'Source', value: `${resource.sourceRepository}@${sourceRef}` }),
      createElement(Detail, { label: 'Scope', value: selectedScope }),
      renderClientDetail(Detail, resource, client),
      renderFiles(List, File, paths),
      renderAudit(Detail, List, Finding, props.audit),
      renderOutcomes(List, Outcome, props.outcomes),
      createElement(Notice, { role: noticeRole(phase) }, stateMessage),
      createElement(Actions, null, actions),
      createElement(State, { phase, recoverable }),
    );
  };
}
