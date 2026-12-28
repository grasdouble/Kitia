import { pushPlace } from '@grasdouble/kitia-domain/contributions';
import { createElement as h, useState } from 'react';

import { repositoryLabel } from '../contributions/labels.js';
import { ActionFlow } from './flow.js';
import { PickRegistration } from './market-actions.js';
import { ChoiceDialog } from './review.js';
import { TextDialog } from './text-dialog.js';
import { wordings } from './texts.js';

const title = 'CONTRIBUTE TO MARKETPLACE';
const modes = [
  { mode: 'add', label: 'Propose a new plugin', target: 'New repository package path (e.g. plugins/my-plugin)' },
  { mode: 'update', label: 'Propose a plugin update', target: 'Existing marketplace plugin name' },
];

function fileSource({ path, change }, { repositoryPath }) {
  const prefix = `${repositoryPath}/`;
  if (!path.startsWith(prefix)) return `Manifest: ${path}`;
  return change === 'delete' ? `Marketplace: ${path}` : `Package: ${path.slice(prefix.length)}`;
}

function fileLines(file, review, patches) {
  const { path, change, size, digest, executable } = file;
  const facts = `(${size} bytes, sha256 ${digest}${executable ? ', executable' : ''})`;
  const patch = patches.get(path) ?? file.text;
  return [
    `  ${change.toUpperCase()} ${fileSource(file, review)} -> ${path}${change === 'delete' ? '' : ` ${facts}`}`,
    patch == null ? '    [binary or blocked content; see size and hash]' : `    ${patch.replaceAll('\n', '\n    ')}`,
  ];
}

function pushLabel(review) {
  return `Push repository: ${repositoryLabel(review).push} (${review.visibility}; ${pushPlace(review)})`;
}

function reviewLines(source, { request, review, title, body }, patches) {
  return [
    `Editable package: ${source}`,
    `Published resource: ${repositoryLabel(review).catalog}:${request.pluginName}`,
    `Base: ${review.baseBranch} @ ${review.base}`,
    pushLabel(review),
    'Files:',
    ...review.files.flatMap((file) => fileLines(file, review, patches)),
    `PR title: ${title}`,
    `PR body: ${body}`,
  ];
}

const refusals = {
  'stale-review': 'The plugin source or marketplace changed. Review the new proposal before sending.',
};

// The pull request is only offered at the end of the review, and checks once more what was reviewed.
async function contribute({ request, actions }, { ask, wait }) {
  const proposal = await actions.review(request);
  const { patches } = await actions.describe(proposal);
  const lines = reviewLines(request.sourceDirectory, proposal, patches);
  const action = { label: 'Create pull request', tone: 'primary' };
  if (!(await ask({ title: 'REVIEW MARKETPLACE CONTRIBUTION', lines, action }))) return undefined;
  wait('Submitting contribution…');
  const { submitted, pullRequest, reason } = await actions.submit(proposal, true);
  if (!submitted) throw new Error(refusals[reason] ?? `The contribution was not submitted: ${reason}`);
  return { title: 'CONTRIBUTION SUBMITTED', lines: [pullRequest.url], ok: true };
}

function ContributionSteps({ market, actions, onClose }) {
  const [mode, setMode] = useState();
  const [source, setSource] = useState();
  const [target, setTarget] = useState();
  const heading = market.name;
  if (!mode) {
    const onChoose = (index) => setMode(modes[index]);
    return h(ChoiceDialog, { title, prompt: heading, options: modes, onChoose, onClose });
  }
  if (!source) {
    const label = 'Editable plugin directory (not installed cache)';
    return h(TextDialog, { key: 'source', title, heading, label, onSubmit: setSource, onClose });
  }
  if (!target) {
    const label = mode.target;
    return h(TextDialog, {
      key: 'target',
      title,
      heading,
      label,
      submitLabel: 'Review',
      onSubmit: setTarget,
      onClose,
    });
  }
  const request = {
    kind: 'plugin',
    mode: mode.mode,
    client: market.client,
    marketplace: market.name,
    sourceDirectory: source,
    ...(mode.mode === 'add' ? { destination: target } : { pluginName: target }),
  };
  return h(ActionFlow, {
    run: (host) => contribute({ request, actions }, host),
    wording: { ...wordings.offer, preparing: 'Preparing contribution review…' },
    onCancel: onClose,
    onClose,
  });
}

// Proposes a plugin to a marketplace: the registration, what to propose, its directory and its place, then the review.
export function ContributePlugin({ registrations, actions, onClose }) {
  return h(PickRegistration, { title, registrations, onClose }, (market) =>
    h(ContributionSteps, { market, actions, onClose }),
  );
}
