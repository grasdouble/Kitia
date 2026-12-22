import { prepareContributionProposal, submitContributionProposal } from '@grasdouble/kitia-application/contributions';
import { createContributionAdapter, createContributionResolver } from '@grasdouble/kitia-node-adapters/contributions';
export { renderTuiContributionReview, renderTuiContributionSelection } from './screen.js';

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
  const resolver =
    adapterOptions.resolver ??
    (adapterOptions.composition ? createContributionResolver(adapterOptions.composition) : null);
  const selectedContexts = new WeakMap();
  const resolveRequest =
    adapterOptions.resolveRequest ??
    (resolver
      ? async (request) => {
          if (selectedContexts.has(request)) {
            const context = selectedContexts.get(request);
            selectedContexts.delete(request);
            return context;
          }
          return resolver.resolveRequest(request);
        }
      : undefined);
  const ports = createContributionAdapter({ ...(adapterOptions.composition ?? {}), ...adapterOptions, resolveRequest });
  const select = resolver
    ? async (request) => {
        const selection = await resolver.select(request);
        selectedContexts.set(selection.request, selection.context);
        return selection;
      }
    : async (request) => ({ request });
  return {
    select,
    async review(request, options) {
      const selection = await select(request);
      return reviewContribution(selection.request, ports, options);
    },
    preview: (proposal) => previewContribution(proposal),
    submit: (proposal, confirmed) => submitContribution(proposal, ports, confirmed),
  };
}
