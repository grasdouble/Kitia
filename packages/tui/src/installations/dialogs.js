import { installationDestinations } from '@grasdouble/kitia-domain/installations';
import { Box, Text as InkText, useFocusManager } from 'ink';
import { createElement as h, Fragment, useContext, useEffect, useId, useState } from 'react';

import { useAnswerKeys } from '../dashboard/dialog-keys.js';
import { Busy, Dialog, useDialogCancel } from '../dashboard/dialog.js';
import { FailureDialog } from '../dashboard/failure.js';
import { fitText, wrapText } from '../dashboard/layout.js';
import { DialogText, Text } from '../dashboard/primitives.js';
import { useQuestionGate } from '../dashboard/question-gate.js';
import { safeText } from '../dashboard/safe-text.js';
import { SelectMenu } from '../dashboard/select-field.js';
import { HostStatements } from '../dashboard/statements.js';
import { DASHBOARD_THEME } from '../dashboard/theme.js';
import { inventoryFailure } from '../inventory/failures.js';
import { DestinationField, ScopeField, useDestinationMenu } from './fields.js';
import { checkingText, confirmation, failureTitle, localConflict, permanentRemoval, resultMessage } from './texts.js';
import { useChange } from './workflow.js';

const { semantic } = DASHBOARD_THEME;

function Line({ children, limit, ...style }) {
  const { width } = useContext(DialogText);
  const lines = wrapText(safeText(children), width);
  const shown = limit && lines.length > limit ? lines.slice(0, limit) : lines;
  // As in the legacy TUI, three characters give way to the dots.
  if (shown !== lines) shown[limit - 1] = fitText(`${shown[limit - 1].slice(0, -3)}...`, width);
  return shown.map((line, index) => h(InkText, { key: index, color: semantic.modal.foreground, ...style }, line));
}

function Question({ title, lines, cancel, action, start, onConfirm, onClose }) {
  return h(
    Dialog,
    {
      key: title,
      title,
      kind: 'confirm',
      question: {},
      tone: 'warning',
      closeLabel: cancel,
      actions: [{ ...action, shortcut: 'y', onActivate: onConfirm }],
      start,
      onClose,
    },
    lines.map((line, index) => h(Text, { key: index }, line)),
    h(InkText, null, ' '),
  );
}

const questions = {
  confirm: confirmation,
  final: permanentRemoval,
  conflict: (change, { review }) => localConflict(change, review.modified),
};

// The question of a step, if it asks one.
const askedIn = ({ phase }) => (phase in questions ? phase : undefined);

// Nothing has been asked yet: unlike a running change, it can be left.
function Checking({ onClose }) {
  useDialogCancel(onClose);
  useAnswerKeys((_input, key) => key.escape && onClose());
  return h(Busy, null, checkingText);
}

// Asks before a change, runs it, then tells the page what happened. `change` holds the operation, the resource and the
// payload of its review. An update starts on its button, the others on Cancel.
export function ChangeDialog({ actions, change, onStart, onBack, onClose, onDone, onFailed }) {
  useEffect(() => onStart(), []);
  const statements = useContext(HostStatements);
  const { step, confirm, abandon } = useChange({
    actions,
    change,
    onDone: (review) => onDone(resultMessage(change, review)),
    onFailed: ({ message }) => onFailed(`Action failed: ${message}`),
  });
  useQuestionGate(askedIn(step));
  if (step.phase === 'checking') return h(Checking, { onClose });
  if (step.phase === 'running') return h(Busy, null, step.message);
  if (step.phase === 'failed') {
    const { message, details } = step.error;
    return h(FailureDialog, { title: failureTitle(change), message, details, onClose });
  }
  const leave = step.phase === 'confirm' && onBack ? onBack : onClose;
  return h(Question, {
    ...questions[step.phase](change, { ...step, statements }),
    start: change.operation === 'update' && step.phase === 'confirm' ? 1 : 0,
    onConfirm: confirm,
    onClose: () => {
      abandon();
      leave();
    },
  });
}

function sameResource(left, right) {
  return ['catalog', 'kind', 'id'].every((field) => left[field] === right[field]);
}

function installedCopy({ resources = [] } = {}, resource) {
  return resources.find((entry) => entry.managed && sameResource(entry, resource));
}

const scopesOf = ({ kind }) => (kind === 'instruction' ? ['project'] : ['user', 'project']);

// What can be chosen in a scope: its destinations, the copy a revision would replace, and whether it can be reviewed.
function installChoices({ resource, ref, inventories }, scope, selections) {
  const { error } = inventories[scope];
  const installed = installedCopy(inventories[scope], resource);
  const replaced = ref ? installed : undefined;
  const available = installationDestinations(resource, scope);
  const wanted = selections[scope] ?? [available[0].id];
  const destinations = available.map((destination) => {
    const tracked = Boolean(installed?.paths.includes(destination.path));
    return { ...destination, scope, tracked, selected: !tracked && wanted.includes(destination.id) };
  });
  const selected = destinations.filter((destination) => destination.selected).map(({ id }) => id);
  const ready = !error && Boolean(replaced || selected.length);
  return { error, replaced, destinations, wanted, selected, ready };
}

function ScopeError({ scope, error }) {
  if (!error) return null;
  const { code, message } = inventoryFailure(error);
  return h(
    Fragment,
    null,
    h(Line, { color: semantic.danger }, `${scope.toUpperCase()} unavailable: ${code}`),
    h(Line, { color: semantic.danger }, message),
  );
}

function ResourceSummary({ resource }) {
  const { catalog, kind, id, description, licenseStatus } = resource;
  const { width } = useContext(DialogText);
  return h(
    Fragment,
    null,
    h(Line, null, fitText(`${catalog.toUpperCase()} / ${kind}:${id}`, width)),
    h(Line, { limit: 2 }, description || 'No description available.'),
    h(Line, { dimColor: true }, `License: ${licenseStatus || 'not declared'}`),
  );
}

function ScopeChoice({ id, scopes, scope, onChange }) {
  if (scopes.length > 1) return h(ScopeField, { id, scopes, scope, onChange });
  return h(
    Fragment,
    null,
    h(Line, null, 'Scope: Project'),
    h(Line, { dimColor: true }, 'Instructions are project-scoped.'),
  );
}

function MissingDestination({ destinations, ready, error }) {
  if (ready || error) return null;
  const all = destinations.every(({ tracked }) => tracked);
  return h(
    Line,
    { color: semantic.warning },
    all ? 'All destinations already installed.' : 'Select at least one new destination.',
  );
}

function DestinationChoice({ choices, scope, id, menu }) {
  if (choices.replaced) {
    const text = `Selected revision will replace the installed resource in ${scope} scope.`;
    return h(Line, { color: semantic.warning }, text);
  }
  return h(
    Fragment,
    null,
    h(DestinationField, { id, destinations: choices.destinations, menu }),
    h(MissingDestination, choices),
  );
}

function OptionsFooter({ menu, onScope }) {
  const keys = onScope ? '←/→ SWITCH SCOPE · TAB MOVE · ESC BACK' : 'TAB MOVE · ENTER / SPACE ACTIVATE · ESC BACK';
  return h(Line, { dimColor: true }, menu.isOpen ? '↑↓ MOVE · SPACE TOGGLE · TAB / ESC CLOSE' : keys);
}

function changeOf({ resource, ref }, scope, { replaced, selected }) {
  const payload = { operation: 'install', id: resource.sourceKey ?? resource.key, scope, destinations: selected, ref };
  if (!replaced) return { operation: 'install', resource, payload };
  return { operation: 'update', resource: { ...resource, paths: replaced.paths }, payload };
}

function useInstallOptions({ resource, ref, initialScope, inventories }) {
  const [scope, setScope] = useState(() => (resource.kind === 'instruction' ? 'project' : initialScope));
  const [selections, select] = useState({});
  const choices = installChoices({ resource, ref, inventories }, scope, selections);
  const menu = useDestinationMenu(choices.destinations, (id) => {
    const { wanted } = choices;
    select({ ...selections, [scope]: wanted.includes(id) ? wanted.filter((name) => name !== id) : [...wanted, id] });
  });
  return { scope, setScope, choices, menu };
}

function OptionsDialog({ resource, ref, roots, options, returned, onReview, onClose }) {
  const { scope, setScope, choices, menu } = options;
  const id = useId();
  const { activeId } = useFocusManager();
  const { installAudit } = useContext(HostStatements);
  const review = { label: choices.replaced ? 'Replace' : 'Validate', hidden: !choices.ready, onActivate: onReview };
  return h(
    Dialog,
    {
      title: 'INSTALL OPTIONS',
      kind: 'options',
      hint: null,
      start: returned ? 0 : undefined,
      actions: [review],
      footer: h(OptionsFooter, { menu, onScope: activeId === `${id}scope` }),
      menu: h(SelectMenu, { menu }),
      onClose,
    },
    h(ResourceSummary, { resource }),
    h(ScopeError, { scope, error: choices.error }),
    h(ScopeChoice, { id: `${id}scope`, scopes: scopesOf(resource), scope, onChange: setScope }),
    h(Line, { color: semantic.label }, `Target: ${roots[scope]}`),
    h(DestinationChoice, { id: `${id}destinations`, choices, scope, menu }),
    ref ? h(Line, { color: semantic.selected }, `Selected commit: ${ref}. The catalog pin remains unchanged.`) : null,
    h(Line, { color: semantic.warning }, installAudit),
  );
}

// Where to install a resource, then the question. Cancelling an installation there comes back here.
export function InstallOptions({ resource, ref, roots, initialScope, inventories, ...handlers }) {
  const options = useInstallOptions({ resource, ref, initialScope, inventories });
  const [change, setChange] = useState(null);
  const [returned, setReturned] = useState(false);
  if (change) {
    const onBack = () => {
      setReturned(true);
      setChange(null);
    };
    return h(ChangeDialog, { ...handlers, change, onBack: change.operation === 'install' ? onBack : undefined });
  }
  return h(OptionsDialog, {
    resource,
    ref,
    roots,
    options,
    returned,
    onReview: () => setChange(changeOf({ resource, ref }, options.scope, options.choices)),
    onClose: handlers.onClose,
  });
}
