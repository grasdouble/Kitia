function digestKey(kind, path) {
  if (kind === 'agent') return 'default';
  if (path.startsWith('.github/instructions/')) return 'applyTo';
  if (path.startsWith('.claude/rules/')) return 'paths';
  return undefined;
}

function skillCopyStatus(resource, match, path) {
  const tree = resource.installedSkillTrees?.[path];
  if (!tree || !match.source_tree) return undefined;
  return [tree, resource.checkedCatalogTrees?.[path]].includes(match.source_tree) ? 'current' : 'available';
}

function fileStatus(resource, match, path) {
  const expected = match.destination_digests?.[digestKey(resource.kind, path)];
  const recorded = resource.files?.[path]?.sha256;
  if (expected && recorded) return expected === recorded ? 'current' : 'available';
  return undefined;
}

function assessablePaths({ kind, paths = [] }) {
  return kind === 'skill' ? paths.filter((path) => path.endsWith('/SKILL.md')) : paths;
}

function refStatus(installed, catalog) {
  return installed && installed.toLowerCase() === catalog?.toLowerCase() ? 'current' : 'unknown';
}

export function catalogUpdateStatus(resource, match) {
  const paths = assessablePaths(resource);
  const fallback = refStatus(resource.sourceRef, match.sourceRef);
  const compare = resource.kind === 'skill' ? skillCopyStatus : fileStatus;
  let status = paths.length ? 'current' : fallback;
  for (const path of paths) {
    const result = compare(resource, match, path) ?? fallback;
    if (result === 'available') return 'available';
    if (result === 'unknown') status = result;
  }
  return status;
}
