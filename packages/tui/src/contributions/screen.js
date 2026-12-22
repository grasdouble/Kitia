import { selectedRequest, selectionDefaults } from '@grasdouble/kitia-react-ui/contributions';
import { Box, Text, useInput } from 'ink';
import { createElement, useState } from 'react';

import { createTuiContributionReview } from './panel.js';

const Review = createTuiContributionReview({
  Section: ({ children }) => createElement(Box, { flexDirection: 'column' }, children),
  Heading: ({ children }) => createElement(Text, { bold: true }, children),
  Text: ({ children }) => createElement(Text, null, children),
  File: ({ path, change, text, size, digest }) =>
    createElement(
      Text,
      null,
      `${change}: ${path}${text === null ? ` · ${size} bytes · sha256 ${digest}` : `\n${text ?? ''}`}`,
    ),
  List: ({ children }) => createElement(Box, { flexDirection: 'column' }, children),
  Action: ({ label }) => createElement(Text, null, label),
});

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

function showSubmitResult(result, setState) {
  setState(
    result.submitted ? `Pull request created: ${result.pullRequest?.url ?? ''}` : `Not submitted: ${result.reason}`,
  );
}

function submitProposal(actions, proposal, setState) {
  setState('Submitting pull request…');
  Promise.resolve(actions.submit(proposal, true))
    .then((result) => showSubmitResult(result, setState))
    .catch((error) => setState(`Contribution failed: ${error.message}`));
}

function handleReviewInput(input, key, state, actions, proposal, setProposal, onBack) {
  if (state.editField) {
    handleEditInput(input, key, state.editField, setProposal, state.setEditField, state.setState);
    return;
  }
  if (key.escape) return onBack();
  if (input.toLowerCase() === 't') {
    updateProposalText(setProposal, 'title', () => '');
    state.setEditField('title');
    state.setState('Editing title · Enter to finish');
    return;
  }
  if (input.toLowerCase() === 'b') {
    updateProposalText(setProposal, 'body', () => '');
    state.setEditField('body');
    state.setState('Editing body · Esc to finish');
    return;
  }
  if (input.toLowerCase() === 'p') {
    actions.preview(proposal);
    state.setState('Preview only · no remote changes');
  }
  if (input.toLowerCase() === 's') submitProposal(actions, proposal, state.setState);
}

function TuiContributionReview({ proposal: initialProposal, actions, onBack }) {
  const [proposal, setProposal] = useState(initialProposal);
  const [editField, setEditField] = useState(null);
  const [state, setState] = useState('Awaiting review');
  const handlers = { editField, setEditField, setState };
  useInput((input, key) => handleReviewInput(input, key, handlers, actions, proposal, setProposal, onBack));
  return createElement(
    Box,
    { flexDirection: 'column' },
    createElement(Review, {
      proposal,
      onPreview: () => actions.preview(proposal),
      onSubmit: () => submitProposal(actions, proposal, setState),
      submitting: state === 'Submitting pull request…',
    }),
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
  if (key.tab) return setActive((current) => (current + 1) % (fields.length + 1));
  const field = fields[active];
  if (!field) return handleReviewSelection(input, key, create, () => setActive(fields.length - 1));
  handleSelectionField(input, key, field, setValues);
}

function renderSelectionForm(values, fields, active, error) {
  const rows = fields.map((field, index) => {
    const value = values[field.name] ?? '';
    const marker = active === index ? '>' : ' ';
    return createElement(
      Text,
      { key: field.name },
      `${marker} ${field.label}: ${field.choices ? `< ${value} >` : value}`,
    );
  });
  return createElement(
    Box,
    { flexDirection: 'column' },
    createElement(Text, { bold: true }, 'Select contribution · Tab next · arrows choose · Enter review'),
    ...rows,
    createElement(Text, { key: 'create' }, `${active === fields.length ? '>' : ' '} Review contribution`),
    error ? createElement(Text, { color: 'red' }, `Contribution review failed: ${error}`) : null,
    createElement(Text, null, 'Escape to return'),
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
  if (proposal) return renderTuiContributionReview({ proposal, actions, onBack: () => setProposal(null) });
  return renderSelectionForm(values, fields, active, error);
}

export function renderTuiContributionSelection({ actions, source = '', request = {}, onBack = () => {} }) {
  return createElement(TuiContributionSelection, { actions, source, request, onBack });
}
