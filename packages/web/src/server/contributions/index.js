import { prepareContributionProposal, submitContributionProposal } from '@grasdouble/kitia-application/contributions';
import { createContributionAdapter } from '@grasdouble/kitia-node-adapters/contributions';

export function createContributionHandlers(adapterOptions) {
  const ports = createContributionAdapter(adapterOptions);
  return {
    async preview(request) {
      return prepareContributionProposal(request, ports);
    },
    async submit({ proposal, confirmed }) {
      return submitContributionProposal(proposal, ports, { confirmed });
    },
  };
}
