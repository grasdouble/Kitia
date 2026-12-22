import { prepareContributionProposal, submitContributionProposal } from '@grasdouble/kitia-application/contributions';
import { createContributionAdapter } from '@grasdouble/kitia-node-adapters/contributions';

export function reviewContribution(request, ports, options = {}) {
  return prepareContributionProposal(request, ports, options);
}

export function previewContribution(proposal) {
  return proposal.review;
}

export function submitContribution(proposal, ports, confirmed = false) {
  return submitContributionProposal(proposal, ports, { confirmed });
}

export function createTuiContributionActions(adapterOptions) {
  const ports = createContributionAdapter(adapterOptions);
  return {
    review: (request, options) => reviewContribution(request, ports, options),
    preview: (proposal) => previewContribution(proposal),
    submit: (proposal, confirmed) => submitContribution(proposal, ports, confirmed),
  };
}
