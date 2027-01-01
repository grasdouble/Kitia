import { contributionMessageProblem, validateContributionRequest } from '@grasdouble/kitia-domain/contributions';

function requestedPluginName({ plugin, pluginName, name }) {
  return plugin?.name ?? pluginName ?? name;
}

function defaultTitle(request) {
  const { kind, mode } = request;
  const name = kind === 'plugin' ? requestedPluginName(request) : request.id;
  return ['installed', 'update'].includes(mode) ? `fix(${kind}): update ${name}` : `feat(${kind}): add ${name}`;
}

// Agents and instructions are files: their review names the directory they are added to.
function contributedPath({ kind }, { repositoryPath, files }) {
  const path = kind === 'agent' || kind === 'instruction' ? files?.[0]?.path : repositoryPath;
  return path ? ` at \`${path.replaceAll('`', '\\`')}\`` : '';
}

function defaultBody(request, review) {
  const path = contributedPath(request, review);
  if (request.kind === 'plugin') {
    return `${request.mode === 'add' ? 'Adds' : 'Updates'} the \`${requestedPluginName(request)}\` plugin${path} in the \`${request.marketplace}\` marketplace.`;
  }
  const verb = request.mode === 'installed' ? 'Proposes local changes to' : 'Adds';
  return `${verb} the \`${request.kind}:${request.id}\` artifact${path}.`;
}

function blockedFindings(findings = []) {
  return findings.filter((finding) => finding.blocking === true || ['secret', 'unsafe-path'].includes(finding.code));
}

const findingText = ({ code, message, path }) =>
  message ?? `${code === 'secret' ? 'possible secret' : code} in ${path}`;

export async function prepareContributionProposal(request, ports, options = {}) {
  const validation = validateContributionRequest(request);
  if (!validation.valid) throw Object.assign(new Error(validation.reason), { code: validation.reason });
  const review = await ports.inspect(request);
  const blocked = blockedFindings(review.findings);
  // An interface that can leave files out shows what blocks the proposal, which cannot be submitted meanwhile.
  if (blocked.length && !options.keepBlocked)
    throw Object.assign(
      new Error(`Contribution review contains blocked findings: ${blocked.map(findingText).join('; ')}`),
      {
        code: 'blocked-review',
        findings: blocked,
      },
    );
  const title = options.title ?? defaultTitle(request);
  const body = options.body ?? defaultBody(request, review);
  const problem = contributionMessageProblem({ title, body });
  if (problem) throw Object.assign(new Error(problem.message), { code: problem.reason });
  return { request, review, title, body, previewOnly: options.previewOnly === true };
}

export async function submitContributionProposal(proposal, ports, { confirmed = false } = {}) {
  if (proposal.previewOnly) return { submitted: false, reason: 'preview-only' };
  if (!confirmed) return { submitted: false, reason: 'confirmation-required' };
  const problem = contributionMessageProblem(proposal);
  if (problem) return { submitted: false, ...problem };
  if (blockedFindings(proposal.review.findings).length) return { submitted: false, reason: 'blocked-review' };
  if (ports.isCurrent && !(await ports.isCurrent(proposal))) return { submitted: false, reason: 'stale-review' };
  const pullRequest = await ports.publish(proposal);
  // The catalog can still change while the proposal is sent.
  if (pullRequest.submitted === false) return pullRequest;
  return { submitted: true, pullRequest };
}
