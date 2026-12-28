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
  // A new skill needs its entry. The changes of an installed one can leave it as it is.
  const required = request.mode === 'unmanaged' ? 'SKILL.md' : undefined;
  const valid =
    request.kind === 'skill' &&
    Array.isArray(request.exclude) &&
    request.exclude.every((path) => safeRelativePath(path) && path !== required);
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

// Where the branch of a reviewed proposal goes, in words.
export function pushPlace({ repository, pushRepository = repository, plannedFork }) {
  if (plannedFork) return 'create a fork';
  return pushRepository === repository ? 'use catalog repository' : 'use existing fork';
}

const knownSecret =
  /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----|\b(?:github_pat_[\w]{20,}|gh[pousr]_[\w]{20,}|(?:AKIA|ASIA)[A-Z0-9]{16}|xox[baprs]-[\w-]{10,}|sk-(?:proj-)?[\w-]{20,}|AIza[\w]{35})\b/i;
const assignedSecret = /(?:api[_-]?key|token|secret|password|credential)["']?\s*[:=]\s*["']?[^\s"'${}<>]{12,}/i;
// In a sentence, `token: authentication-rework` is not one: the value must have quotes.
const quotedSecret = /(?:api[_-]?key|token|secret|password|credential)\s*["']?\s*[:=]\s*["'][^\s"'${}<>]{12,}["']/i;

export const mayContainSecret = (text) => knownSecret.test(text) || assignedSecret.test(text);

const proseMayContainSecret = (text) => knownSecret.test(text) || quotedSecret.test(text);

const conventionalTitle = /^[a-z][a-z\d-]*(?:\([^()\s](?:[^()]*[^()\s])?\))?!?: \S/i;
const messageLimits = { title: 256, body: 65_536 };

function isUnusableMessage(title, body) {
  const tooLong = title.length > messageLimits.title || body.length > messageLimits.body;
  return !title.trim() || tooLong || /\p{Cc}/u.test(title) || /[^\P{Cc}\t\n\r]/u.test(body);
}

// Why a pull request cannot have this title and body, as `{ reason, message }`. They are published like the files.
export function contributionMessageProblem({ title, body = '' }) {
  if (isUnusableMessage(title, body))
    return {
      reason: 'invalid-message',
      message:
        'The pull request needs a non-empty single-line title of at most 256 characters and a body of at most 65,536 characters.',
    };
  if (!conventionalTitle.test(title))
    return {
      reason: 'invalid-title',
      message:
        'Use a Conventional Commit title (for example, feat(skill): add review). The title is also used as the commit subject.',
    };
  if (proseMayContainSecret(title) || proseMayContainSecret(body))
    return {
      reason: 'secret-message',
      message: 'The pull request title or body contains a possible secret. Remove it and try again.',
    };
  return undefined;
}
