import { inspectSource, listSourceRevisions } from '@grasdouble/kitia-application/source-inspection';
import { describeInspectionSource } from '@grasdouble/kitia-domain/source-inspection';

function unverifiable(resource) {
  return {
    resource,
    ref: resource.ref,
    files: [],
    audit: { complete: false, findings: [{ code: 'unverifiable-source' }] },
    revisions: [],
  };
}

export async function runSourceInspectionCommand(resource, ports) {
  const source = describeInspectionSource(resource);
  if (!source.supported || source.source === 'github-subdirectory') return unverifiable(resource);
  const preview = await inspectSource(resource, ports);
  const revisions = await listSourceRevisions(resource, ports);
  return { ...preview, revisions };
}
