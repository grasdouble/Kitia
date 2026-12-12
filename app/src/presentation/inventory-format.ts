import { availableInstallationDestinations } from '../core/installations/destinations.js';
import type { CatalogResource } from '../core/resources/model.js';

export function issueLine(issue: { code: string; paths?: string[] }): string {
  const label =
    issue.code === 'UPDATE_AVAILABLE'
      ? 'Update available'
      : issue.code === 'UPDATE_STATUS_UNKNOWN'
        ? 'Update status unknown — refresh catalogs or update manually'
        : issue.code;
  return `${label}${issue.paths?.length ? `: ${issue.paths.join(', ')}` : ''}`;
}

export function installedDestinationLabels(resource: CatalogResource): string {
  if (!resource.paths?.length) return '';
  const paths = resource.paths.map((path) => (path.startsWith('./') ? path.slice(2) : path));
  const labels = new Set<string>();
  for (const { directory, label } of availableInstallationDestinations(resource.kind)) {
    const prefix = `${directory}/`;
    if (paths.some((path) => path.startsWith(prefix))) labels.add(label);
  }
  return [...labels].join(' · ');
}
