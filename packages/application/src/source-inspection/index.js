import { describeInspectionSource } from '@grasdouble/kitia-domain/source-inspection';

const REVISION_LIMIT = 256;

function unverifiable(reason) {
  return { audit: { complete: false, findings: [{ code: 'unverifiable-source', reason }] } };
}

function supportedPluginOffer(offer) {
  return describeInspectionSource(offer).supported;
}

export async function inspectSource(resource, { ref = resource.ref, sourceInspection }) {
  const inspection = await sourceInspection.inspect(resource, ref);
  return { resource, ref, ...inspection };
}

export function listSourceRevisions(resource, { sourceInspection }) {
  return sourceInspection.list(resource, REVISION_LIMIT);
}

export async function previewPluginOffer(offer, { sourceInspection }) {
  if (!supportedPluginOffer(offer))
    return {
      offer,
      ...unverifiable('Only repository-relative packages or full-SHA GitHub subdirectories are supported'),
    };
  const ref = offer.ref;
  const inspection = await sourceInspection.inspect(offer, ref);
  return { offer, ref, ...inspection };
}
