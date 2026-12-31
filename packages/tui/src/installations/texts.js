import { installationDestinations } from '@grasdouble/kitia-domain/installations';

import { auditLines } from '../source-inspection/audit-pane.js';

// The titles, questions, warnings and results of the changes to an installed resource. No rendering here.

const operations = {
  install: { label: 'Install', running: 'Installing', name: 'install' },
  update: { label: 'Update', running: 'Updating', name: 'update' },
  uninstall: { label: 'Uninstall', running: 'Uninstalling', name: 'uninstall' },
  remove: { label: 'Remove', running: 'Removing', name: 'remove-unmanaged' },
};
const listedConflicts = 12;

const named = ({ kind, id }) => `${kind}:${id}`;
const listed = (paths) => paths.map((path) => `• ${path}`);
// A skill is known by the entry of each of its copies. Its other files change too, so they are counted.
function trackedLines({ kind, paths }) {
  const shown = kind === 'skill' ? paths.filter((path) => path.endsWith('/SKILL.md')) : paths;
  const others = paths.length - shown.length;
  return ['Tracked paths:', ...listed(shown), ...(others ? [`…and ${others} more tracked file(s)`] : [])];
}
const chosenRevision = ({ ref }) => (ref ? [`Selected revision: ${ref} (catalog pin unchanged).`] : []);

export const checkingText = 'Checking files…';

export function progressText({ operation, resource }) {
  return `${operations[operation].running} ${named(resource)}...`;
}

export function failureTitle({ operation }) {
  return `${operations[operation].name.toUpperCase()} FAILED`;
}

function installLines({ resource, payload }, { installSafeguards }) {
  const paths = installationDestinations(resource, payload.scope)
    .filter(({ id }) => payload.destinations.includes(id))
    .map(({ path }) => path);
  return [
    `Install ${named(resource)}?`,
    `Selected paths (${payload.scope}):`,
    ...listed(paths),
    ...chosenRevision(payload),
    installSafeguards,
  ];
}

const localChanges = 'Kitia checks local conflicts and asks separately before Kitia force can overwrite them.';

function updateSafeguard({ kind }, { ref }) {
  if (kind !== 'skill') return `This resource update does not use gh --force. ${localChanges}`;
  return ref
    ? localChanges
    : 'Updates to the latest upstream version and releases the install pin. Kitia checks local changes first.';
}

function updateLines({ resource, payload }) {
  const { ref, scope } = payload;
  const question = ref
    ? `Replace the installed ${named(resource)} with the selected revision in ${scope} scope?`
    : `Update ${named(resource)} from ${scope}?`;
  return [question, ...trackedLines(resource), updateSafeguard(resource, payload), ...chosenRevision(payload)];
}

function uninstallLines({ resource, payload }) {
  const warning =
    resource.kind === 'skill'
      ? 'Kitia removes the tracked files of the managed skill folder and preserves additional contents; locally modified tracked files still block uninstall.'
      : 'The CLI safety checks apply; locally modified tracked files are protected.';
  return [`Uninstall ${named(resource)} from ${payload.scope}?`, ...trackedLines(resource), warning];
}

function removeLines({ resource }) {
  const folder = resource.kind === 'skill';
  return [
    `Remove unmanaged ${named(resource)}?`,
    folder
      ? 'Kitia will remove the entire detected skill folder and all of its contents.'
      : 'Kitia will remove the detected artifact file.',
  ];
}

const confirmationLines = {
  install: installLines,
  update: updateLines,
  uninstall: uninstallLines,
  remove: removeLines,
};
const dangerous = new Set(['uninstall', 'remove']);

// `{ title, lines, action }` of the question asked before a change. A question that follows another one has its buttons on
// the `right`: the second click of a double click must not find one there. `statements` tell what the host does for an install.
export function confirmation(change, { statements } = {}) {
  const { label } = operations[change.operation];
  return {
    title: `CONFIRM ${label.toUpperCase()}`,
    lines: confirmationLines[change.operation](change, statements),
    action: { label, tone: dangerous.has(change.operation) ? 'danger' : 'primary' },
  };
}

export function permanentRemoval({ resource }) {
  const lost = resource.kind === 'skill' ? 'all data in its skill directory' : 'the artifact file';
  return {
    title: 'CONFIRM PERMANENT REMOVAL',
    right: true,
    lines: [
      `Permanently remove unmanaged ${named(resource)}?`,
      `This artifact is not managed by a Kitia catalog. This action is irreversible; ${lost} will be permanently lost.`,
    ],
    action: { label: 'Remove permanently', tone: 'danger' },
  };
}

function conflictReason({ catalog, kind }, paths) {
  if (!paths.length) return 'A local conflict was detected.';
  const files = paths.join(', ');
  return `Refusing to overwrite locally modified ${catalog} catalog ${kind} files: ${files}. Review them and pass --force.`;
}

export function localConflict({ resource, payload }, paths) {
  const hidden = paths.length - listedConflicts;
  return {
    title: 'LOCAL CONFLICT',
    right: true,
    lines: [
      `Conflict detected while updating ${named(resource)} (catalog ${resource.catalog} · scope ${payload.scope}). Force update and retry?`,
      conflictReason(resource, paths),
      ...listed(paths.slice(0, listedConflicts)),
      ...(hidden > 0 ? [`…and ${hidden} more path(s)`] : []),
      paths.length
        ? 'Forcing will overwrite the locally modified tracked files listed above.'
        : 'Forcing will overwrite the conflicting local destination files.',
    ],
    cancel: 'No / Cancel',
    action: { label: 'Yes, retry with --force', tone: 'danger' },
  };
}

// The error of an operation its audit does not let write anything.
export function blockedByAudit({ operation }, audit) {
  const blocked = operation === 'update' ? 'update blocked' : 'installation blocked';
  const found = audit?.findings.length ?? 0;
  const reason = found
    ? `Audit found ${found} finding(s); ${blocked}. Inspect the reported files and lines before installing.`
    : `Audit coverage is incomplete; ${blocked} because not all resource text was analyzed.`;
  return Object.assign(new Error(reason), { details: auditLines(audit) });
}

const licenseWarnings = {
  proprietary: (id) => `Warning: ${id} is marked Proprietary; confirm you are authorized before installing.`,
  'not-declared': (id) => `Warning: ${id} has no declared license; verify usage rights before installing.`,
};

export const noUpdateMessage = 'No skill updates available.';

export function bulkMessage({ catalog, id }) {
  return `Updated ${catalog} catalog skill: ${id}`;
}

export function bulkFailure(resource, error) {
  return error.reviewConflict && error.paths
    ? conflictReason(resource, error.paths)
    : `${resource.id}: ${error.message}`;
}

function installedMessage({ resource }, { audit, paths }) {
  const { kind, id, catalog, licenseStatus = '' } = resource;
  return [
    licenseWarnings[licenseStatus.toLowerCase()]?.(id),
    ...auditLines(audit),
    kind === 'skill' ? undefined : `Installed ${catalog} catalog ${kind}: ${id} (${paths.join(', ')})`,
  ];
}

function removedFile({ kind, catalog }, path) {
  if (kind !== 'skill') return `Removed ${catalog} catalog ${kind}: ${path}`;
  return `Removed ${catalog} catalog skill ${path.endsWith('/SKILL.md') ? 'entry point' : 'file'}: ${path}`;
}

function keptFiles({ kept = [] }) {
  return kept.length ? `Kept, as not known to come from the catalog: ${kept.join(', ')}` : undefined;
}

const resultLines = {
  install: installedMessage,
  update: ({ resource }, review) =>
    review.unchanged
      ? [`No source ${resource.kind} updates available.`]
      : [`Updated ${resource.catalog} catalog ${resource.kind}: ${resource.id}`, keptFiles(review)],
  uninstall: ({ resource }, review) => [...review.paths.map((path) => removedFile(resource, path)), keptFiles(review)],
  remove: ({ resource }, { paths }) => paths.map((path) => `Removed unmanaged ${named(resource)} (${path}).`),
};

// What the details of the page say after a change. `review` is the one that was applied.
export function resultMessage(change, review) {
  return resultLines[change.operation](change, review).filter(Boolean).join(' ');
}
