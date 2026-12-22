import { isInventoryScope, toInventoryItems } from '@grasdouble/kitia-domain/inventory';

/**
 * Scans managed lock entries and unmanaged standalone artifacts without mutating the selected root.
 * @param {{ scope: 'project' | 'user', root: string }} request
 * @param {{ installedInventory: { inspect(options: { scope: string, root: string }): Promise<Array<object>> } }} ports
 */
export async function scanInstalledInventory({ scope, root }, { installedInventory }) {
  if (!isInventoryScope(scope)) throw new Error(`Unsupported inventory scope: ${scope}`);
  return { scope, resources: await installedInventory.inspect({ scope, root }) };
}

/**
 * @param {{ scope: 'project' | 'user', root: string }} request
 * @param {{ inventoryDirectory: { list(path: string): Promise<Array<{ name: string, isDirectory: boolean }>> } }} ports
 */
export async function scanInventory({ scope, root }, { inventoryDirectory }) {
  if (!isInventoryScope(scope)) throw new Error(`Unsupported inventory scope: ${scope}`);
  const entries = await inventoryDirectory.list(root);
  return { scope, items: toInventoryItems(entries) };
}
