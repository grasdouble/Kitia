import { createContributionReview, selectedRequest, selectionDefaults } from '@grasdouble/kitia-react-ui/contributions';
import { Box, Text, useInput } from 'ink';
import { createElement, useRef, useState } from 'react';

import { usePointer } from '../dashboard/pointer.js';
import { ScrollContent, useBlockNavigation } from '../dashboard/primitives.js';
import { useTerminalSize } from '../dashboard/size-gate.js';
import { DASHBOARD_THEME } from '../dashboard/theme.js';

const { semantic } = DASHBOARD_THEME;

const Review = createContributionReview({
  Section: ({ children }) =>
    createElement(
      Box,
      { flexDirection: 'column', borderStyle: 'round', borderColor: semantic.primary, paddingX: 1 },
      children,
    ),
  Heading: ({ children }) => createElement(Text, { bold: true, color: semantic.primary }, children),
  Text: ({ children }) => createElement(Text, null, children),
  File: ({ path, change, text, size, digest }) =>
    createElement(
      Box,
      { borderStyle: 'round', borderColor: semantic.muted, paddingX: 1, marginTop: 1 },
      createElement(
        Text,
        null,
        `${change}: ${path}${text === null ? ` · ${size} bytes · sha256 ${digest}` : `\n${text ?? ''}`}`,
      ),
    ),
  List: ({ children }) => createElement(Box, { flexDirection: 'column', marginTop: 1 }, children),
  Action: ({ label }) =>
    createElement(
      Box,
      { borderStyle: 'round', borderColor: semantic.muted, paddingX: 1, marginRight: 1 },
      createElement(Text, null, label.toUpperCase()),
    ),
  Input: ({ label, value }) => renderReviewField(label, value),
  TextArea: ({ label, value }) => renderReviewField(label, value),
});

function renderReviewField(label, value) {
  return createElement(
    Box,
    { flexDirection: 'column', marginTop: 1 },
    createElement(Text, { bold: true }, label),
    createElement(
      Box,
      { borderStyle: 'round', borderColor: semantic.muted, paddingX: 1 },
      createElement(Text, null, value ?? ''),
    ),
  );
}

export function renderTuiContributionReview({ proposal, actions, onBack = () => {} }) {
  return createElement(TuiContributionReview, { proposal, actions, onBack });
}

function updateProposalText(setProposal, field, transform) {
  setProposal((current) => ({ ...current, [field]: transform(current[field] ?? '') }));
}

function finishEdit(setEditField, setState) {
  setEditField(null);
  setState('Awaiting review');
}

function appendText(setProposal, field, value) {
  updateProposalText(setProposal, field, (current) => current + value);
}

function shouldFinishEdit(field, key) {
  return key.escape || (key.return && field === 'title');
}

function clearTextRequested(input) {
  return input === '\u0015';
}

function handleEditInput(input, key, field, setProposal, setEditField, setState) {
  if (shouldFinishEdit(field, key)) {
    finishEdit(setEditField, setState);
    return;
  }
  if (key.return) {
    appendText(setProposal, field, '\n');
    return;
  }
  if (clearTextRequested(input)) {
    updateProposalText(setProposal, field, () => '');
    return;
  }
  if (key.backspace) {
    updateProposalText(setProposal, field, (current) => current.slice(0, -1));
    return;
  }
  if (input && !key.ctrl) appendText(setProposal, field, input);
}

function submissionMessage(result) {
  return result.submitted
    ? `Pull request created: ${result.pullRequest?.url ?? ''}`
    : `Not submitted: ${result.reason}`;
}

// The phase is 'reviewing', 'sending' or 'submitted'. Only a contribution under review can be sent, so one that failed
// or was not submitted can be sent again. The phase is a ref because keys can arrive before the next render.
function useSubmission(actions, setState) {
  const phase = useRef('reviewing');
  const finish = (next, message) => {
    phase.current = next;
    setState(message);
  };
  const submit = async (proposal) => {
    if (phase.current !== 'reviewing') return;
    finish('sending', 'Submitting pull request…');
    try {
      const result = await actions.submit(proposal, true);
      finish(result.submitted ? 'submitted' : 'reviewing', submissionMessage(result));
    } catch (error) {
      finish('reviewing', `Contribution failed: ${error.message}`);
    }
  };
  return { phase, submit };
}

function startEdit(setProposal, field, state, hint) {
  updateProposalText(setProposal, field, () => '');
  state.setEditField(field);
  state.setState(hint);
}

function handleReviewShortcut(lower, state, submit, actions, proposal) {
  if (lower === 't') {
    startEdit(state.setProposal, 'title', state, 'Editing title · Enter to finish');
    return;
  }
  if (lower === 'b') {
    startEdit(state.setProposal, 'body', state, 'Editing body · Esc to finish');
    return;
  }
  if (lower === 'p') {
    actions.preview(proposal);
    state.setState('Preview only · no remote changes');
  }
  if (lower === 'v' && actions.browseHistory) {
    actions.browseHistory(proposal);
  }
  if (lower === 's') submit(proposal);
}

function handleReviewInput(input, key, state, { phase, submit }, actions, proposal, onBack) {
  // As in the legacy TUI, nothing acts while the contribution is sent; once it is submitted, it can only be left.
  if (phase.current === 'sending') return;
  if (phase.current === 'submitted') return key.escape ? onBack() : undefined;
  if (state.editField) {
    handleEditInput(input, key, state.editField, state.setProposal, state.setEditField, state.setState);
    return;
  }
  if (key.escape) return onBack();
  const lower = input.toLowerCase();
  handleReviewShortcut(lower, state, submit, actions, proposal);
}

function TuiContributionReview({ proposal: initialProposal, actions, onBack }) {
  const { rows } = useTerminalSize();
  const [proposal, setProposal] = useState(initialProposal);
  const [editField, setEditField] = useState(null);
  const [state, setState] = useState('Awaiting review');
  const handlers = { editField, setEditField, setState, setProposal };
  const submission = useSubmission(actions, setState);
  const phase = submission.phase.current;
  useInput((input, key) => handleReviewInput(input, key, handlers, submission, actions, proposal, onBack));
  return createElement(
    Box,
    { flexDirection: 'column' },
    createElement(
      Text,
      { bold: true, color: semantic.primary },
      phase === 'reviewing' ? '2 / 3 Review files' : '3 / 3 Publish contribution',
    ),
    createElement(
      ScrollContent,
      { maxHeight: Math.max(1, rows - 11), pageKeys: true },
      createElement(Review, {
        proposal,
        onPreview: () => actions.preview(proposal),
        onSubmit: () => submission.submit(proposal),
        submitting: phase === 'sending',
      }),
    ),
    createElement(Text, null, state),
    createElement(Text, null, 'T Replace title · B Replace body · P Preview only · S Submit pull request · Esc Back'),
  );
}

const CONTRIBUTION_KINDS = ['skill', 'agent', 'instruction', 'plugin'];
const CLIENTS = ['claude', 'copilot', 'omp'];

function standaloneFields({ kind, mode, scope }) {
  const fields = [
    { name: 'scope', label: 'Scope', choices: kind === 'instruction' ? ['project'] : ['project', 'user'] },
    { name: 'id', label: 'Identifier' },
    { name: 'catalog', label: 'Catalog' },
    {
      name: 'copy',
      label: mode === 'installed' ? 'Changed managed copy (root-relative)' : 'Local source copy (root-relative)',
    },
  ];
  if (scope === 'project') fields.push({ name: 'target', label: 'Project target' });
  if (mode === 'unmanaged') fields.push({ name: 'destination', label: 'Repository destination' });
  return fields;
}

function pluginFields(mode) {
  return [
    { name: 'client', label: 'Client', choices: CLIENTS },
    { name: 'marketplace', label: 'Marketplace' },
    { name: 'sourceDirectory', label: 'Local package directory' },
    mode === 'add'
      ? { name: 'destination', label: 'Package destination' }
      : { name: 'pluginName', label: 'Plugin name' },
  ];
}

function selectionFields(values) {
  const plugin = values.kind === 'plugin';
  return [
    { name: 'kind', label: 'Kind', choices: CONTRIBUTION_KINDS },
    { name: 'mode', label: 'Mode', choices: plugin ? ['add', 'update'] : ['unmanaged', 'installed'] },
    ...(plugin ? pluginFields(values.mode) : standaloneFields(values)),
  ];
}

function cycleChoice(choices, current, direction) {
  const index = choices.indexOf(current);
  return choices[(index + direction + choices.length) % choices.length];
}

function updateSelectionValue(values, field, value) {
  const next = { ...values, [field.name]: value };
  if (field.name === 'kind') {
    next.mode = value === 'plugin' ? 'add' : 'unmanaged';
    if (value === 'instruction') next.scope = 'project';
  }
  return next;
}

function updateTextValue(setValues, field, value) {
  setValues((current) => ({ ...current, [field.name]: value(current[field.name] ?? '') }));
}

function handleChoiceInput(key, field, setValues) {
  const direction = key.upArrow || key.leftArrow ? -1 : 1;
  setValues((current) =>
    updateSelectionValue(current, field, cycleChoice(field.choices, current[field.name], direction)),
  );
}

function handleTextInput(input, key, field, setValues) {
  if (key.backspace || key.delete) {
    updateTextValue(setValues, field, (current) => current.slice(0, -1));
    return;
  }
  if (input === '\u0015') {
    updateTextValue(setValues, field, () => '');
    return;
  }
  if (input && !key.ctrl && !key.meta && !key.return) {
    updateTextValue(setValues, field, (current) => `${current}${input}`);
  }
}

function handleReviewSelection(input, key, create, previous) {
  if (key.return || input === '\r' || input === '\n') return create();
  if (key.upArrow || key.leftArrow) return previous();
}

function handleSelectionField(input, key, field, setValues) {
  const arrow = key.upArrow || key.downArrow || key.leftArrow || key.rightArrow;
  if (field.choices && arrow) return handleChoiceInput(key, field, setValues);
  handleTextInput(input, key, field, setValues);
}

function handleSelectionInput(input, key, fields, active, setValues, setActive, create, onBack) {
  if (key.escape) return onBack();
  if (key.tab) return setActive((current) => (current + 1) % (fields.length + 2));
  const field = fields[active];
  if (field) return handleSelectionField(input, key, field, setValues);
  if (active === fields.length) {
    return handleReviewSelection(input, key, onBack, () => setActive(fields.length - 1));
  }
  return handleReviewSelection(input, key, create, () => setActive(fields.length));
}

function SelectionAction({ label, active, onPress }) {
  const hit = usePointer(true, onPress);
  return createElement(
    Box,
    {
      borderStyle: 'round',
      borderColor: active ? semantic.primary : semantic.muted,
      paddingX: 1,
      marginRight: 1,
      ref: hit,
    },
    createElement(Text, { bold: active }, `${active ? '› ' : ''}${label}`),
  );
}

function renderSelectionField(field, value, active) {
  return createElement(
    Box,
    {
      key: field.name,
      flexDirection: 'row',
      borderStyle: 'round',
      borderColor: active ? semantic.primary : semantic.muted,
      paddingX: 1,
    },
    createElement(
      Text,
      { bold: true, color: active ? semantic.primary : undefined },
      `${active ? '› ' : ''}${field.label}: `,
    ),
    createElement(Text, null, `${value}${field.choices ? ' ▾' : ''}`),
  );
}

function renderSelectionForm(values, fields, active, error, onCancel, onReviewFiles) {
  const context = [values.scope?.toUpperCase(), values.kind, values.id].filter(Boolean).join(' · ');
  const actions = [
    createElement(SelectionAction, {
      key: 'cancel',
      label: 'CANCEL',
      active: active === fields.length,
      onPress: onCancel,
    }),
    createElement(SelectionAction, {
      key: 'review',
      label: 'REVIEW FILES',
      active: active === fields.length + 1,
      onPress: onReviewFiles,
    }),
  ];
  return createElement(
    Box,
    { flexDirection: 'column' },
    createElement(Text, { bold: true, color: semantic.primary }, 'Contribute to a catalog'),
    createElement(Text, null, `1 / 3 Choose what to publish · ${context}`),
    createElement(
      Box,
      { flexDirection: 'column' },
      ...fields.map((field, index) => renderSelectionField(field, values[field.name] ?? '', active === index)),
    ),
    createElement(Box, { flexDirection: 'row' }, ...actions),
    error ? createElement(Text, { color: semantic.danger }, `Contribution review failed: ${error}`) : null,
    createElement(Text, null, 'Tab: field · Enter: open or activate · arrows: choose · Esc: close'),
  );
}

async function createSelectionProposal(actions, values, setProposal, setError) {
  setError(null);
  try {
    setProposal(await actions.review(selectedRequest(values, values.sourceDirectory)));
  } catch (reason) {
    setError(reason.message ?? String(reason));
  }
}

function TuiContributionSelection({ actions, source = '', request = {}, onBack = () => {} }) {
  useBlockNavigation(true);
  const [values, setValues] = useState(() => ({
    ...selectionDefaults(request),
    sourceDirectory: request.sourceDirectory ?? source,
  }));
  const [active, setActive] = useState(0);
  const [proposal, setProposal] = useState(null);
  const [error, setError] = useState(null);
  const fields = selectionFields(values);
  const create = () => createSelectionProposal(actions, values, setProposal, setError);
  useInput((input, key) => {
    if (!proposal) handleSelectionInput(input, key, fields, active, setValues, setActive, create, onBack);
  });
  const reviewFiles = () => {
    createSelectionProposal(actions, values, setProposal, setError);
  };
  if (proposal) return renderTuiContributionReview({ proposal, actions, onBack: () => setProposal(null) });
  return renderSelectionForm(values, fields, active, error, onBack, reviewFiles);
}

export function renderTuiContributionSelection({ actions, source = '', request = {}, onBack = () => {} }) {
  return createElement(TuiContributionSelection, { actions, source, request, onBack });
}
