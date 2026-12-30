import { realpathSync } from 'node:fs';
import { sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { discoverConfiguredRepository } from '../catalogs/discovery.js';

const artifactPath = ({ kind }, { repositoryPath, mappedPath }) =>
  kind === 'skill' ? repositoryPath : `${repositoryPath}/${mappedPath}`;

const entryPath = ({ kind }, path) => (kind === 'skill' ? `${path}/SKILL.md` : path);

function indexed(checkout, { catalog, setup, mappings }) {
  const mapped = Array.isArray(mappings) ? { entries: mappings } : { mappings: mappings ?? {} };
  return discoverConfiguredRepository(checkout, { name: catalog, setup, ...mapped }).resources;
}

// An error of the system names a file of the checkout, which the user does not know.
function indexProblem(checkout, error) {
  return [realpathSync(checkout), checkout].reduce((text, root) => text.replaceAll(`${root}${sep}`, ''), error.message);
}

const identities = (resources) => resources.map(({ kind, id, source_path }) => `${kind}:${id}:${source_path}`).sort();

function additionProblem(request, path, resources) {
  const { kind } = request;
  const added = resources.filter((item) => item.source_path === path || item.source_path.startsWith(`${path}/`));
  if (added.length !== 1 || added[0].kind !== kind || added[0].source_path !== path)
    return `The catalog must discover exactly one new ${kind} at ${path}. Select another directory or exclude files discovered as separate artifacts.`;
  const { id } = added[0];
  const same = resources.filter((item) => item.kind === kind && item.id === id);
  return same.length > 1
    ? `The catalog already contains ${kind}:${id}. Contributions can only add new artifacts.`
    : undefined;
}

function changeProblem(path, before, after) {
  if (isDeepStrictEqual(identities(before), identities(after))) return undefined;
  return `The proposal changes which other artifacts the catalog discovers than ${path}. Exclude files that define separate artifacts.`;
}

// The mapping of an artifact that the proposal removes leads nowhere.
function withoutMapping({ kind }, path, provenance) {
  const { mappings } = provenance;
  const isOther = (mapped) => ![path, entryPath({ kind }, path)].includes(mapped);
  if (Array.isArray(mappings))
    return { ...provenance, mappings: mappings.filter((item) => item.kind !== kind || isOther(item.path)) };
  if (!mappings?.[kind]) return provenance;
  return { ...provenance, mappings: { ...mappings, [kind]: [mappings[kind]].flat().filter(isOther) } };
}

/**
 * Checks that a catalog can still be indexed once a proposal is merged: one invalid file makes the whole catalog
 * unavailable. Called with the checkout before the change; the returned function is called once it is made, and
 * returns the problem.
 */
export function watchCatalog(checkout, request, context) {
  const { provenance } = context;
  const path = artifactPath(request, context);
  const before = request.mode === 'installed' ? indexed(checkout, provenance) : [];
  return ({ files }) => {
    const removed = files.some((file) => file.change === 'delete' && file.path === entryPath(request, path));
    try {
      const after = indexed(checkout, removed ? withoutMapping(request, path, provenance) : provenance);
      if (request.mode !== 'installed') return additionProblem(request, path, after);
      const others = removed ? before.filter((item) => item.source_path !== path) : before;
      return changeProblem(path, others, after);
    } catch (error) {
      return indexProblem(checkout, error);
    }
  };
}
