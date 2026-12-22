import { prepareContributionProposal, submitContributionProposal } from '@grasdouble/kitia-application/contributions';
import { createContributionAdapter } from '@grasdouble/kitia-node-adapters/contributions';
export { runContributionArgv, runPluginContributionArgv } from './command.js';

export function previewContributionCommand(request, ports, options = {}) {
  return prepareContributionProposal(request, ports, { ...options, previewOnly: true });
}

export function reviewContributionCommand(request, ports, options = {}) {
  return prepareContributionProposal(request, ports, options);
}

export function submitContributionCommand(proposal, ports, { confirmed = false } = {}) {
  return submitContributionProposal(proposal, ports, { confirmed });
}

export function createContributionCommands(adapterOptions) {
  const ports = createContributionAdapter(adapterOptions);
  return {
    preview: (request, options) => previewContributionCommand(request, ports, options),
    review: (request, options) => reviewContributionCommand(request, ports, options),
    submit: (proposal, options) => submitContributionCommand(proposal, ports, options),
  };
}
