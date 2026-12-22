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
function validateStandaloneRequest(request) {
  if (!STANDALONE_KINDS.has(request.kind)) return accepted('unsupported-kind');
  if (!SCOPES.has(request.scope) || (request.kind === 'instruction' && request.scope !== 'project')) {
    return accepted('unsupported-scope');
  }
  if (request.mode === 'unmanaged') return accepted();
  if (request.mode !== 'installed') return accepted('unsupported-mode');
  return validateInstallation(request.installation);
}
function validateInstallation(installation) {
  if (!installation?.verified) return accepted('unverified-installation');
  if (!installation.changed) return accepted('no-local-changes');
  return accepted();
}
export function validateContributionRequest(request) {
  return request.kind === 'plugin' ? validatePluginRequest(request) : validateStandaloneRequest(request);
}
