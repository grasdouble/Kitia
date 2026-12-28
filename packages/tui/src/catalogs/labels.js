import { labelInventory, relabelled } from '../inventory/catalog-labels.js';
import { sourcePathOf } from './search.js';

// The resources of a custom catalog are labelled `catalog[folder]` in Add too.
export function labelCandidates(resources, catalogs) {
  if (!catalogs?.length) return resources;
  const candidates = resources.map((resource) => ({ ...resource, managed: true, sourcePath: sourcePathOf(resource) }));
  const labelled = labelInventory({ resources: candidates, catalogs }).resources;
  return resources.map((resource, index) => relabelled(resource, labelled[index].catalog));
}
