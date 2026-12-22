const FULL_COMMIT = /^[\da-f]{40,64}$/i;
const GITHUB_REPOSITORY = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/;
const STANDALONE_KINDS = new Set(['skill', 'agent', 'instruction']);

function safePathSegment(segment) {
  return segment !== '..' && segment !== '.';
}

function safeRelativePath(value) {
  if (typeof value !== 'string' || value.length === 0) return false;
  if (value.includes('\\') || value.startsWith('/')) return false;
  return value.split('/').every(safePathSegment);
}

function validGitHubSource(resource, ref, hasSubdirectory) {
  const validSubdirectory = !hasSubdirectory || safeRelativePath(resource.gitSubdir);
  return validSubdirectory && GITHUB_REPOSITORY.test(resource.url ?? '') && FULL_COMMIT.test(ref ?? '');
}

function githubSource(resource, ref) {
  const hasSubdirectory = resource.gitSubdir !== undefined;
  if (!validGitHubSource(resource, ref, hasSubdirectory)) {
    return { supported: false, source: 'unverifiable' };
  }
  return {
    supported: true,
    source: hasSubdirectory ? 'github-subdirectory' : 'github-repository',
    path: resource.gitSubdir ?? '',
    ref,
  };
}

function localPluginSource(resource, ref) {
  return (resource.packagePath === '.' || safeRelativePath(resource.packagePath)) && ref
    ? { supported: true, source: 'indexed-plugin', path: resource.packagePath, ref }
    : { supported: false, source: 'unverifiable' };
}

function standaloneSource(resource, ref) {
  return safeRelativePath(resource.path) && ref
    ? { supported: true, source: 'indexed-resource', path: resource.path, ref }
    : { supported: false, source: 'unverifiable' };
}

function pluginSource(resource, ref) {
  return resource.url || resource.gitSubdir ? githubSource(resource, ref) : localPluginSource(resource, ref);
}

export function describeInspectionSource(resource) {
  const ref = resource.ref;
  if (STANDALONE_KINDS.has(resource.kind)) return standaloneSource(resource, ref);
  if (resource.kind === 'plugin') return pluginSource(resource, ref);
  return { supported: false, source: 'unverifiable' };
}
export function supportsInstalledInspection(kind, scope) {
  if (kind === 'instruction') return scope === 'project';
  return (kind === 'skill' || kind === 'agent') && (scope === 'project' || scope === 'user');
}
