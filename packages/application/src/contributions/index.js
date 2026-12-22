import { validateContributionRequest } from '@grasdouble/kitia-domain/contributions';

const CONVENTIONAL_TITLE = /^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([\w./-]+\))?!?: .+/;

function defaultTitle(request) {
  if (request.kind === 'plugin')
    return `feat(plugin): ${request.mode} ${request.plugin?.name ?? request.pluginName ?? request.name}`;
  return `feat(${request.kind}): ${request.mode === 'installed' ? 'update' : 'add'} ${request.id}`;
}

function blockedFindings(findings = []) {
  return findings.filter(
    (finding) => finding.blocking === true || ['secret', 'link', 'unsafe-path'].includes(finding.code),
  );
}

export async function prepareContributionProposal(request, ports, options = {}) {
  const validation = validateContributionRequest(request);
  if (!validation.valid) throw Object.assign(new Error(validation.reason), { code: validation.reason });
  const review = await ports.inspect(request);
  const blocked = blockedFindings(review.findings);
  if (blocked.length)
    throw Object.assign(new Error('Contribution review contains blocked findings'), {
      code: 'blocked-review',
      findings: blocked,
    });
  const title = options.title ?? defaultTitle(request);
  if (!CONVENTIONAL_TITLE.test(title))
    throw Object.assign(new Error('Pull request title must follow Conventional Commits'), { code: 'invalid-title' });
  return {
    request,
    review,
    title,
    body: options.body ?? '',
    previewOnly: options.previewOnly === true,
  };
}

export async function submitContributionProposal(proposal, ports, { confirmed = false } = {}) {
  if (proposal.previewOnly) return { submitted: false, reason: 'preview-only' };
  if (!confirmed) return { submitted: false, reason: 'confirmation-required' };
  if (!CONVENTIONAL_TITLE.test(proposal.title)) return { submitted: false, reason: 'invalid-title' };
  if (blockedFindings(proposal.review.findings).length) return { submitted: false, reason: 'blocked-review' };
  if (ports.isCurrent && !(await ports.isCurrent(proposal))) return { submitted: false, reason: 'stale-review' };
  const pullRequest = await ports.publish(proposal);
  return { submitted: true, pullRequest };
}
