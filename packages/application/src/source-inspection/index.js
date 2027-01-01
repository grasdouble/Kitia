import { supportsInstalledInspection } from '@grasdouble/kitia-domain/source-inspection';

const REVISION_LIMIT = 256;

export async function inspectSource(resource, { ref = resource.ref, sourceInspection }) {
  const inspection = await sourceInspection.inspect(resource, ref);
  return { resource, ref, ...inspection };
}
export async function inspectInstalledResource(resource, { scope, root, sourceInspection }) {
  if (!['skill', 'agent', 'instruction'].includes(resource.kind)) {
    throw new Error(`Unsupported installed inspection kind: ${resource.kind}`);
  }
  if (!supportsInstalledInspection(resource.kind, scope)) {
    throw new Error(`Unsupported installed inspection scope: ${scope}`);
  }
  const inspection = await sourceInspection.inspectInstalled(resource, { root, scope });
  return { resource, scope, ...inspection };
}

export function listSourceRevisions(resource, { sourceInspection }) {
  return sourceInspection.list(resource, REVISION_LIMIT);
}
export function listStandaloneSourceVersions(resource, { sourceInspection }) {
  return sourceInspection.listStandalone(resource, 500);
}

export function listPluginSourceRevisions(resource, { sourceInspection }) {
  return sourceInspection.listPluginRevisions(resource, REVISION_LIMIT);
}
