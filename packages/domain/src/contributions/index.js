const STANDALONE_KINDS = new Set(['skill', 'agent', 'instruction']);
const SCOPES = new Set(['project', 'user']);

function safeRelativePath(value) {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    !value.startsWith('/') &&
    !value.includes('\\') &&
    value.split('/').every((part) => part !== '' && part !== '.' && part !== '..')
  );
}

function accepted(reason = null) {
  return reason ? { valid: false, reason } : { valid: true };
}

function validatePluginRequest(request) {
  if (!['add', 'update'].includes(request.mode)) return accepted('unsupported-mode');
  if (!safeRelativePath(request.packagePath)) return accepted('unsafe-path');
  if (request.mode !== 'update') return accepted();
  if (!request.plugin?.verified) return accepted('unverified-plugin');
  if (request.plugin.packagePath !== request.packagePath) return accepted('plugin-path-mismatch');
  return accepted();
}
function validateStandaloneKind(kind) {
  return STANDALONE_KINDS.has(kind) ? accepted() : accepted('unsupported-kind');
}

function validateStandaloneScope(request) {
  return SCOPES.has(request.scope) && (request.kind !== 'instruction' || request.scope === 'project')
    ? accepted()
    : accepted('unsupported-scope');
}

function validateStandaloneExclusions(request) {
  if (request.exclude === undefined) return accepted();
  const valid =
    request.kind === 'skill' &&
    request.mode === 'unmanaged' &&
    Array.isArray(request.exclude) &&
    request.exclude.every((path) => safeRelativePath(path) && path !== 'SKILL.md');
  return valid ? accepted() : accepted('invalid-exclusions');
}

function validateStandaloneMode(request) {
  if (request.mode === 'unmanaged') return accepted();
  if (request.mode !== 'installed') return accepted('unsupported-mode');
  return validateInstallation(request.installation);
}

function validateStandaloneRequest(request) {
  const kind = validateStandaloneKind(request.kind);
  if (!kind.valid) return kind;
  const scope = validateStandaloneScope(request);
  if (!scope.valid) return scope;
  const exclusions = validateStandaloneExclusions(request);
  if (!exclusions.valid) return exclusions;
  return validateStandaloneMode(request);
}
function validateInstallation(installation) {
  if (!installation?.verified) return accepted('unverified-installation');
  if (!installation.changed) return accepted('no-local-changes');
  return accepted();
}
export function validateContributionRequest(request) {
  return request.kind === 'plugin' ? validatePluginRequest(request) : validateStandaloneRequest(request);
}
