import { createElement } from 'react';

function renderTarget(Text, review) {
  return createElement(Text, { children: `Target: ${review.repository} · ${review.baseBranch} · ${review.base}` });
}

function renderPushRepository(Text, review) {
  return createElement(Text, {
    children: `Push repository: ${review.pushRepository ?? review.repository}${review.visibility ? ` · ${review.visibility}` : ''}${review.plannedFork ? ' · planned fork' : ''}`,
  });
}

function renderTitle({ Input, Text }, proposal, onTitleChange) {
  return Input
    ? createElement(Input, { label: 'Pull request title', value: proposal.title, onChange: onTitleChange })
    : createElement(Text, { children: `Pull request title: ${proposal.title}` });
}

function renderBody({ TextArea, Text }, proposal, onBodyChange) {
  return TextArea
    ? createElement(TextArea, { label: 'Pull request body', value: proposal.body ?? '', onChange: onBodyChange })
    : createElement(Text, { children: `Pull request body: ${proposal.body ?? ''}` });
}

function renderFiles({ List, File }, files) {
  return createElement(
    List,
    null,
    (files ?? []).map((file) => createElement(File, { key: file.path, ...file })),
  );
}

function renderFindings(Text, findings) {
  return (findings ?? []).map((finding, index) =>
    createElement(Text, { key: `${finding.code}-${index}`, children: `${finding.code}: ${finding.message ?? ''}` }),
  );
}

function renderActions(Action, { onPreview, onSubmit, submitting }) {
  return [
    createElement(Action, { label: 'Preview only', onSelect: onPreview, disabled: submitting }),
    createElement(Action, {
      label: submitting ? 'Submitting…' : 'Submit pull request',
      onSelect: onSubmit,
      disabled: submitting,
    }),
  ];
}

function renderError(Text, error) {
  return error ? createElement(Text, { children: `Contribution failed: ${error.message ?? error}` }) : null;
}

function renderContributionReview(primitives, props) {
  const { Section, Heading, Text, File, List, Action, Input, TextArea } = primitives;
  const { proposal, onPreview, onSubmit, onTitleChange, onBodyChange, submitting, error } = props;
  const { review } = proposal;

  return createElement(
    Section,
    null,
    createElement(Heading, { children: 'Review contribution' }),
    renderTarget(Text, review),
    renderPushRepository(Text, review),
    renderTitle({ Input, Text }, proposal, onTitleChange),
    renderBody({ TextArea, Text }, proposal, onBodyChange),
    renderFiles({ List, File }, review.files),
    ...renderFindings(Text, review.findings),
    ...renderActions(Action, { onPreview, onSubmit, submitting }),
    renderError(Text, error),
  );
}

export function createContributionReview(primitives) {
  return function ContributionReview({ submitting = false, error = null, ...props }) {
    return renderContributionReview(primitives, { ...props, submitting, error });
  };
}
