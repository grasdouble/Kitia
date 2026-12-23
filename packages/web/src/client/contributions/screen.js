import { createContributionSelection } from '@grasdouble/kitia-react-ui/contributions';
import { createElement, useState } from 'react';

import { createWebContributionReview } from './panel.js';

const Review = createWebContributionReview({
  Section: ({ children }) => createElement('section', null, children),
  Heading: ({ children }) => createElement('h2', null, children),
  Text: ({ children }) => createElement('p', null, children),
  File: ({ path, change, text, size, digest }) =>
    createElement(
      'li',
      null,
      `${change}: ${path}${text === null ? ` · ${size} bytes · sha256 ${digest}` : `\n${text ?? ''}`}`,
    ),
  List: ({ children }) => createElement('ul', null, children),
  Action: ({ label, onSelect, disabled }) =>
    createElement('button', { type: 'button', onClick: onSelect, disabled }, label),
  Input: ({ label, value, onChange }) =>
    createElement(
      'label',
      null,
      label,
      createElement('input', { value, onChange: (event) => onChange(event.target.value) }),
    ),
  TextArea: ({ label, value, onChange }) =>
    createElement(
      'label',
      null,
      label,
      createElement('textarea', { value, onChange: (event) => onChange(event.target.value) }),
    ),
});

export function renderWebContributionReview({ proposal, actions, onBack = () => {} }) {
  return createElement(WebContributionReview, { proposal, actions, onBack });
}

const Selection = createContributionSelection();

export function renderWebContributionSelection({ actions, source = '', request = {}, onBack = () => {} }) {
  return createElement(WebContributionSelection, { actions, source, request, onBack });
}

function WebContributionSelection({ actions, source, request, onBack }) {
  const [proposal, setProposal] = useState(null);
  const [state, setState] = useState('Choose a contribution to review');
  const [error, setError] = useState(null);
  const create = async (selection) => {
    setError(null);
    setState('Reviewing contribution…');
    try {
      setProposal(await actions.review(selection));
      setState('Contribution ready for review');
    } catch (reason) {
      setError(reason.message ?? String(reason));
      setState('Contribution review failed');
    }
  };
  return createElement(
    'div',
    null,
    createElement('div', { hidden: Boolean(proposal) }, createElement(Selection, { source, request, create })),
    proposal
      ? createElement(WebContributionReview, {
          proposal,
          actions,
          onBack: () => {
            setProposal(null);
            setState('Choose a contribution to review');
            onBack();
          },
        })
      : null,
    !proposal ? createElement('p', { role: 'status' }, state) : null,
    error && !proposal ? createElement('p', { role: 'alert' }, error) : null,
    !proposal ? createElement('button', { type: 'button', onClick: onBack }, 'Back') : null,
  );
}

function WebContributionReview({ proposal: initialProposal, actions, onBack }) {
  const [proposal, setProposal] = useState(initialProposal);
  const [state, setState] = useState('Awaiting review');
  const preview = () => {
    actions.preview(proposal);
    setState('Preview only · no remote changes');
  };
  const submit = async () => {
    setState('Submitting pull request…');
    try {
      const result = await actions.submit(proposal, true);
      setState(
        result.submitted ? `Pull request created: ${result.pullRequest?.url ?? ''}` : `Not submitted: ${result.reason}`,
      );
    } catch (error) {
      setState(`Contribution failed: ${error.message}`);
    }
  };
  return createElement(
    'div',
    null,
    createElement(Review, {
      proposal,
      onTitleChange: (title) => setProposal((current) => ({ ...current, title })),
      onBodyChange: (body) => setProposal((current) => ({ ...current, body })),
      onPreview: preview,
      onSubmit: submit,
      error: state.startsWith('Contribution failed') ? state : null,
      submitting: state === 'Submitting pull request…',
    }),
    createElement('p', { role: 'status' }, state),
    createElement('button', { type: 'button', onClick: onBack }, 'Back'),
  );
}
