import { resolveInventoryRoot } from '@grasdouble/kitia-node-adapters/inventory';

export async function runInstallationLifecycleCommand(
  { operation, root, resource, scope },
  { installations, confirm },
) {
  const review = await installations.review({ operation, root: root ?? resolveInventoryRoot(scope), resource, scope });
  if (!(await confirm(review))) return { cancelled: true };
  return installations.applyReview(review);
}
