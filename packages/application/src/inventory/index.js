import { isInventoryScope, toInventoryItems } from '@grasdouble/kitia-domain/inventory';

/**
 * @param {{ scope: 'project' | 'user', root: string }} request
 * @param {{ inventoryDirectory: { list(path: string): Promise<Array<{ name: string, isDirectory: boolean }>> } }} ports
 */
export async function scanInventory({ scope, root }, { inventoryDirectory }) {
  if (!isInventoryScope(scope)) throw new Error(`Unsupported inventory scope: ${scope}`);
  const entries = await inventoryDirectory.list(root);
  return { scope, items: toInventoryItems(entries) };
}
