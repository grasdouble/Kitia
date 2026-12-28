import { createElement, useState } from 'react';

function renderTarget(Text, review) {
  return createElement(Text, { children: `Target: ${review.repository} · ${review.baseBranch} · ${review.base}` });
}

function renderPushRepository(Text, review) {
  return createElement(Text, {
    children: `Push repository: ${review.pushRepository ?? review.repository}${review.visibility ? ` · ${review.visibility}` : ''}${review.plannedFork ? ' · fork will be created' : ''}`,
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

const CONTRIBUTION_KINDS = ['skill', 'agent', 'instruction', 'plugin'];
const CLIENTS = ['claude', 'copilot', 'omp'];

function field(label, value, onChange, name) {
  return createElement(
    'label',
    { key: name },
    `${label} `,
    createElement('input', {
      name,
      value,
      onChange: (event) => onChange(event.target.value),
    }),
  );
}

function choice(label, value, options, onChange, name) {
  return createElement(
    'label',
    { key: name },
    `${label} `,
    createElement(
      'select',
      { name, value, onChange: (event) => onChange(event.target.value) },
      ...options.map((option) => createElement('option', { key: option, value: option }, option)),
    ),
  );
}

function pluginRequest({ mode, client, marketplace, pluginName, destination }, sourceDirectory) {
  return {
    kind: 'plugin',
    mode,
    client,
    marketplace,
    sourceDirectory,
    ...(mode === 'update' && pluginName ? { pluginName } : {}),
    ...(mode === 'add' && destination ? { destination } : {}),
  };
}

export function selectedRequest(values, source) {
  if (values.kind === 'plugin') return pluginRequest(values, source);
  return standaloneRequest(values);
}

function standaloneRequest(values) {
  return {
    kind: values.kind,
    scope: values.scope,
    mode: values.mode,
    id: values.id,
    ...(values.catalog ? { catalog: values.catalog } : {}),
    ...(values.copy ? { copy: values.copy } : {}),
    ...(values.scope === 'project' && values.target ? { target: values.target } : {}),
    ...(values.mode === 'unmanaged' && values.destination ? { destination: values.destination } : {}),
  };
}

export function selectionDefaults({
  kind = 'skill',
  mode = kind === 'plugin' ? 'add' : 'unmanaged',
  scope = 'project',
  id = '',
  catalog = '',
  copy = '',
  target = '',
  destination = '',
  client = 'claude',
  marketplace = '',
  pluginName = '',
}) {
  return {
    kind,
    mode,
    scope: kind === 'instruction' ? 'project' : scope,
    id,
    catalog,
    copy,
    target,
    destination,
    client,
    marketplace,
    pluginName,
  };
}

function changeKind(values, setValues, value, source, onChange) {
  const next = {
    ...values,
    kind: value,
    mode: value === 'plugin' ? 'add' : 'unmanaged',
    scope: value === 'instruction' ? 'project' : values.scope,
  };
  setValues(next);
  onChange?.(selectedRequest(next, source));
}

function renderPluginSelection(values, source, setSource, update) {
  const destination =
    values.mode === 'add'
      ? field('Package destination', values.destination, (value) => update('destination', value), 'destination')
      : field('Plugin name', values.pluginName, (value) => update('pluginName', value), 'pluginName');
  return createElement(
    'div',
    null,
    choice('Client', values.client, CLIENTS, (value) => update('client', value), 'client'),
    field('Marketplace', values.marketplace, (value) => update('marketplace', value), 'marketplace'),
    field('Local package directory', source, setSource, 'source'),
    destination,
  );
}

function renderStandaloneSelection(values, update) {
  const scopeChoices = values.kind === 'instruction' ? ['project'] : ['project', 'user'];
  const copyLabel =
    values.mode === 'installed' ? 'Changed managed copy (root-relative)' : 'Local source copy (root-relative)';
  const copy = field(copyLabel, values.copy, (value) => update('copy', value), 'copy');
  const destination =
    values.mode === 'unmanaged'
      ? field('Repository destination', values.destination, (value) => update('destination', value), 'destination')
      : null;
  return createElement(
    'div',
    null,
    choice('Scope', values.scope, scopeChoices, (value) => update('scope', value), 'scope'),
    field('Identifier', values.id, (value) => update('id', value), 'id'),
    field('Catalog', values.catalog, (value) => update('catalog', value), 'catalog'),
    copy,
    values.scope === 'project'
      ? field('Project target', values.target, (value) => update('target', value), 'target')
      : null,
    destination,
  );
}

export function createContributionSelection() {
  return function ContributionSelection({ source: initialSource = '', request = {}, create, onChange }) {
    const [values, setValues] = useState(() => selectionDefaults(request));
    const [source, setSource] = useState(initialSource);
    const update = (fieldName, value) => {
      const next = { ...values, [fieldName]: value };
      setValues(next);
      onChange?.(selectedRequest(next, source));
    };
    const updateSource = (value) => {
      setSource(value);
      onChange?.(selectedRequest(values, value));
    };
    const modes = values.kind === 'plugin' ? ['add', 'update'] : ['unmanaged', 'installed'];
    const details =
      values.kind === 'plugin'
        ? renderPluginSelection(values, source, updateSource, update)
        : renderStandaloneSelection(values, update);
    const submit = (event) => {
      event.preventDefault();
      create?.(selectedRequest(values, source));
    };
    return createElement(
      'form',
      { onSubmit: submit, 'aria-label': 'Select contribution' },
      createElement('h2', null, 'Select contribution'),
      choice(
        'Kind',
        values.kind,
        CONTRIBUTION_KINDS,
        (value) => changeKind(values, setValues, value, source, onChange),
        'kind',
      ),
      choice('Mode', values.mode, modes, (value) => update('mode', value), 'mode'),
      details,
      createElement('button', { type: 'submit', disabled: typeof create !== 'function' }, 'Review contribution'),
    );
  };
}
