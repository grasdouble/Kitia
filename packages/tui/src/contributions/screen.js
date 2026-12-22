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
