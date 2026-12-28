import { labelInventory, shownAs } from './catalog-labels.js';

const entryName = 'SKILL.md';

// As in the legacy TUI, a skill shows the entry of each of its copies, not all its files.
export function entryPaths({ kind, paths }) {
  const entries = kind === 'skill' ? paths.filter((path) => path.endsWith(`/${entryName}`)) : paths;
  return entries.length ? entries : paths;
}

function issueByEntry(issue, entries) {
  const holds = (entry) => issue.paths?.some((path) => path.startsWith(entry.slice(0, -entryName.length)));
  const affected = entries.filter(holds);
  return affected.length ? { ...issue, paths: affected } : issue;
}

function withIssuesByEntry(resource) {
  if (resource.kind !== 'skill' || !resource.issues.length) return resource;
  const entries = entryPaths(resource);
  return shownAs(resource, { issues: resource.issues.map((issue) => issueByEntry(issue, entries)) });
}

// The inventory as the list, its search and its details show it: labelled catalogs, and the copies an issue is about.
export function presentInventory(inventory, other) {
  const labelled = labelInventory(inventory, other);
  return labelled && { ...labelled, resources: labelled.resources.map(withIssuesByEntry) };
}
