import { prepareContributionProposal, submitContributionProposal } from '@grasdouble/kitia-application/contributions';
import { createContributionAdapter, createContributionResolver } from '@grasdouble/kitia-node-adapters/contributions';

export { ContributionScreen } from './screen.js';

// What the contribution screens ask.
export function createTuiContributionActions(composition) {
  const resolver = createContributionResolver(composition);
  // The first resolution of a request also serves its review.
  const selected = new WeakMap();
  const ports = createContributionAdapter({
    ...composition,
    async resolveRequest(request) {
      const context = selected.get(request);
      selected.delete(request);
      return context ?? resolver.resolveRequest(request);
    },
  });
  return {
    options: (request) => resolver.options(request),
    directories: (catalog, kind) => resolver.directories(catalog, kind),
    async review(request, options) {
      const selection = await resolver.select(request);
      selected.set(selection.request, selection.context);
      return prepareContributionProposal(selection.request, ports, options);
    },
    describe: (proposal) => ports.describe(proposal),
    submit: (proposal, confirmed) => submitContributionProposal(proposal, ports, { confirmed }),
  };
}
