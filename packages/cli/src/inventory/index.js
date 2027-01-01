import { scanInventory } from '@grasdouble/kitia-application/inventory';
import { resolveInventoryRoot } from '@grasdouble/kitia-node-adapters/inventory';

export async function runInventoryCommand({ scope, root, filter = '' }, ports) {
  const target = root ?? resolveInventoryRoot(scope);
  const { items } = await scanInventory({ scope, root: target }, ports);
  const query = filter.toLowerCase();
  return items.filter((item) => item.toLowerCase().includes(query));
}
