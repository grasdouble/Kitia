export function isInventoryScope(scope) {
  return scope === 'project' || scope === 'user';
}

export function toInventoryItems(entries) {
  return entries
    .filter((entry) => entry.isDirectory)
    .map(({ name }) => name)
    .sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
}
