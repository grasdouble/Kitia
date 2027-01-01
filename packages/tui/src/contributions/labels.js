import { githubMarketplaceRepository } from '@grasdouble/kitia-domain/plugins';

const shortName = (address) => githubMarketplaceRepository(address) ?? address;

// The `owner/name` of the repository that receives a proposal, and of the one its branch is pushed to.
export function repositoryLabel({ repository, repositoryName, pushRepository, pushRepositoryName }) {
  const catalog = repositoryName ?? shortName(repository);
  if (!pushRepository || pushRepository === repository) return { catalog, push: catalog };
  return { catalog, push: pushRepositoryName ?? shortName(pushRepository) };
}
