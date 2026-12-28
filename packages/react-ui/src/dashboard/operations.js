import { createElement as h, useState } from 'react';

const destinations = {
  skill: ['standard', 'copilot', 'claude', 'mistral'],
  agent: ['copilot', 'claude'],
  instruction: ['copilot', 'claude'],
};

function choices(names) {
  return names.map((value) => ({ value, label: value }));
}

function changeSelected(setDestinations, name) {
  setDestinations((current) =>
    current.includes(name) ? current.filter((value) => value !== name) : [...current, name],
  );
}

export function createInstallOptions({ Dialog, Text, Select, Action, Box }) {
  return function InstallOptions({ resource, initialScope, roots, ref, onContinue, onClose }) {
    const [scope, setScope] = useState(resource.kind === 'instruction' ? 'project' : initialScope);
    const [selected, setSelected] = useState(() => destinations[resource.kind].slice(0, 1));
    return h(
      Dialog,
      { title: 'Install options', onClose },
      h(Text, null, `${resource.name} · ${resource.kind}`),
      h(Select, {
        label: 'Scope',
        value: scope,
        options: choices(resource.kind === 'instruction' ? ['project'] : ['user', 'project']),
        onChange: setScope,
      }),
      h(Text, null, `Target: ${roots[scope]}`),
      h(
        Box,
        { row: true },
        destinations[resource.kind].map((name) =>
          h(Action, {
            key: name,
            label: name,
            selected: selected.includes(name),
            onActivate: () => changeSelected(setSelected, name),
          }),
        ),
      ),
      h(Action, {
        label: 'Review installation',
        shortcut: 'i',
        disabled: !selected.length,
        onActivate: () => onContinue({ scope, destinations: selected, id: resource.sourceKey ?? resource.key, ref }),
      }),
    );
  };
}

function auditRows(Text, audit) {
  if (!audit) return null;
  return [
    h(Text, { key: 'audit' }, `Audit: ${audit.complete ? 'complete' : 'incomplete'}`),
    ...audit.findings.map(({ code, path, reason }, index) =>
      h(Text, { key: `${code}:${path}:${index}` }, `${code}: ${path ?? ''} ${reason ?? ''}`),
    ),
  ];
}

const confirmLabels = new Map([
  ['remove-confirm', 'Continue to final confirmation'],
  ['remove-final', 'Permanently remove'],
  ['ready', 'Apply reviewed changes'],
  ['retry-ready', 'Replace reviewed local changes'],
  ['conflict', 'Review local overwrite'],
]);
const reviewStatus = new Map([
  ['loading', 'Reviewing files…'],
  ['applying', 'Applying reviewed changes…'],
  ['complete', 'Complete'],
  ['complete-with-errors', 'Completed with errors'],
]);

// An unmanaged artifact has no source repository, and an uninstall review carries only the installed pin.
function sourceRows(Text, { resource, ref = resource.sourceRef }, chosen) {
  const { catalog, kind, id, sourceRepository } = resource;
  return [
    sourceRepository ? h(Text, { key: 'source' }, `Source: ${catalog} · ${kind}:${id} · ${sourceRepository}`) : null,
    chosen ? h(Text, { key: 'revision' }, `Selected revision: ${ref} (catalog pin unchanged)`) : null,
    !chosen && ref ? h(Text, { key: 'revision' }, `Revision: ${ref}`) : null,
  ];
}

function reviewDetails(Text, review, chosen, roots) {
  if (!review) return null;
  return [
    h(Text, { key: 'name' }, `${review.resource.name ?? review.resource.id} · ${review.scope}`),
    sourceRows(Text, review, chosen),
    h(Text, { key: 'target' }, `Target: ${roots[review.scope]}`),
    ...review.paths.map((path) => h(Text, { key: path }, path)),
    auditRows(Text, review.audit),
  ];
}

function updateOutcomes(Text, outcomes) {
  return outcomes?.map(({ id, error }) =>
    h(Text, { key: id, role: error ? 'alert' : 'status' }, error ? `${id}: ${error}` : `${id}: updated`),
  );
}

function reviewTitle(operation) {
  return operation === 'remove' ? 'Remove unmanaged artifact' : 'Review changes';
}

const frameTones = new Map([
  ['loading', 'selected'],
  ['applying', 'selected'],
  ['complete', 'success'],
]);

// A terminal reviews only the update of every skill here.
function reviewFrame({ phase }, action) {
  const title = 'REVIEW CHANGES';
  if (!action) return { title, tone: frameTones.get(phase) ?? 'danger' };
  return { title, tone: 'warning', kind: 'confirm', actions: [{ ...action, tone: 'primary' }] };
}

function reviewProgress({ Text, Busy }, phase) {
  const status = reviewStatus.get(phase);
  const Status = phase === 'loading' || phase === 'applying' ? Busy : Text;
  return status ? h(Status, { role: 'status' }, status) : null;
}

export function createReviewDialog({ Dialog, Text, Busy = Text, Action, terminalLayout }) {
  return function ReviewDialog({ state, roots, onContinue, onClose }) {
    const { phase, operation, payload, review, error, outcomes } = state;
    const label = confirmLabels.get(phase);
    const action = label && { label, shortcut: 'y', disabled: review?.auditBlocked, onActivate: onContinue };
    const frame = terminalLayout ? reviewFrame(state, action) : { title: reviewTitle(operation) };
    return h(
      Dialog,
      { ...frame, onClose: phase === 'applying' ? undefined : onClose },
      reviewDetails(Text, review, Boolean(payload.ref), roots),
      error ? h(Text, { role: 'alert' }, error.message) : null,
      reviewProgress({ Text, Busy }, phase),
      updateOutcomes(Text, outcomes),
      action && !terminalLayout ? h(Action, action) : null,
    );
  };
}

export async function beginReview(actions, operation, payload, setDialog) {
  setDialog({ mode: 'review', operation, phase: 'loading', payload });
  try {
    const review =
      operation === 'remove' ? await actions.reviewRemoval(payload) : await actions.review({ ...payload, operation });
    setDialog({ mode: 'review', operation, review, payload, phase: successfulReviewPhase(operation, payload) });
  } catch (error) {
    const phase = recoverableConflict(operation, payload, error) ? 'conflict' : 'failed';
    setDialog({ mode: 'review', operation, payload, error, phase });
  }
}

function successfulReviewPhase(operation, payload) {
  if (operation === 'remove') return 'remove-confirm';
  return payload.force ? 'retry-ready' : 'ready';
}

function recoverableConflict(operation, payload, error) {
  if (payload.force || !error.reviewConflict) return false;
  return operation === 'update' || (operation === 'install' && Boolean(payload.ref));
}

export async function applyReview(actions, dialog, setDialog, refresh) {
  if (dialog.phase === 'conflict')
    return beginReview(actions, dialog.operation, { ...dialog.payload, force: true }, setDialog);
  const { token } = dialog.review;
  setDialog({ ...dialog, phase: 'applying' });
  try {
    if (dialog.phase === 'remove-confirm') {
      const review = await actions.confirmRemoval({ token, confirmed: true });
      return setDialog({ ...dialog, review, phase: 'remove-final' });
    }
    const result = await actions.apply({ token, confirmed: true });
    refresh();
    const outcomes = dialog.operation === 'bulk' ? result : undefined;
    const phase = outcomes?.some(({ error }) => error) ? 'complete-with-errors' : 'complete';
    setDialog({ ...dialog, phase, outcomes });
  } catch (error) {
    setDialog({ ...dialog, phase: 'failed', error });
  }
}
